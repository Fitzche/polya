// Vérification des réponses libres.
//
// Un QCM à quatre choix se devine une fois sur quatre : sur un test adaptatif,
// ce bruit ruine l'estimation du niveau. Ce module permet de poser des questions
// où l'élève *produit* la réponse — un nombre, une expression algébrique, un
// ensemble, un ordre — et de la corriger automatiquement.
//
// L'égalité d'expressions n'est pas décidée formellement (ce serait un CAS) mais
// numériquement : deux expressions sont considérées égales si elles coïncident
// sur une douzaine de points tirés au hasard dans leur domaine. C'est faux avec
// une probabilité négligeable et ça accepte toutes les formes équivalentes
// ((x+1)^2, x^2+2x+1, x(x+2)+1…), ce qu'aucune comparaison de chaînes ne fait.

// --- 1. Normalisation de la saisie ------------------------------------------

/**
 * Lit un groupe `{ … }` **équilibré** à partir de la position `i`.
 * Renvoie `{ contenu, fin }`, ou `null` si l'accolade n'ouvre pas là ou n'est
 * jamais refermée.
 */
function groupeAccolades(s, i) {
  if (s[i] !== '{') return null;
  let profondeur = 0;
  for (let j = i; j < s.length; j += 1) {
    if (s[j] === '{') profondeur += 1;
    else if (s[j] === '}') {
      profondeur -= 1;
      if (profondeur === 0) return { contenu: s.slice(i + 1, j), fin: j + 1 };
    }
  }
  return null;
}

/**
 * Développe `\frac`, `\dfrac`, `\tfrac`, `\sqrt` et `\sqrt[n]`.
 *
 * Une expression régulière ne peut pas faire ce travail : `\{([^{}]*)\}` bute
 * dès qu'un membre contient lui-même une accolade, et c'est le cas courant —
 * `\frac{1}{n^{2}}`, `\frac{x^{2}}{3}`, `\dfrac{1-(2/3)^{n+1}}{1/3}`. La saisie
 * repartait alors intacte, le `\` était retiré plus bas et `frac` finissait lu
 * comme le produit des variables f·r·a·c : l'élève voyait « réponse illisible »
 * pour une réponse parfaitement écrite. On lit donc les groupes en comptant les
 * accolades, ce qui traite l'imbrication à toute profondeur.
 */
function developperCommandes(source) {
  let s = source;
  // Chaque passe traite la commande la plus à gauche ; les imbrications se
  // résorbent d'elles-mêmes puisqu'on recommence sur le résultat.
  for (let garde = 0; garde < 400; garde += 1) {
    const m = /\\(dfrac|tfrac|frac|sqrt)\s*/.exec(s);
    if (!m) break;
    const debut = m.index;
    let i = debut + m[0].length;
    let remplacement = null;

    if (m[1] === 'sqrt' && s[i] === '[') {
      const fin = s.indexOf(']', i);
      if (fin < 0) break;
      const indice = s.slice(i + 1, fin);
      const arg = groupeAccolades(s, fin + 1);
      if (!arg) break;
      remplacement = `((${arg.contenu})^(1/(${indice})))`;
      i = arg.fin;
    } else if (m[1] === 'sqrt') {
      const arg = groupeAccolades(s, i);
      if (!arg) break;
      remplacement = `sqrt(${arg.contenu})`;
      i = arg.fin;
    } else {
      const num = groupeAccolades(s, i);
      if (!num) break;
      const den = groupeAccolades(s, num.fin);
      if (!den) break;
      remplacement = `((${num.contenu})/(${den.contenu}))`;
      i = den.fin;
    }

    s = s.slice(0, debut) + remplacement + s.slice(i);
  }
  return s;
}

// L'élève tape aussi bien « 3/4 » que « \frac{3}{4} » ou « 0,75 ». On ramène
// tout à une syntaxe unique avant l'analyse.
export function normaliserSaisie(brut) {
  let s = String(brut ?? '').trim();
  if (!s) return '';

  s = s.replace(/\$+/g, ' ')
    .replace(/\\left|\\right|\\!|\\,|\\;|\\:|\\quad|\\qquad|\\displaystyle|\\text\s*/g, ' ')
    .replace(/\\mathrm\s*\{([^{}]*)\}/g, '$1')
    .replace(/\\operatorname\s*\{([^{}]*)\}/g, '$1');

  // Fractions et racines, en respectant les accolades imbriquées.
  s = developperCommandes(s);
  s = s.replace(/\\(?:big|bigg|Big|Bigg)[lr]?/g, ' ');

  s = s.replace(/\\times|\\cdot|\\ast/g, '*')
    .replace(/\\div/g, '/')
    .replace(/\\pi\b/g, 'pi')
    .replace(/\\infty/g, 'Infinity')
    .replace(/\\(ln|log|exp|sin|cos|tan|arcsin|arccos|arctan|sinh|cosh|tanh|min|max|abs)\b/g, ' $1')
    .replace(/\\e\b/g, ' e')
    .replace(/\\/g, '');

  // Exposants et indices en notation LaTeX : x^{2n} → x^(2n), u_{n+1} → u
  s = s.replace(/\^\s*\{([^{}]*)\}/g, '^($1)');
  s = s.replace(/_\s*\{[^{}]*\}/g, '').replace(/_[A-Za-z0-9]/g, '');
  s = s.replace(/\{/g, '(').replace(/\}/g, ')');

  // Virgule décimale française, séparateurs de milliers, symboles Unicode.
  s = s.replace(/(\d)[  ’'](?=\d{3}\b)/g, '$1');
  s = s.replace(/(\d),(?=\d)/g, '$1.');
  s = s.replace(/[×·⋅]/g, '*').replace(/[÷]/g, '/').replace(/[−–—]/g, '-')
    .replace(/π/g, 'pi').replace(/√/g, 'sqrt').replace(/∞/g, 'Infinity')
    .replace(/²/g, '^2').replace(/³/g, '^3').replace(/½/g, '(1/2)').replace(/¼/g, '(1/4)');

  return s.replace(/\s+/g, ' ').trim();
}

// Pour les réponses en toutes lettres : on ignore accents, casse et ponctuation.
export function plier(texte) {
  return String(texte ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

// --- 2. Analyse syntaxique ---------------------------------------------------

const FONCTIONS = {
  sqrt: Math.sqrt, abs: Math.abs, exp: Math.exp,
  ln: Math.log, log: Math.log, log10: Math.log10, log2: Math.log2,
  sin: Math.sin, cos: Math.cos, tan: Math.tan,
  arcsin: Math.asin, arccos: Math.acos, arctan: Math.atan,
  asin: Math.asin, acos: Math.acos, atan: Math.atan,
  sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh,
  floor: Math.floor, ceil: Math.ceil, round: Math.round, sign: Math.sign,
  min: Math.min, max: Math.max,
};

const CONSTANTES = { pi: Math.PI, e: Math.E, Infinity: Infinity };

const NOMS_CONNUS = [...Object.keys(FONCTIONS), ...Object.keys(CONSTANTES)]
  .sort((a, b) => b.length - a.length);   // plus long d'abord

// Renvoie le nom réservé qui commence en `i`, à condition qu'une fonction y soit
// bien appliquée à un argument (sinon « t » de « tan » mangerait la variable t).
function nomConnuA(src, i) {
  for (const nom of NOMS_CONNUS) {
    if (!src.startsWith(nom, i)) continue;
    const apres = src[i + nom.length] || '';
    if (nom in CONSTANTES) { if (/[A-Za-z0-9]/.test(apres)) continue; return nom; }
    let j = i + nom.length;
    while (src[j] === ' ') j += 1;
    if (src[j] === '(') return nom;
    // Application sans parenthèses, comme à la main : « cos x », « sin 2x »,
    // « cosx ». Sans espace, on n'accepte qu'une lettre seule derrière le nom —
    // « cosxy » redevient un produit de variables, « cost » se lit cos(t).
    if (apres === ' ' && /[A-Za-z0-9]/.test(src[j] || '')) return nom;
    if (/[A-Za-z]/.test(apres) && !/[A-Za-z]/.test(src[i + nom.length + 1] || '')) return nom;
    if (/[0-9]/.test(apres)) return nom;
  }
  return null;
}

function tokeniser(src) {
  const out = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === ' ') { i += 1; continue; }
    if (/[0-9.]/.test(c)) {
      let j = i;
      while (j < src.length && /[0-9.]/.test(src[j])) j += 1;
      out.push({ t: 'num', v: Number(src.slice(i, j)) });
      i = j;
      continue;
    }
    if (/[A-Za-z]/.test(c)) {
      // « 2ab » et « xcos(t) » doivent se lire a·b et x·cos(t) : on ne colle
      // les lettres que si elles forment un nom connu (fonction ou constante),
      // sinon chaque lettre est une variable distincte, comme en maths.
      const nom = nomConnuA(src, i);
      if (nom) { out.push({ t: 'nom', v: nom }); i += nom.length; continue; }
      out.push({ t: 'nom', v: c });
      i += 1;
      continue;
    }
    if ('+-*/^(),|!'.includes(c)) { out.push({ t: c }); i += 1; continue; }
    throw new Error(`caractère inattendu « ${c} »`);
  }
  return out;
}

// Produit une fonction (variables) => nombre. Lève si la syntaxe est invalide.
export function compiler(source) {
  const toks = tokeniser(normaliserSaisie(source));
  if (!toks.length) throw new Error('expression vide');
  let p = 0;
  const vus = new Set();
  const voir = () => toks[p];
  const manger = (t) => {
    if (!toks[p] || toks[p].t !== t) throw new Error(`« ${t} » attendu`);
    return toks[p++];
  };

  // Un nom suivi d'une parenthèse est un appel, sinon c'est une variable ;
  // « 2x », « 2(x+1) » et « x y » valent une multiplication implicite.
  function primaire() {
    const tk = voir();
    if (!tk) throw new Error('expression incomplète');
    if (tk.t === 'num') { p += 1; return () => tk.v; }
    if (tk.t === '(') { p += 1; const f = expression(); manger(')'); return f; }
    if (tk.t === '|') {
      p += 1; const f = expression(); manger('|');
      return (v) => Math.abs(f(v));
    }
    if (tk.t === '-') { p += 1; const f = unaire(); return (v) => -f(v); }
    if (tk.t === '+') { p += 1; return unaire(); }
    if (tk.t === 'nom') {
      p += 1;
      const nom = tk.v;
      if (FONCTIONS[nom] && voir()?.t === '(') {
        manger('(');
        const args = [expression()];
        while (voir()?.t === ',') { p += 1; args.push(expression()); }
        manger(')');
        return (v) => FONCTIONS[nom](...args.map((a) => a(v)));
      }
      // Application sans parenthèses, comme à la main : « cos x », « sin 2x »,
      // « ln n ». L'argument est le facteur qui suit, produit implicite compris,
      // et s'arrête devant une autre fonction : « sin x cos x » est un produit.
      if (FONCTIONS[nom] && voir() && (voir().t === 'num' || (voir().t === 'nom' && !FONCTIONS[voir().v]))) {
        let arg = puissance();
        while (voir() && (voir().t === 'num' || (voir().t === 'nom' && !FONCTIONS[voir().v]))) {
          const d = puissance();
          const g = arg;
          arg = (v) => g(v) * d(v);
        }
        return (v) => FONCTIONS[nom](arg(v));
      }
      if (nom in CONSTANTES) return () => CONSTANTES[nom];
      vus.add(nom);
      return (v) => (nom in v ? v[nom] : NaN);
    }
    throw new Error('symbole inattendu');
  }

  function puissance() {
    const base = primaire();
    if (voir()?.t === '!') { p += 1; return (v) => factorielle(base(v)); }
    if (voir()?.t === '^') {
      p += 1;
      const exp = unaire();             // ^ est associatif à droite
      return (v) => base(v) ** exp(v);
    }
    return base;
  }

  function unaire() {
    if (voir()?.t === '-') { p += 1; const f = unaire(); return (v) => -f(v); }
    if (voir()?.t === '+') { p += 1; return unaire(); }
    return puissance();
  }

  function produit() {
    let g = unaire();
    for (;;) {
      const tk = voir();
      if (!tk) break;
      if (tk.t === '*' || tk.t === '/') {
        p += 1;
        const d = unaire();
        const gauche = g;
        g = tk.t === '*' ? (v) => gauche(v) * d(v) : (v) => gauche(v) / d(v);
        continue;
      }
      // Multiplication implicite : 2x, 3(x+1), x sqrt(2), (x+1)(x-1)
      if (tk.t === 'num' || tk.t === 'nom' || tk.t === '(') {
        const d = unaire();
        const gauche = g;
        g = (v) => gauche(v) * d(v);
        continue;
      }
      break;
    }
    return g;
  }

  function expression() {
    let g = produit();
    for (;;) {
      const tk = voir();
      if (tk?.t === '+') { p += 1; const d = produit(); const a = g; g = (v) => a(v) + d(v); continue; }
      if (tk?.t === '-') { p += 1; const d = produit(); const a = g; g = (v) => a(v) - d(v); continue; }
      break;
    }
    return g;
  }

  const f = expression();
  if (p !== toks.length) throw new Error('expression mal formée');
  f.variables = [...vus];
  return f;
}

function factorielle(n) {
  if (!Number.isInteger(n) || n < 0 || n > 170) return NaN;
  let r = 1;
  for (let i = 2; i <= n; i += 1) r *= i;
  return r;
}

export function evaluer(source, variables = {}) {
  return compiler(source)(variables);
}

// --- 3. Comparaisons ---------------------------------------------------------

const proche = (a, b, tol) => {
  if (!Number.isFinite(a) || !Number.isFinite(b)) return false;
  return Math.abs(a - b) <= Math.max(tol, tol * Math.max(Math.abs(a), Math.abs(b)));
};

// Deux expressions sont égales si elles coïncident sur des points tirés au
// hasard. On évite les entiers (où x^2 et 2x se croisent) et on exige un nombre
// minimal de points valides pour ne pas conclure sur un domaine vide.
export function expressionsEquivalentes(saisie, reference, { variables = null, essais = 24, minimum = 6, tolerance = 1e-6 } = {}) {
  let fa;
  let fb;
  try { fa = compiler(saisie); } catch { return { ok: false, raison: 'syntaxe' }; }
  try { fb = compiler(reference); } catch { return { ok: false, raison: 'reference' }; }

  const noms = variables && variables.length
    ? variables
    : [...new Set([...(fa.variables || []), ...(fb.variables || [])])];

  if (!noms.length) {
    const a = fa({});
    const b = fb({});
    return { ok: proche(a, b, tolerance), raison: 'constante', valeur: a };
  }
  // Une variable inconnue de la référence trahit presque toujours une erreur de
  // lecture de l'énoncé (répondre 2y quand on attend 2x). On ne l'applique pas
  // quand la référence est constante : sin(x)²+cos(x)² = 1 est légitime.
  const refNoms = new Set(fb.variables || []);
  if (refNoms.size) {
    for (const v of fa.variables || []) {
      if (!refNoms.has(v) && !(variables || []).includes(v)) return { ok: false, raison: 'variable' };
    }
  }

  let valides = 0;
  for (let k = 0; k < essais; k += 1) {
    const point = {};
    for (const nom of noms) point[nom] = 0.37 + (k % 2 ? 1 : -1) * (0.9 + Math.random() * 2.6) * (1 + k * 0.05);
    const a = fa(point);
    const b = fb(point);
    if (!Number.isFinite(a) || !Number.isFinite(b)) continue;   // hors domaine
    valides += 1;
    if (!proche(a, b, tolerance)) return { ok: false, raison: 'valeurs', point };
  }
  if (valides < minimum) {
    // Domaine trop étroit (log, racines…) : second essai sur les positifs.
    valides = 0;
    for (let k = 0; k < essais; k += 1) {
      const point = {};
      for (const nom of noms) point[nom] = 0.15 + Math.random() * 3.2;
      const a = fa(point);
      const b = fb(point);
      if (!Number.isFinite(a) || !Number.isFinite(b)) continue;
      valides += 1;
      if (!proche(a, b, tolerance)) return { ok: false, raison: 'valeurs', point };
    }
  }
  return valides >= 3 ? { ok: true, points: valides } : { ok: false, raison: 'domaine' };
}

// --- 3 bis. Nettoyage d'une réponse d'élève ---------------------------------

// On écrit spontanément « x = 2 », « S = {2} » ou « 2 cm » là où la question
// n'attend que « 2 ». Refuser ces formes serait sanctionner la rédaction, pas
// la mathématique : on retire donc ce qui n'appartient pas au résultat.
export function nettoyerReponse(brut) {
  let s = String(brut ?? '').trim();
  if (!s) return '';

  // Amorces rédactionnelles : « Réponse : », « donc », « on trouve », « environ ».
  s = s.replace(/^(la\s+)?(r[ée]ponse|solution|r[ée]sultat)\s*:\s*/i, '');
  s = s.replace(/^(donc|soit|ainsi|on\s+(a|trouve|obtient)|d'?o[uù])\s+/i, '');
  s = s.replace(/^(environ|approximativement)\s+/i, '').replace(/\s+environ$/i, '');

  // Un préfixe « quelque chose = » en tête : x =, f(x) =, S =, u_n =…
  // On ne coupe qu'au *premier* signe égal, et seulement si ce qui précède ne
  // contient pas d'opérateur — sinon on tronquerait une vraie équation.
  const eq = s.indexOf('=');
  if (eq > 0 && s[eq + 1] !== '=') {
    const gauche = s.slice(0, eq).trim();
    const droite = s.slice(eq + 1).trim();
    if (droite && /^[A-Za-z\\][A-Za-z0-9_(),\\{}\s^]*$/.test(gauche) && !/[+\-*/]/.test(gauche)) {
      s = droite;
    }
  }

  // Ponctuation finale et unités courantes accolées au résultat.
  s = s.replace(/[.;,]+$/, '').trim();
  s = s.replace(/\s*(cm|mm|km|m|kg|g|s|min|h|°|rad|€|%)\s*$/i, (m, u) => (u === '%' ? '/100' : '')).trim();

  return s;
}

// --- 4. Correction d'une question -------------------------------------------

// Renvoie un score continu dans [0, 1] : le moteur adaptatif sait exploiter une
// réponse à moitié juste (deux bonnes cases sur trois) mieux qu'un binaire.
export function corriger(q, valeur) {
  const type = q.type || 'qcm';
  const vide = valeur === null || valeur === undefined
    || (typeof valeur === 'string' && !valeur.trim())
    || (Array.isArray(valeur) && !valeur.length);
  if (vide) return { score: 0, correct: false, message: 'Pas de réponse.' };

  // Les formats à saisie libre tolèrent une rédaction : « x = 2 » vaut « 2 ».
  const saisie = ['numerique', 'expression', 'ensemble'].includes(type)
    ? nettoyerReponse(valeur) : valeur;

  switch (type) {
    case 'numerique': {
      const attendu = typeof q.reponse === 'string' ? safeEval(q.reponse) : Number(q.reponse);
      const obtenu = safeEval(saisie);
      if (!Number.isFinite(obtenu)) return { score: 0, correct: false, message: 'Réponse illisible.' };
      const tol = q.tolerance ?? Math.max(1e-9, Math.abs(attendu) * 1e-6);
      const ok = Math.abs(obtenu - attendu) <= tol;
      // Signe inversé : erreur de calcul, pas d'incompréhension. Crédit partiel.
      const presque = !ok && Math.abs(obtenu + attendu) <= tol && attendu !== 0;
      return {
        score: ok ? 1 : (presque ? 0.35 : 0), correct: ok,
        message: ok ? null : (presque ? 'Bon en valeur absolue, mais le signe est faux.' : null),
      };
    }

    case 'expression': {
      const r = expressionsEquivalentes(saisie, String(q.reponse), { variables: q.variables });
      if (r.ok) return { score: 1, correct: true };
      if (r.raison === 'syntaxe') return { score: 0, correct: false, message: 'Expression impossible à interpréter.' };
      for (const alt of q.alternatives || []) {
        if (expressionsEquivalentes(saisie, String(alt), { variables: q.variables }).ok) {
          return { score: 1, correct: true };
        }
      }
      // Une primitive juste à une constante près, ou un facteur constant oublié.
      const partiel = q.constantePres && constanteDeDifference(saisie, String(q.reponse), q.variables);
      if (partiel) return { score: 0.6, correct: false, message: `Juste à une constante près (${partiel.toFixed(2)}).` };
      if (r.raison === 'variable') {
        return { score: 0, correct: false, message: 'La réponse utilise une variable absente de l\'énoncé.' };
      }
      return { score: 0, correct: false };
    }

    // Ensemble de valeurs : l'ordre et les doublons n'ont pas de sens, et les
    // séparateurs varient d'un élève à l'autre ({1;2}, 1, 2, [1 2]…).
    case 'ensemble': {
      const decouper = (x) => String(x).replace(/^[[{(]|[\]})]$/g, '')
        .split(/[;,]/).map((v) => v.trim()).filter(Boolean);
      const attendus = Array.isArray(q.reponse) ? q.reponse.map(String) : decouper(q.reponse);
      const donnes = decouper(saisie);
      const tol = q.tolerance ?? 1e-6;

      const correspond = (a, b) => {
        const va = safeEval(a);
        const vb = safeEval(b);
        if (Number.isFinite(va) && Number.isFinite(vb)) return Math.abs(va - vb) <= tol;
        return expressionsEquivalentes(a, b, { variables: q.variables }).ok;
      };

      const restants = [...attendus];
      let trouves = 0;
      for (const d of donnes) {
        const i = restants.findIndex((a) => correspond(d, a));
        if (i >= 0) { restants.splice(i, 1); trouves += 1; }
      }
      const enTrop = donnes.length - trouves;
      // On sanctionne autant l'oubli que l'ajout : proposer toutes les valeurs
      // imaginables ne doit pas être une stratégie payante.
      const score = Math.max(0, (trouves - enTrop) / Math.max(1, attendus.length));
      const exact = trouves === attendus.length && enTrop === 0;
      return {
        score: exact ? 1 : score * 0.8,
        correct: exact,
        message: exact ? null
          : (enTrop ? `${enTrop} valeur(s) en trop.` : `${attendus.length - trouves} valeur(s) manquante(s).`),
      };
    }

    case 'texte': {
      const attendus = [q.reponse, ...(q.alternatives || [])].map(plier);
      const donne = plier(valeur);
      if (attendus.includes(donne)) return { score: 1, correct: true };
      // Tolérance : la réponse contient le mot-clé attendu au milieu d'une phrase.
      if (attendus.some((a) => a && donne.includes(a))) return { score: 0.85, correct: true };
      return { score: 0, correct: false };
    }

    case 'multiple': {
      const attendu = new Set((q.reponse || []).map(Number));
      const donne = new Set((Array.isArray(valeur) ? valeur : [valeur]).map(Number));
      const total = (q.choix || []).length || 1;
      let justes = 0;
      for (let i = 0; i < total; i += 1) {
        if (attendu.has(i) === donne.has(i)) justes += 1;
      }
      // Score = proportion de cases correctement décidées, ramenée à [0,1] en
      // retirant le hasard (tout cocher ou rien cocher ne doit pas payer).
      const brut = justes / total;
      const seuil = Math.max(attendu.size, total - attendu.size) / total;
      const score = brut >= 1 ? 1 : Math.max(0, (brut - seuil) / (1 - seuil + 1e-9)) * 0.8;
      return { score, correct: brut >= 1 };
    }

    case 'ordre': {
      const attendu = q.reponse || [];
      const donne = Array.isArray(valeur) ? valeur : [];
      if (donne.length !== attendu.length) return { score: 0, correct: false };
      let paires = 0;
      let justes = 0;
      for (let i = 0; i < attendu.length; i += 1) {
        for (let j = i + 1; j < attendu.length; j += 1) {
          paires += 1;
          const a = donne.indexOf(attendu[i]);
          const b = donne.indexOf(attendu[j]);
          if (a < b) justes += 1;
        }
      }
      const tau = paires ? justes / paires : 1;
      const exact = donne.every((v, i) => v === attendu[i]);
      return { score: exact ? 1 : Math.max(0, (tau - 0.5) * 1.6), correct: exact };
    }

    case 'redaction':
      // Corrigée à part (clé de résultat, critères, IA) — voir corrigerRedaction.
      return { score: null, correct: null, message: 'Correction différée.' };

    default: {
      const ok = Number(valeur) === Number(q.reponse);
      return { score: ok ? 1 : 0, correct: ok };
    }
  }
}

function safeEval(x) {
  try { return compiler(String(x))({}); } catch { return NaN; }
}

function constanteDeDifference(saisie, reference, variables) {
  try {
    const fa = compiler(saisie);
    const fb = compiler(reference);
    const noms = variables && variables.length ? variables
      : [...new Set([...(fa.variables || []), ...(fb.variables || [])])];
    if (!noms.length) return null;
    const ecarts = [];
    for (let k = 0; k < 10; k += 1) {
      const point = {};
      for (const nom of noms) point[nom] = 0.4 + Math.random() * 2.4;
      const d = fa(point) - fb(point);
      if (Number.isFinite(d)) ecarts.push(d);
    }
    if (ecarts.length < 4) return null;
    const moy = ecarts.reduce((a, b) => a + b, 0) / ecarts.length;
    if (Math.abs(moy) < 1e-9) return null;
    return ecarts.every((d) => Math.abs(d - moy) < 1e-6 * (1 + Math.abs(moy))) ? moy : null;
  } catch { return null; }
}

// --- 5. Réponses rédigées ----------------------------------------------------

// Trois niveaux de correction, du plus fiable au plus souple :
//   1. la clé de résultat (`resultat`) quand la réponse finale est imposée ;
//   2. les critères, détectés par mots-clés dans la rédaction ;
//   3. l'IA, si une clé d'API est configurée (voir src/main/ia.js).
export function corrigerRedactionLocale(q, texte) {
  const criteres = q.criteres || [];
  const plie = plier(texte);
  const mots = plie.split(' ').filter(Boolean).length;

  const detail = criteres.map((c) => {
    const groupes = c.motsCles || c.mots || [];
    // Un critère est retenu si chacun de ses groupes d'alternatives apparaît.
    const vu = groupes.length
      ? groupes.every((groupe) => (Array.isArray(groupe) ? groupe : [groupe]).some((m) => plie.includes(plier(m))))
      : false;
    return { id: c.id, libelle: c.libelle, poids: c.poids ?? 1, acquis: vu, source: 'mots-cles' };
  });

  let cle = null;
  if (q.resultat) {
    const trouve = extraireResultat(texte, q.resultat);
    cle = { libelle: 'Résultat final', poids: q.resultat.poids ?? 2, acquis: trouve, source: 'cle' };
    detail.unshift(cle);
  }

  const total = detail.reduce((s, d) => s + d.poids, 0) || 1;
  const obtenu = detail.reduce((s, d) => s + (d.acquis ? d.poids : 0), 0);
  const score = obtenu / total;

  return {
    score,
    correct: score >= 0.7 && (!cle || cle.acquis),
    detail,
    mots,
    fiabilite: q.resultat ? 'clé de résultat + mots-clés' : 'mots-clés seulement',
  };
}

// Cherche, dans la rédaction, un nombre ou une expression égale au résultat
// attendu. On balaie les fragments plausibles plutôt que d'exiger un format.
function extraireResultat(texte, resultat) {
  const cible = String(resultat.valeur ?? resultat);
  const type = resultat.type || (Number.isFinite(Number(cible)) ? 'numerique' : 'expression');
  const brut = normaliserSaisie(texte);

  // On privilégie ce qui suit le dernier « = », puis la dernière ligne.
  const fragments = [];
  const morceaux = brut.split('=');
  if (morceaux.length > 1) fragments.push(morceaux[morceaux.length - 1]);
  fragments.push(...String(texte).split(/[\n.;]/).map(normaliserSaisie).reverse());
  fragments.push(brut);

  for (const frag of fragments) {
    const f = frag.trim();
    if (!f) continue;
    if (type === 'numerique') {
      const attendu = safeEval(cible);
      const tol = resultat.tolerance ?? Math.max(1e-9, Math.abs(attendu) * 1e-4);
      for (const m of f.match(/-?\d+(?:\.\d+)?(?:\/\d+(?:\.\d+)?)?/g) || []) {
        if (Math.abs(safeEval(m) - attendu) <= tol) return true;
      }
      if (Math.abs(safeEval(f) - attendu) <= tol) return true;
    } else if (expressionsEquivalentes(f, cible, { variables: resultat.variables }).ok) {
      return true;
    }
  }
  return false;
}
