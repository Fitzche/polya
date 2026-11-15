// Vérification de calculs — sans corrigé, sans réseau, sans IA.
//
// Ces outils servent à relire ses propres calculs avant d'envoyer un problème
// à un correcteur. Ils ne connaissent aucune solution : le vérificateur de
// chaîne compare une ligne à la précédente, le banc d'essai compare une
// affirmation à elle-même sur des cas particuliers. Ils sont donc, par
// construction, incapables de souffler la réponse.
//
// Règle qui gouverne tout le module : **on n'annonce une erreur que si on peut
// l'exhiber**. Chaque verdict « faux » vient avec un contre-exemple numérique.
// Tout ce qui n'est pas démontrable est rangé dans « non vérifié » avec sa
// raison — jamais dans les erreurs. Un outil qui crie au loup ne sert à rien :
// on perdrait son temps à défendre un raisonnement juste.

import { compiler, evaluer, expressionsEquivalentes } from './reponses.js';

// --- 1. Ce que l'évaluateur ne sait pas lire ---------------------------------

// Sans ce garde-fou, `\sum` deviendrait le produit s·u·m — l'outil annoncerait
// alors une faute inexistante sur une ligne parfaitement juste.
const NON_SUPPORTE = [
  [/\\(sum|prod|int|iint|oint|bigcup|bigcap)\b|[∑∏∫]/, 'somme, produit ou intégrale'],
  [/\\lim\b|\\to\b|→/, 'passage à la limite'],
  [/\\binom\b|\\choose\b/, 'coefficient binomial'],
  [/\\begin\s*\{/, 'environnement (système, matrice, tableau)'],
  [/\\(cdots|ldots|dots|vdots|hdots)\b|…/, 'points de suspension'],
  [/\\(partial|nabla)\b|∂/, 'dérivée partielle'],
  [/\\(overline|widehat|hat|vec|bar|overrightarrow)\b/, 'notation surmontée'],
  [/\\(mathbb|forall|exists|subset|cup|cap|setminus|varnothing|emptyset)\b|[∀∃⊂∪∩∅]/, 'notation ensembliste'],
  [/\\(equiv|pmod|bmod)\b|≡/, 'congruence'],
  [/\\(cases|matrix|pmatrix|vmatrix)\b/, 'environnement'],
  [/\\(in|notin|mid|nmid)\b|[∈∉∣]/, 'relation d\'appartenance ou de divisibilité'],
];

// Un nom : une lettre, éventuellement primée, éventuellement appliquée à des
// arguments simples. « f(x) = 2x » définit f, ce n'est pas une identité à
// vérifier — et l'évaluateur y lirait le produit f·x.
const NOM = /^[A-Za-z]'*(\s*\(\s*[A-Za-z0-9]+\s*(,\s*[A-Za-z0-9]+\s*)*\))?$/;

// Lettres traditionnellement utilisées comme noms de fonction. On exige qu'aucune
// lettre ne les précède, sinon le « h » de sinh(x) serait pris pour une fonction
// inconnue. Heuristique assumée : `x(x+2)` reste lu comme un produit, ce qui est
// bien l'intention en écriture mathématique courante.
const APPEL_FONCTION = /(^|[^A-Za-z])[fghuvwPQRSTFGH]\s*\(/;

/**
 * Renvoie la raison pour laquelle un membre n'est pas vérifiable, ou `null`.
 * C'est le cœur de la précision de l'outil : mieux vaut renoncer que se tromper.
 */
export function obstacleA(membre) {
  const s = String(membre ?? '').trim();
  if (!s) return 'membre vide';
  for (const [motif, nom] of NON_SUPPORTE) if (motif.test(s)) return nom;
  // `normaliserSaisie` efface les indices : u_n et u_{n+1} deviendraient le même
  // « u » et toute récurrence serait déclarée fausse.
  if (/_/.test(s)) return 'indice (u_n, a_{n+1}) — indistinguables une fois évalués';
  if (/'/.test(s)) return 'notation de dérivée';
  if (NOM.test(s)) return 'définition — on ne vérifie pas un nom';
  if (APPEL_FONCTION.test(s)) return 'notation de fonction';
  try { compiler(s); } catch { return 'expression illisible pour l\'évaluateur'; }
  return null;
}

// --- 2. Découpage d'une rédaction en étapes ----------------------------------

const RELATEURS = '=⩽⩾<>≠';

// Ramène les relations LaTeX à un caractère unique, ce qui rend le découpage
// trivial. L'ordre compte : `\leqslant` avant `\leq` avant `\le`.
export function canoniserRelations(ligne) {
  return String(ligne ?? '')
    .replace(/\\leqslant|\\leq\b|\\le\b/g, '⩽')
    .replace(/\\geqslant|\\geq\b|\\ge\b/g, '⩾')
    .replace(/\\neq\b|\\ne\b/g, '≠')
    .replace(/≤/g, '⩽').replace(/≥/g, '⩾');
}

// Les environnements d'alignement portent la structure de la chaîne : `\\`
// sépare les lignes, `&` marque la colonne du relateur.
export function preparerTexte(source) {
  return String(source ?? '')
    .replace(/\\begin\s*\{(align|eqnarray|gather|split)\*?\}/g, '\n')
    .replace(/\\end\s*\{(align|eqnarray|gather|split)\*?\}/g, '\n')
    // Un « \\ » en fin de ligne ne vaut qu'une seule rupture : sinon il laisse
    // derrière lui une ligne vide, et une ligne vide rompt la chaîne — les
    // continuations « &= … » perdraient leur membre de gauche.
    .replace(/\\\\[ \t]*\r?\n/g, '\n')
    .replace(/\\\\/g, '\n')
    .replace(/&/g, ' ');
}

// Découpe une ligne sur les relateurs de premier niveau (hors accolades).
function decouper(ligne) {
  const morceaux = [{ rel: null, texte: '' }];
  let profondeur = 0;
  for (const c of ligne) {
    if (c === '{' || c === '(') profondeur += 1;
    else if (c === '}' || c === ')') profondeur -= 1;
    if (profondeur === 0 && RELATEURS.includes(c)) morceaux.push({ rel: c, texte: '' });
    else morceaux[morceaux.length - 1].texte += c;
  }
  return morceaux;
}

/**
 * Extrait la suite des étapes d'une rédaction.
 * Une ligne qui commence par un relateur poursuit la chaîne de la précédente —
 * c'est l'écriture usuelle en `align`. Une ligne sans relateur (de la prose)
 * rompt la chaîne : on ne relie pas deux calculs séparés par un raisonnement.
 */
export function analyserChaine(source) {
  const etapes = [];
  let precedent = null;

  preparerTexte(source).split('\n').forEach((brute, i) => {
    const ligne = canoniserRelations(brute).replace(/\$+/g, ' ').trim();
    if (!ligne || ![...RELATEURS].some((r) => ligne.includes(r))) { precedent = null; return; }

    const morceaux = decouper(ligne);
    let gauche = morceaux[0].texte.trim() || precedent;
    for (let k = 1; k < morceaux.length; k += 1) {
      const droite = morceaux[k].texte.trim();
      if (gauche && droite) {
        etapes.push({ gauche, droite, relation: morceaux[k].rel, ligne: i + 1 });
      }
      gauche = droite;
    }
    precedent = gauche;
  });
  return etapes;
}

// --- 3. Vérification d'une étape ---------------------------------------------

const RAISONS = {
  syntaxe: 'expression illisible pour l\'évaluateur',
  reference: 'expression illisible pour l\'évaluateur',
  variable: 'les deux membres n\'ont pas les mêmes variables',
  domaine: 'domaine trop étroit pour conclure',
};

export function verifierEtape(etape) {
  if (etape.relation !== '=') {
    // Une inégalité ne tient souvent que sous contrainte (x > 0, n ⩾ 2) ; la
    // tester sur des points quelconques produirait de fausses alertes. Le banc
    // d'essai, où l'on déclare la plage, est fait pour ça.
    return { etat: 'ignore', raison: `relation « ${etape.relation} » — à passer au banc d'essai` };
  }
  for (const membre of [etape.gauche, etape.droite]) {
    const obstacle = obstacleA(membre);
    if (obstacle) return { etat: 'ignore', raison: obstacle };
  }

  const r = expressionsEquivalentes(etape.gauche, etape.droite, { essais: 30 });
  if (r.ok) return { etat: 'ok' };
  // Seul un désaccord numérique constaté vaut condamnation : c'est ce qui
  // garantit que toute erreur signalée vient avec sa preuve.
  if (r.raison !== 'valeurs' && r.raison !== 'constante') {
    return { etat: 'ignore', raison: RAISONS[r.raison] || r.raison };
  }
  const point = r.point || {};
  try {
    return {
      etat: 'faux', point,
      valeurGauche: evaluer(etape.gauche, point),
      valeurDroite: evaluer(etape.droite, point),
    };
  } catch {
    return { etat: 'ignore', raison: RAISONS.syntaxe };
  }
}

/** Vérifie toute une rédaction. Renvoie les étapes annotées et un résumé. */
export function verifierChaine(source) {
  const etapes = analyserChaine(source).map((e) => ({ ...e, ...verifierEtape(e) }));
  const resume = {
    total: etapes.length,
    ok: etapes.filter((e) => e.etat === 'ok').length,
    faux: etapes.filter((e) => e.etat === 'faux').length,
    ignore: etapes.filter((e) => e.etat === 'ignore').length,
  };
  resume.premiereFausse = etapes.findIndex((e) => e.etat === 'faux');
  return { etapes, resume };
}

// --- 4. Banc d'essai ---------------------------------------------------------

// Au-delà de cette taille, les entiers ne sont plus représentés exactement :
// 2^53 + 1 vaut 2^53 en virgule flottante. Continuer produirait des
// contre-exemples imaginaires sur des identités pourtant justes.
const PRECISION_MAX = 9e15;

const proche = (a, b, t) => Math.abs(a - b) <= Math.max(t, t * Math.max(Math.abs(a), Math.abs(b)));

export const RELATIONS_BANC = {
  '=': { label: 'est égal à', test: (a, b, t) => proche(a, b, t) },
  '≠': { label: 'est différent de', test: (a, b, t) => !proche(a, b, t) },
  '⩽': { label: 'est inférieur ou égal à', test: (a, b, t) => a <= b + t * Math.max(1, Math.abs(b)) },
  '<': { label: 'est strictement inférieur à', test: (a, b, t) => a < b - t * Math.max(1, Math.abs(b)) },
  '⩾': { label: 'est supérieur ou égal à', test: (a, b, t) => a >= b - t * Math.max(1, Math.abs(b)) },
  '>': { label: 'est strictement supérieur à', test: (a, b, t) => a > b + t * Math.max(1, Math.abs(b)) },
  '|': {
    label: 'divise',
    test: (a, b) => Number.isInteger(a) && Number.isInteger(b) && a !== 0 && b % a === 0,
  },
};

// Énumère les points d'une grille de variables, plafonnée en nombre de cas.
function* grille(variables, maxCas) {
  const listes = variables.map(({ de, a, pas = 1 }) => {
    const out = [];
    const p = Math.abs(pas) || 1;
    for (let v = de; v <= a + 1e-9 && out.length < 100000; v += p) out.push(Number(v.toFixed(10)));
    return out;
  });
  const indices = listes.map(() => 0);
  let compte = 0;
  if (listes.some((l) => !l.length)) return;
  for (;;) {
    const point = {};
    variables.forEach((v, i) => { point[v.nom] = listes[i][indices[i]]; });
    yield point;
    compte += 1;
    if (compte >= maxCas) return;
    let k = listes.length - 1;
    while (k >= 0) {
      indices[k] += 1;
      if (indices[k] < listes[k].length) break;
      indices[k] = 0;
      k -= 1;
    }
    if (k < 0) return;
  }
}

/**
 * Teste une affirmation sur des cas particuliers.
 * `variables` : `[{ nom, de, a, pas }]`. Renvoie le premier contre-exemple.
 */
export function testerAffirmation({
  gauche, droite, relation = '=', variables = [], maxCas = 4000, tolerance = 1e-9,
} = {}) {
  const test = RELATIONS_BANC[relation]?.test;
  if (!test) return { etat: 'erreur', message: `relation « ${relation} » inconnue` };

  let fg;
  let fd;
  try { fg = compiler(gauche); } catch (e) { return { etat: 'erreur', message: `membre de gauche illisible : ${e.message}` }; }
  try { fd = compiler(droite); } catch (e) { return { etat: 'erreur', message: `membre de droite illisible : ${e.message}` }; }

  const attendues = new Set([...(fg.variables || []), ...(fd.variables || [])]);
  for (const v of variables) attendues.delete(v.nom);
  if (attendues.size) {
    return { etat: 'erreur', message: `variable sans plage : ${[...attendues].join(', ')}` };
  }
  if (!variables.length) {
    const a = fg({});
    const b = fd({});
    return test(a, b, tolerance)
      ? { etat: 'ok', testes: 1, ignores: 0 }
      : { etat: 'contre-exemple', point: {}, gauche: a, droite: b, testes: 1, ignores: 0 };
  }

  let testes = 0;
  let ignores = 0;
  let horsPrecision = 0;
  for (const point of grille(variables, maxCas)) {
    const a = fg(point);
    const b = fd(point);
    if (!Number.isFinite(a) || !Number.isFinite(b)) { ignores += 1; continue; }
    if (Math.abs(a) > PRECISION_MAX || Math.abs(b) > PRECISION_MAX) { horsPrecision += 1; continue; }
    testes += 1;
    if (!test(a, b, tolerance)) {
      return { etat: 'contre-exemple', point, gauche: a, droite: b, testes, ignores, horsPrecision };
    }
  }
  if (!testes) return { etat: 'indecis', testes, ignores, horsPrecision, message: 'aucun cas exploitable sur cette plage' };
  return { etat: 'ok', testes, ignores, horsPrecision };
}

/**
 * Compare une suite définie par récurrence à une forme close supposée.
 * `recurrence` s'écrit en fonction de `u` (le terme courant) et de `n`.
 */
export function testerSuite({
  premier, indice = 0, recurrence, forme, jusqua = 40, tolerance = 1e-9,
} = {}) {
  let u;
  let suivant;
  let close;
  try { u = evaluer(premier, {}); } catch (e) { return { etat: 'erreur', message: `terme initial illisible : ${e.message}` }; }
  if (!Number.isFinite(u)) return { etat: 'erreur', message: 'le terme initial n\'est pas un nombre' };
  try { suivant = compiler(recurrence); } catch (e) { return { etat: 'erreur', message: `récurrence illisible : ${e.message}` }; }
  try { close = compiler(forme); } catch (e) { return { etat: 'erreur', message: `forme close illisible : ${e.message}` }; }

  const inconnues = [...new Set([...(suivant.variables || []), ...(close.variables || [])])]
    .filter((v) => v !== 'u' && v !== 'n');
  if (inconnues.length) {
    return { etat: 'erreur', message: `variable inattendue : ${inconnues.join(', ')} (seuls u et n sont admis)` };
  }

  let testes = 0;
  for (let n = indice; n <= jusqua; n += 1) {
    if (Math.abs(u) > PRECISION_MAX) {
      return testes
        ? { etat: 'ok', testes, arret: n, message: `au-delà de n = ${n}, les termes dépassent la précision des nombres` }
        : { etat: 'indecis', testes, message: 'les termes dépassent la précision dès le début' };
    }
    const attendu = close({ n });
    if (!Number.isFinite(attendu)) return { etat: 'indecis', testes, arret: n, message: `la forme close n'est pas définie en n = ${n}` };
    testes += 1;
    if (!proche(u, attendu, tolerance)) {
      return { etat: 'contre-exemple', n, suite: u, forme: attendu, testes };
    }
    u = suivant({ u, n });
    if (!Number.isFinite(u)) {
      return { etat: 'ok', testes, arret: n + 1, message: `la récurrence cesse d'être calculable en n = ${n + 1}` };
    }
  }
  return { etat: 'ok', testes };
}
