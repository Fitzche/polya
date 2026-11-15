// Le texte tel que Mathraining le lit.
//
// Les messages et solutions du site ne sont ni du Markdown ni du HTML : c'est
// du **BBCode** — [b] [i] [u] [url=…] [hide=…] — et chaque retour à la ligne
// devient un <br>. Les formules sont rendues par MathJax 2.7 avec $…$, \(…\)
// en ligne et $$…$$, \[…\] hors ligne, `\$` étant un dollar littéral. Un jeu de
// macros précis est défini là-bas (\N, \Z, \abs, \floor, \Ra…) ; celles de
// Polya (\d, \e, \K, \ps…) n'y existent pas. Source : le dépôt public du site
// (app/helpers/application_helper.rb, app/views/layouts/_mathjax.html.erb).
//
// Tout ici est pur — aucun DOM — pour être testé sous Node : le découpage
// texte / maths, la coloration de l'éditeur, l'aperçu et les diagnostics
// reposent sur la même lecture, donc ne peuvent pas se contredire.

// --- Macros disponibles sur le site, mot pour mot ---------------------------

export const MACROS_MATHRAINING = {
  '\\pgcd': '\\operatorname{pgcd}',
  '\\ppcm': '\\operatorname{ppcm}',
  '\\arccot': '\\operatorname{arccot}',
  '\\P': '{\\mathbb P}', '\\N': '{\\mathbb N}', '\\Z': '{\\mathbb Z}',
  '\\Q': '{\\mathbb Q}', '\\R': '{\\mathbb R}', '\\C': '{\\mathbb C}',
  '\\abs': '\\left\\lvert #1 \\right\\rvert',
  '\\floor': '\\left\\lfloor #1 \\right\\rfloor',
  '\\ceil': '\\left\\lceil #1 \\right\\rceil',
  '\\par': '\\left( #1 \\right)',
  '\\set': '\\left\\{ #1 \\right\\}',
  '\\norm': '\\left\\lVert #1 \\right\\rVert',
  '\\La': '\\Leftarrow', '\\Ra': '\\Rightarrow', '\\Lra': '\\Leftrightarrow',
  '\\wh': '\\widehat',
  '\\degree': '^\\circ',
};

// Macros de Polya (fiches de cours) qui n'existent pas sur Mathraining : les
// employer dans un rendu donne du rouge là-bas. Le diagnostic les nomme.
export const MACROS_POLYA_SEULEMENT = ['\\K', '\\d', '\\e', '\\i', '\\ps', '\\eq'];

// --- Découpage texte / maths -------------------------------------------------

/**
 * Découpe la source en segments `{ type: 'texte' | 'math', debut, fin }`, dans
 * l'ordre où MathJax les lit. Un segment mathématique porte `ouvre`, `ferme`,
 * `affiche` (hors ligne) et `ouvert: true` s'il n'est jamais refermé — auquel
 * cas il court jusqu'à la fin, comme sur le site : c'est le premier défaut à
 * rendre visible, un `$` orphelin avale tout ce qui suit.
 */
export function segmenter(source) {
  const s = String(source || '');
  const n = s.length;
  const segments = [];
  let i = 0;
  let debutTexte = 0;

  const texteJusqua = (fin) => {
    if (fin > debutTexte) segments.push({ type: 'texte', debut: debutTexte, fin });
  };
  const fermetureNonEchappee = (delim, depuis) => {
    let j = depuis;
    while (j < n) {
      if (s[j] === '\\') { j += 2; continue; }
      if (s.startsWith(delim, j)) return j;
      j += 1;
    }
    return -1;
  };
  const math = (debut, ouvre, ferme, affiche) => {
    const fin = ouvre[0] === '\\' ? s.indexOf(ferme, debut + ouvre.length)
      : fermetureNonEchappee(ferme, debut + ouvre.length);
    texteJusqua(debut);
    if (fin < 0) {
      segments.push({ type: 'math', debut, fin: n, ouvre, ferme, affiche, ouvert: true });
      return n;
    }
    segments.push({ type: 'math', debut, fin: fin + ferme.length, ouvre, ferme, affiche });
    return fin + ferme.length;
  };

  while (i < n) {
    const c = s[i];
    if (c === '\\') {
      const d = s[i + 1];
      if (d === '[') { i = math(i, '\\[', '\\]', true); debutTexte = i; continue; }
      if (d === '(') { i = math(i, '\\(', '\\)', false); debutTexte = i; continue; }
      i += 2; // `\$` littéral, ou toute autre commande hors maths : on passe
      continue;
    }
    if (c === '$') {
      const double = s[i + 1] === '$';
      i = double ? math(i, '$$', '$$', true) : math(i, '$', '$', false);
      debutTexte = i;
      continue;
    }
    i += 1;
  }
  texteJusqua(n);
  return segments;
}

// Une frappe dans l'éditeur déclenche cinq lectures de la même source : la
// coloration, l'aperçu, les deux diagnostics et la navigation. On garde donc le
// dernier découpage. Les segments renvoyés sont **partagés** : personne ne les
// modifie, et c'est à respecter — ils ne décrivent que des positions.
let derniereSource = null;
let derniersSegments = null;

export function segmentsDe(source) {
  const s = String(source || '');
  if (s === derniereSource) return derniersSegments;
  derniereSource = s;
  derniersSegments = segmenter(s);
  return derniersSegments;
}

// --- Coloration ----------------------------------------------------------------
//
// Produit une liste de plages `{ debut, fin, classe }` couvrant toute la source,
// sans chevauchement. L'éditeur les rend dans un calque derrière le champ.
//
//   cl-texte    prose ordinaire
//   cl-balise   [b] [/i] [url=…] — mise en forme BBCode
//   cl-faux     ** ou # : du Markdown, qui n'a aucun effet sur le site
//   cl-delim    $ $$ \( \[ — bornes d'une formule
//   cl-math     corps d'une formule
//   cl-cmd      \frac \left \alpha — commandes
//   cl-op       _ ^ & \\ — opérateurs de structure
//   cl-p0/1/2   { } ( ) [ ] — couleur selon la profondeur, pour voir d'un coup
//               d'œil quelle fermante répond à quelle ouvrante
//   cl-err      délimiteur orphelin, formule jamais refermée

const BALISE = /\[\/?(?:b|i|u|url|hide)(?:=[^\]\n]*)?\]/giy;
const FAUX = /\*\*|(?<=^|\n)#{1,4}(?= )/gy;
const CMD = /\\(?:[a-zA-Z]+\*?|.)/y;
const OUVRANTES = { '{': '}', '(': ')', '[': ']' };
const FERMANTES = { '}': '{', ')': '(', ']': '[' };

function colorerTexte(s, debut, fin, plages) {
  let pos = debut;
  let i = debut;
  while (i < fin) {
    const c = s[i];
    let m = null;
    let classe = null;
    if (c === '[') { BALISE.lastIndex = i; m = BALISE.exec(s); classe = 'cl-balise'; }
    else if (c === '*' || c === '#') { FAUX.lastIndex = i; m = FAUX.exec(s); classe = 'cl-faux'; }
    if (m && m.index === i && i + m[0].length <= fin) {
      if (i > pos) plages.push({ debut: pos, fin: i, classe: 'cl-texte' });
      plages.push({ debut: i, fin: i + m[0].length, classe });
      i += m[0].length;
      pos = i;
      continue;
    }
    i += 1;
  }
  if (fin > pos) plages.push({ debut: pos, fin, classe: 'cl-texte' });
}

function colorerMath(s, seg, plages) {
  const { debut, fin, ouvre, ferme, ouvert } = seg;
  plages.push({ debut, fin: debut + ouvre.length, classe: ouvert ? 'cl-err' : 'cl-delim' });
  const corpsDebut = debut + ouvre.length;
  const corpsFin = ouvert ? fin : fin - ferme.length;

  // Premier passage : apparier les délimiteurs pour connaître les orphelins.
  const pile = [];
  const orphelins = new Set();
  const profondeur = new Map();
  let i = corpsDebut;
  while (i < corpsFin) {
    const c = s[i];
    if (c === '\\') { i += 2; continue; }
    if (OUVRANTES[c]) { profondeur.set(i, pile.length); pile.push({ c, i }); }
    else if (FERMANTES[c]) {
      const haut = pile[pile.length - 1];
      if (haut && haut.c === FERMANTES[c]) { pile.pop(); profondeur.set(i, pile.length); }
      else orphelins.add(i);
    }
    i += 1;
  }
  for (const { i: k } of pile) orphelins.add(k);

  // Second passage : émettre les plages.
  let pos = corpsDebut;
  const emettre = (a, b, classe) => {
    if (a > pos) plages.push({ debut: pos, fin: a, classe: 'cl-math' });
    plages.push({ debut: a, fin: b, classe });
    pos = b;
  };
  i = corpsDebut;
  while (i < corpsFin) {
    const c = s[i];
    if (c === '\\') {
      CMD.lastIndex = i;
      const m = CMD.exec(s);
      const longueur = m ? Math.min(m[0].length, corpsFin - i) : 1;
      emettre(i, i + longueur, s[i + 1] === '\\' ? 'cl-op' : 'cl-cmd');
      i += longueur;
      continue;
    }
    if (OUVRANTES[c] || FERMANTES[c]) {
      emettre(i, i + 1, orphelins.has(i) ? 'cl-err' : `cl-p${profondeur.get(i) % 3}`);
      i += 1;
      continue;
    }
    if (c === '_' || c === '^' || c === '&') { emettre(i, i + 1, 'cl-op'); i += 1; continue; }
    i += 1;
  }
  if (corpsFin > pos) plages.push({ debut: pos, fin: corpsFin, classe: 'cl-math' });
  if (!ouvert) plages.push({ debut: corpsFin, fin, classe: 'cl-delim' });
}

export function colorer(source) {
  const s = String(source || '');
  const plages = [];
  for (const seg of segmentsDe(s)) {
    if (seg.type === 'texte') colorerTexte(s, seg.debut, seg.fin, plages);
    else colorerMath(s, seg, plages);
  }
  return plages;
}

/**
 * Superpose des marques (occurrences d'une recherche, par exemple) à la
 * coloration : les plages sont redécoupées à chaque frontière et chaque
 * morceau porte la classe de sa plage **et** celles des marques qui le
 * couvrent. Aucun chevauchement en sortie, donc un rendu en spans plats.
 */
export function fusionner(plages, marques = []) {
  if (!marques.length) return plages.map((p) => ({ ...p, classes: [p.classe] }));
  const bornes = new Set();
  for (const p of plages) { bornes.add(p.debut); bornes.add(p.fin); }
  for (const m of marques) { bornes.add(m.debut); bornes.add(m.fin); }
  const tri = [...bornes].sort((a, b) => a - b);
  const out = [];
  let ip = 0;
  for (let k = 0; k + 1 < tri.length; k += 1) {
    const a = tri[k];
    const b = tri[k + 1];
    while (ip < plages.length && plages[ip].fin <= a) ip += 1;
    const plage = plages[ip];
    if (!plage || plage.debut > a) continue;
    const classes = [plage.classe];
    for (const m of marques) if (m.debut < b && m.fin > a) classes.push(m.classe);
    out.push({ debut: a, fin: b, classes });
  }
  return out;
}

// --- Aperçu, tel que le site l'affiche -----------------------------------------

const echapper = (t) => String(t).replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
));

// Même ordre de substitutions que `bbcode` côté site : [b] [u] [i] [url] [hide],
// puis les retours à la ligne. Les balises sont traitées après échappement du
// HTML, donc rien d'autre ne peut passer.
function bbcode(texte) {
  // `processEscapes` côté MathJax : `\$` hors formule s'affiche « $ ».
  return echapper(texte.replace(/\\\$/g, '$'))
    .replace(/\[b\]([\s\S]*?)\[\/b\]/gi, '<b>$1</b>')
    .replace(/\[u\]([\s\S]*?)\[\/u\]/gi, '<u>$1</u>')
    .replace(/\[i\]([\s\S]*?)\[\/i\]/gi, '<i>$1</i>')
    .replace(/\[url=([^\]]*?)\]([\s\S]*?)\[\/url\]/gi, '<a href="$1" target="_blank" rel="noreferrer">$2</a>')
    .replace(/\[hide=([^\]]*?)\][ \r\n]*([\s\S]*?)[ \r\n]*\[\/hide\]/gi,
      '<details class="mr-hide"><summary>$1</summary>$2</details>')
    .replace(/\n/g, '<br>');
}

/**
 * HTML de l'aperçu. `rendre(tex, affiche)` est injecté — KaTeX dans
 * l'application, n'importe quoi dans les tests. Les formules jamais refermées
 * sont rendues comme du texte barré de rouge plutôt que passées à KaTeX : sur
 * le site elles restent brutes, l'aperçu doit le montrer.
 */
export function apercuMathraining(source, rendre, { reperes = false } = {}) {
  const s = String(source || '');
  // Les formules sont mises de côté et le BBCode s'applique au texte **entier**,
  // comme sur le site : `[b]Lemme : $x>0$.[/b]` doit rester une seule balise,
  // et non deux moitiés orphelines de part et d'autre de la formule.
  const formules = [];
  let texte = '';
  for (const seg of segmentsDe(s)) {
    const brut = s.slice(seg.debut, seg.fin);
    if (reperes) texte += `${seg.debut}`;
    if (seg.type === 'texte') { texte += brut; continue; }
    let html;
    if (seg.ouvert) {
      html = `<span class="mr-ouvert" title="Formule jamais refermée">${echapper(brut)}</span>`;
    } else {
      html = rendre(brut.slice(seg.ouvre.length, brut.length - seg.ferme.length), seg.affiche);
    }
    // Avec repères, chaque formule connaît sa place dans la source : l'éditeur
    // s'en sert pour faire suivre l'aperçu au curseur.
    // `mr-bloc` pour une formule hors ligne : le rendu est un bloc, l'enveloppe
    // doit l'être aussi, sinon son cadre se fragmente autour du bloc.
    if (reperes) {
      html = `<span class="mr-f${seg.affiche ? ' mr-bloc' : ''}" data-debut="${seg.debut}" data-fin="${seg.fin}">${html}</span>`;
    }
    formules.push(html);
    texte += ` ${formules.length - 1} `;
  }
  // Les ancres d'abord : les deux sentinelles sont distinctes, donc l'ordre est
  // libre — et poser les ancres avant les formules évite de rebalayer le HTML
  // de KaTeX, qui pèse mille fois le texte dont il sort.
  return bbcode(texte)
    .replace(/(\d+)/g, (_, p) => `<span class="mr-a" data-pos="${p}"></span>`)
    .replace(/ (\d+) /g, (_, i) => formules[Number(i)]);
}

// --- Diagnostics propres au site ---------------------------------------------

const COMMANDE_TOUTE = /\\([a-zA-Z]+)/g;

export function verifierMathraining(source) {
  const s = String(source || '');
  const problemes = [];
  const segments = segmentsDe(s);

  const ouvert = segments.find((seg) => seg.ouvert);
  if (ouvert) {
    const extrait = s.slice(ouvert.debut, ouvert.debut + 18).replace(/\n/g, ' ');
    problemes.push(`formule jamais refermée à partir de « ${extrait}… » — tout ce qui suit sera lu comme des maths`);
  }

  const texte = segments.filter((seg) => seg.type === 'texte').map((seg) => s.slice(seg.debut, seg.fin)).join('\n');
  if (/\*\*/.test(texte)) problemes.push('« ** » n\'a aucun effet sur Mathraining : le gras s\'écrit [b]…[/b]');
  if (/(^|\n)#{1,4} /.test(texte)) problemes.push('les titres Markdown (#) ne sont pas interprétés sur Mathraining');

  for (const nom of ['b', 'i', 'u', 'url', 'hide']) {
    const ouvrantes = (texte.match(new RegExp(`\\[${nom}(?:=[^\\]]*)?\\]`, 'gi')) || []).length;
    const fermantes = (texte.match(new RegExp(`\\[/${nom}\\]`, 'gi')) || []).length;
    if (ouvrantes !== fermantes) problemes.push(`[${nom}] : ${ouvrantes} ouvrante(s) pour ${fermantes} fermante(s)`);
  }

  const maths = segments.filter((seg) => seg.type === 'math').map((seg) => s.slice(seg.debut, seg.fin)).join(' ');
  const inconnues = new Set();
  for (const m of maths.matchAll(COMMANDE_TOUTE)) {
    const cmd = `\\${m[1]}`;
    if (MACROS_POLYA_SEULEMENT.includes(cmd)) inconnues.add(cmd);
  }
  if (inconnues.size) {
    problemes.push(`${[...inconnues].join(', ')} : macro(s) de Polya absente(s) de Mathraining — à écrire en toutes lettres`);
  }
  return problemes;
}
