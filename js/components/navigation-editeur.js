// Navigation dans le texte d'un rendu, comme dans un éditeur de code.
//
//   - appariement : le délimiteur sous le curseur et son partenaire, pour les
//     surligner ensemble ({ } ( ) [ ] et \left … \right) ;
//   - Tab / Maj+Tab : sauter par-dessus le prochain délimiteur fermant, ou
//     revenir derrière l'ouvrant précédent — après `\frac{a}{b}` tapé de
//     l'intérieur, on sort du groupe sans toucher aux flèches ;
//   - Alt+↑ / Alt+↓ : déplacer la ou les lignes sélectionnées, pour réordonner
//     les étapes d'une démonstration ;
//   - la formule sous le curseur, pour lui demander son erreur de syntaxe.
//
// Les calculs sont purs et testés sous Node ; `navigationLatex` est la seule
// fonction qui touche au DOM.

import { segmentsDe } from './mathraining-texte.js';
import { remplacerSelection } from './latex.js';

const OUVRANTS = { '{': '}', '(': ')', '[': ']' };
const FERMANTS = { '}': '{', ')': '(', ']': '[' };

// --- Appariement ---------------------------------------------------------------

/**
 * Apparie les délimiteurs de l'intervalle [debut, fin) de `valeur`. Renvoie
 * une liste de couples `[{ debut, fin }, { debut, fin }]` (ouvrant, fermant).
 * `\left` s'apparie avec `\right` indépendamment des parenthèses qu'ils
 * portent : dans `\left( x \right)`, on obtient les deux couples.
 * Un délimiteur échappé (`\{`) est une commande, pas un délimiteur.
 */
export function apparier(valeur, debut = 0, fin = valeur.length) {
  const pile = [];
  const couples = [];
  let i = debut;
  while (i < fin) {
    const c = valeur[i];
    if (c === '\\') {
      const m = /^\\([a-zA-Z]+)/.exec(valeur.slice(i, i + 8));
      if (m && m[1] === 'left') pile.push({ genre: 'lr', debut: i, fin: i + 5 });
      else if (m && m[1] === 'right') {
        for (let k = pile.length - 1; k >= 0; k -= 1) {
          if (pile[k].genre !== 'lr') continue;
          couples.push([{ debut: pile[k].debut, fin: pile[k].fin }, { debut: i, fin: i + 6 }]);
          pile.splice(k, 1);
          break;
        }
      }
      i += m ? m[0].length : 2;
      continue;
    }
    if (OUVRANTS[c]) pile.push({ genre: c, debut: i, fin: i + 1 });
    else if (FERMANTS[c]) {
      const haut = pile[pile.length - 1];
      if (haut && haut.genre === FERMANTS[c]) {
        pile.pop();
        couples.push([{ debut: haut.debut, fin: haut.fin }, { debut: i, fin: i + 1 }]);
      }
    }
    i += 1;
  }
  return couples;
}

/**
 * Le couple de délimiteurs à surligner pour un curseur en `pos`, ou `null`.
 * On ne regarde que dans la formule qui contient le curseur : hors des maths,
 * les crochets sont ceux du BBCode et n'ont pas de partenaire à montrer.
 * Le délimiteur retenu est celui qui touche le curseur — juste avant lui en
 * priorité (c'est celui qu'on vient de taper), sinon juste après.
 */
export function partenaireAuCurseur(valeur, pos) {
  const seg = segmentsDe(valeur).find((s) => s.type === 'math' && s.debut < pos && pos <= s.fin);
  if (!seg) return null;
  const couples = apparier(valeur, seg.debut + seg.ouvre.length, seg.ouvert ? seg.fin : seg.fin - seg.ferme.length);
  const touche = (d, p) => d.debut < p && p <= d.fin;      // le curseur est juste après
  const devant = (d, p) => d.debut === p;                   // le curseur est juste avant
  for (const test of [touche, devant]) {
    for (const couple of couples) {
      if (test(couple[0], pos) || test(couple[1], pos)) return couple;
    }
  }
  return null;
}

// --- Sauts ------------------------------------------------------------------------

/**
 * Tab : position juste après le prochain délimiteur fermant de la ligne
 * (`} ) ] $`, `$$` compte pour un) — on sort du groupe. Maj+Tab : position
 * juste après l'ouvrant précédent — on rentre dans le groupe d'avant, prêt à
 * y écrire. `null` s'il n'y a rien sur la ligne : la touche ne doit alors
 * rien faire, surtout pas quitter le champ.
 */
export function sautDelimiteur(valeur, pos, arriere = false) {
  if (!arriere) {
    for (let i = pos; i < valeur.length; i += 1) {
      const c = valeur[i];
      if (c === '\n') return null;
      if (c === '\\') { i += 1; continue; }
      if (c === '$') return valeur[i + 1] === '$' ? i + 2 : i + 1;
      if (FERMANTS[c]) return i + 1;
    }
    return null;
  }
  // On part de `pos - 2` : un ouvrant collé au curseur est celui du groupe
  // où l'on est déjà, ce n'est pas lui qu'on cherche.
  for (let i = pos - 2; i >= 0; i -= 1) {
    const c = valeur[i];
    if (c === '\n') return null;
    if (valeur[i - 1] === '\\') { i -= 1; continue; }
    if (c === '$' || OUVRANTS[c]) return i + 1;
  }
  return null;
}

// --- Déplacement de lignes -------------------------------------------------------

/**
 * Déplace d'un cran vers le haut (`sens = -1`) ou le bas (`+1`) le bloc de
 * lignes couvert par la sélection [debut, fin). Renvoie l'intervalle à
 * réécrire et son nouveau texte, plus la sélection à rétablir — le curseur
 * suit ses lignes. `null` si le bloc est déjà au bord.
 */
export function deplacerLignes(valeur, debut, fin, sens) {
  const ligneDebut = valeur.lastIndexOf('\n', debut - 1) + 1;
  // Une sélection qui se termine juste après un retour à la ligne ne couvre
  // pas la ligne suivante.
  const finUtile = fin > debut && valeur[fin - 1] === '\n' ? fin - 1 : fin;
  let ligneFin = valeur.indexOf('\n', finUtile);
  if (ligneFin < 0) ligneFin = valeur.length;
  const bloc = valeur.slice(ligneDebut, ligneFin);

  if (sens < 0) {
    if (ligneDebut === 0) return null;
    const avantDebut = valeur.lastIndexOf('\n', ligneDebut - 2) + 1;
    const voisine = valeur.slice(avantDebut, ligneDebut - 1);
    const texte = `${bloc}\n${voisine}`;
    const decalage = -(voisine.length + 1);
    return { debut: avantDebut, fin: ligneFin, texte, selection: [debut + decalage, fin + decalage] };
  }
  if (ligneFin === valeur.length) return null;
  let apresFin = valeur.indexOf('\n', ligneFin + 1);
  if (apresFin < 0) apresFin = valeur.length;
  const voisine = valeur.slice(ligneFin + 1, apresFin);
  const texte = `${voisine}\n${bloc}`;
  const decalage = voisine.length + 1;
  return { debut: ligneDebut, fin: apresFin, texte, selection: [debut + decalage, fin + decalage] };
}

// --- Formule sous le curseur -----------------------------------------------------

/** `{ tex, affiche, debut, fin }` de la formule qui contient le curseur, ou `null`. */
export function formuleSousCurseur(valeur, pos) {
  const seg = segmentsDe(valeur).find((s) => s.type === 'math' && s.debut < pos && pos < s.fin);
  if (!seg || seg.ouvert) return null;
  return {
    tex: valeur.slice(seg.debut + seg.ouvre.length, seg.fin - seg.ferme.length),
    affiche: seg.affiche, debut: seg.debut, fin: seg.fin,
  };
}

/**
 * Message d'erreur de KaTeX pour une formule, débarrassé de son préfixe et
 * des soulignements combinants qu'il insère dans l'extrait, ou `null` si la
 * formule passe. KaTeX n'est pas MathJax, d'où la prudence du libellé côté
 * appelant : une commande que KaTeX ignore peut exister sur le site.
 */
export function erreurFormule(tex, affiche, macros, katex = globalThis.katex) {
  if (!katex) return null;
  try {
    katex.renderToString(tex, { displayMode: affiche, throwOnError: true, strict: false, macros: { ...macros } });
    return null;
  } catch (err) {
    return String(err.message || err)
      .replace(/^KaTeX parse error:\s*/, '')
      .replace(/̲/g, '');
  }
}

// --- Repères de l'aperçu ----------------------------------------------------------
//
// L'aperçu sème deux sortes de repères : les formules, qui couvrent `[debut,
// fin)` dans la source, et des ancres ponctuelles. Les deux listes sont triées
// et sans chevauchement, puisqu'elles suivent l'ordre du texte — d'où une
// recherche par dichotomie plutôt qu'un balayage, qui coûtait un parcours de
// tous les repères à chaque déplacement du curseur.

/** Le repère `{ debut, fin }` qui contient strictement `pos`, ou `null`. */
export function repereContenant(reperes, pos) {
  let a = 0;
  let b = reperes.length - 1;
  while (a <= b) {
    const m = (a + b) >> 1;
    if (pos <= reperes[m].debut) b = m - 1;
    else if (pos >= reperes[m].fin) a = m + 1;
    else return reperes[m];
  }
  return null;
}

/** Le dernier repère dont `pos` ne dépasse pas `curseur`, ou `null`. */
export function repereAvant(reperes, curseur) {
  let a = 0;
  let b = reperes.length - 1;
  let trouve = null;
  while (a <= b) {
    const m = (a + b) >> 1;
    if (reperes[m].pos <= curseur) { trouve = reperes[m]; a = m + 1; } else b = m - 1;
  }
  return trouve;
}

// --- Branchement sur le champ ---------------------------------------------------

/**
 * @param {HTMLTextAreaElement} champ
 * @param {object} o
 * @param {(couple) => void} o.onPartenaire  couple à surligner, ou null
 * @param {() => void} o.onCurseur           le curseur a bougé (après frappe ou clic)
 */
export function navigationLatex(champ, { onPartenaire = () => {}, onCurseur = () => {} } = {}) {
  const onKey = (e) => {
    if (e.defaultPrevented) return;
    const debut = champ.selectionStart;
    const fin = champ.selectionEnd;

    if (e.key === 'Tab' && !e.ctrlKey && !e.altKey && !e.metaKey) {
      // Jamais de sortie du champ par Tab : c'est un éditeur.
      e.preventDefault();
      const cible = sautDelimiteur(champ.value, e.shiftKey ? debut : fin, e.shiftKey);
      if (cible !== null) champ.setSelectionRange(cible, cible);
      signaler();
      return;
    }

    if (e.altKey && !e.ctrlKey && !e.metaKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      const r = deplacerLignes(champ.value, debut, fin, e.key === 'ArrowUp' ? -1 : 1);
      e.preventDefault();
      if (!r) return;
      remplacerSelection(champ, r.debut, r.fin, r.texte);
      champ.setSelectionRange(r.selection[0], r.selection[1]);
      signaler();
    }
  };

  let attente = 0;
  const signaler = () => {
    if (attente) return;
    attente = setTimeout(() => {
      attente = 0;
      if (!champ.isConnected) { document.removeEventListener('selectionchange', onSelection); return; }
      onPartenaire(partenaireAuCurseur(champ.value, champ.selectionStart));
      onCurseur();
    }, 0);
  };
  const onSelection = () => { if (document.activeElement === champ) signaler(); };

  champ.addEventListener('keydown', onKey);
  champ.addEventListener('input', signaler);
  champ.addEventListener('click', signaler);
  // `selectionchange` est le seul évènement qui voit les déplacements au
  // clavier sans frappe (flèches, Début, Fin) ; il se lève sur le document.
  document.addEventListener('selectionchange', onSelection);

  return () => {
    champ.removeEventListener('keydown', onKey);
    champ.removeEventListener('input', signaler);
    champ.removeEventListener('click', signaler);
    document.removeEventListener('selectionchange', onSelection);
  };
}
