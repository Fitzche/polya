// Cartes de révision : les quatre types, leur instanciation et la correction.
//
//   classique     recto / verso en texte libre (Markdown + LaTeX)
//   formule       recto en texte, verso en LaTeX rendu — la réponse écrite est
//                 comparée comme une expression, donc `(x+1)^2` vaut `x^2+2x+1`
//   trou          un texte à compléter : « Le discriminant vaut {{b^2-4ac}} »
//   manipulation  un gabarit tiré au sort à chaque fois — « Développer
//                 $(ax+b)^2$ » avec a et b dans des plages — dont la réponse est
//                 vérifiée par le correcteur d'exercices
//
// Tout ici est pur : tirage, substitution, nettoyage, correction. L'aléa est
// injecté pour que les tests soient reproductibles.

import { expressionsEquivalentes, nettoyerReponse, plier } from '../reponses.js';
import { segmenter } from './mathraining-texte.js';

export const TYPES = {
  classique: 'Question / réponse',
  formule: 'Formule à connaître',
  trou: 'Texte à trous',
  manipulation: 'Manipulation d\'expression',
};

// --- Paramètres d'un gabarit -------------------------------------------------------
//
//   a: 1..5          entier de 1 à 5
//   b: -5..5 sans 0  entier de -5 à 5, jamais nul
//   k: 2, 3, 5       une valeur parmi celles-ci
// Une lettre par paramètre ; x et y sont réservés à la variable.

export function parserParametres(texte) {
  const params = [];
  const erreurs = [];
  for (const brute of String(texte || '').split('\n')) {
    const ligne = brute.trim();
    if (!ligne) continue;
    const m = /^([A-Za-z])\s*[:=]\s*(.+)$/.exec(ligne);
    if (!m) { erreurs.push(`« ${ligne} » : attendu « a: 1..5 » ou « k: 2, 3, 5 »`); continue; }
    const nom = m[1];
    if (nom === 'x' || nom === 'y') { erreurs.push(`« ${nom} » est réservé à la variable`); continue; }
    const sansZero = /sans\s+0\s*$/i.test(m[2]);
    const reste = m[2].replace(/\s*sans\s+0\s*$/i, '').trim();
    const plage = /^(-?\d+)\s*\.\.\s*(-?\d+)$/.exec(reste);
    if (plage) {
      const min = Number(plage[1]);
      const max = Number(plage[2]);
      if (min > max || (sansZero && min === 0 && max === 0)) { erreurs.push(`« ${nom} » : plage vide`); continue; }
      params.push({ nom, min, max, sansZero });
      continue;
    }
    const valeurs = reste.split(/[,;]/).map((v) => v.trim()).filter(Boolean).map(Number);
    if (valeurs.length && valeurs.every(Number.isFinite)) {
      params.push({ nom, valeurs: sansZero ? valeurs.filter((v) => v !== 0) : valeurs });
      continue;
    }
    erreurs.push(`« ${ligne} » : valeurs illisibles`);
  }
  return { params, erreurs };
}

export function tirerParametres(params, alea = Math.random) {
  const v = {};
  for (const p of params) {
    if (p.valeurs) { v[p.nom] = p.valeurs[Math.floor(alea() * p.valeurs.length)]; continue; }
    let x;
    do { x = p.min + Math.floor(alea() * (p.max - p.min + 1)); } while (p.sansZero && x === 0);
    v[p.nom] = x;
  }
  return v;
}

// --- Substitution et nettoyage ------------------------------------------------------

/**
 * Remplace chaque paramètre par sa valeur — entre parenthèses si négative, et
 * précédée de \cdot quand elle suit un nombre (`2ab` avec a = 2 ne doit pas
 * devenir `22b`). Puis on replie les nombres (`2^2` → `4`, `2\cdot 3` → `6`) et
 * on efface ce qu'un humain n'écrirait pas : `1x` → `x`, `+ (-3)` → `- 3`.
 * Les commandes LaTeX ne sont pas touchées : le a de \alpha n'est pas un paramètre.
 */
export function instancier(gabarit, valeurs, { prose = false } = {}) {
  const traiter = (morceau) => {
    let s = String(morceau || '');
    for (const [nom, val] of Object.entries(valeurs)) {
      // Précédé d'un antislash ou d'une lettre, c'est une commande ou la suite
      // d'un mot ; suivi d'une lettre, c'est un produit (ab, ax) : on remplace.
      const motif = new RegExp(`(?<![\\\\A-Za-z])${nom}`, 'g');
      s = s.replace(motif, (m, index) => {
        const texte = val < 0 ? `(${val})` : String(val);
        const avant = s[index - 1];
        return avant && /[0-9)]/.test(avant) ? `\\cdot ${texte}` : texte;
      });
    }
    return nettoyer(plierNombres(s));
  };
  if (!prose) return traiter(gabarit);
  // Une consigne mêle prose et formules : seules les formules sont touchées,
  // sinon le p de « pour » serait pris pour un paramètre.
  const src = String(gabarit || '');
  return segmenter(src).map((seg) => {
    const brut = src.slice(seg.debut, seg.fin);
    if (seg.type !== 'math' || seg.ouvert) return brut;
    const corps = brut.slice(seg.ouvre.length, brut.length - seg.ferme.length);
    return seg.ouvre + traiter(corps) + seg.ferme;
  }).join('');
}
const fmt = (v, parentheses = false) => {
  const r = Math.round(v * 1e9) / 1e9;
  return r < 0 || parentheses ? `(${r})` : String(r);
};
// Un nombre, éventuellement négatif entre parenthèses : deux groupes de capture.
const NOMBRE = '(?:\\((-?\\d+(?:\\.\\d+)?)\\)|(-?\\d+(?:\\.\\d+)?))';
const lire = (paren, nu) => Number(paren !== undefined ? paren : nu);
const RE_PUISSANCE = new RegExp(`${NOMBRE}\\s*\\^\\s*(\\d+)`, 'g');
const RE_PRODUIT = new RegExp(`${NOMBRE}\\s*\\\\cdot\\s*${NOMBRE}`, 'g');
const RE_SOMME = new RegExp(`\\(\\s*${NOMBRE}\\s*([+-])\\s*${NOMBRE}\\s*\\)`, 'g');
const RE_JUXTA = new RegExp(`(\\d+)\\s*\\(\\s*${NOMBRE}\\s*\\)`, 'g');                   // 25(26) → 650
const RE_DIVISION = new RegExp(`(?<![\\d.])${NOMBRE}\\s*/\\s*(\\d+)(?![\\d.])`, 'g');   // 650/2 → 325 si exact

/** Replie les sous-expressions purement numériques : puissances, produits par \cdot, sommes entre parenthèses. */
export function plierNombres(s) {
  let t = String(s);
  for (let k = 0; k < 12; k += 1) {
    const avant = t;
    t = t.replace(RE_PUISSANCE, (m, p, n, e) => fmt(lire(p, n) ** Number(e)));
    t = t.replace(RE_PRODUIT, (m, p1, n1, p2, n2) => fmt(lire(p1, n1) * lire(p2, n2)));
    t = t.replace(RE_SOMME, (m, p1, n1, op, p2, n2) => fmt(op === '+' ? lire(p1, n1) + lire(p2, n2) : lire(p1, n1) - lire(p2, n2), true));
    t = t.replace(RE_JUXTA, (m, a, p, n) => fmt(Number(a) * lire(p, n)));
    t = t.replace(RE_DIVISION, (m, p, n, d) => { const q = lire(p, n) / Number(d); return Number.isInteger(q) ? fmt(q) : m; });
    if (t === avant) break;
  }
  return t;
}

export function nettoyer(s) {
  return String(s)
    .replace(/(^|[\s=+\-*/^])\((\d+(?:\.\d+)?)\)(?=$|[\s=+\-*/)])/g, '$1$2')    // (26) isolé, x^(2) → 26, x^2
    .replace(/\+\s*\((-\d+(?:\.\d+)?)\)/g, (_, n) => `- ${n.slice(1)}`)         // + (-3) → - 3
    .replace(/-\s*\((-\d+(?:\.\d+)?)\)/g, (_, n) => `+ ${n.slice(1)}`)          // - (-3) → + 3
    .replace(/(^|[\s=(+\-*/{])\((-\d+(?:\.\d+)?)\)(?=\s*[a-zA-Z\\(])/g, '$1$2')  // (-3)x → -3x
    .replace(/(?<![\d.])1\s*(?=[a-zA-Z\\(])/g, '')                              // 1x, 1 x → x
    .replace(/(?<![\d.\w])-\s*1\s*(?=[a-zA-Z\\(])/g, '-')                       // -1x → -x
    .replace(/\+\s*-\s*/g, '- ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

// --- Trous ----------------------------------------------------------------------------

/** « Le discriminant vaut {{b^2-4ac}} » → affichage avec blancs et réponses. */
export function trous(texte) {
  const reponses = [];
  const affichage = String(texte || '').replace(/\{\{([^}]*)\}\}/g, (_, r) => { reponses.push(r.trim()); return '＿＿＿'; });
  return { affichage, reponses };
}

// --- Instance d'une carte -----------------------------------------------------------------

/**
 * Une carte prête à être posée : ce qu'on montre au recto, ce qu'on attend, ce
 * qu'on montre au verso. Pour une manipulation, chaque appel tire de nouveaux
 * paramètres.
 */
export function instancierCarte(carte, alea = Math.random) {
  const type = carte.type || 'classique';
  if (type === 'manipulation') {
    const { params } = parserParametres(carte.parametres);
    const valeurs = tirerParametres(params, alea);
    const consigne = instancier(carte.recto, valeurs, { prose: true });
    const attendu = instancier(carte.reponse, valeurs);
    return { type, recto: consigne, attendu, verso: `$${attendu}$`, valeurs };
  }
  if (type === 'trou') {
    const { affichage, reponses } = trous(carte.recto);
    return {
      type, recto: affichage, attendu: reponses.join(' ; '), reponses,
      verso: String(carte.recto || '').replace(/\{\{([^}]*)\}\}/g, '**$1**'),
    };
  }
  if (type === 'formule') {
    const tex = String(carte.verso || '').replace(/^\$+|\$+$/g, '').trim();
    return { type, recto: carte.recto || '', attendu: tex, verso: `$$${tex}$$` };
  }
  return { type, recto: carte.recto || '', attendu: carte.verso || '', verso: carte.verso || '' };
}

// --- Correction -----------------------------------------------------------------------------

/** Compare une réponse à l'attendu : comme expression si les deux se lisent ainsi, sinon comme texte. */
// Un texte est traité comme une expression s'il en a l'allure : chiffre,
// opérateur, commande, exposant… « Paris » n'en a pas, et le lire comme le
// produit P·a·r·i·s serait absurde.
const ressembleAMaths = (t) => /[0-9=+\-*/^_\\()|]/.test(t)
  || /\b(sin|cos|tan|ln|log|exp|sqrt|pi)\b/i.test(t)
  || t.length <= 2;

export function comparer(saisie, attendu) {
  const s = String(saisie || '').trim();
  const a = String(attendu || '').trim();
  if (!s) return { ok: false, raison: 'vide' };
  if (ressembleAMaths(s) && ressembleAMaths(a)) {
    const r = expressionsEquivalentes(nettoyerReponse(s), nettoyerReponse(a));
    if (r.ok) return { ok: true, raison: 'expression' };
    if (['valeurs', 'variable', 'constante'].includes(r.raison)) return { ok: false, raison: r.raison };
  }
  // Sinon on compare les textes, accents, casse et ponctuation mis à part.
  return { ok: plier(s) === plier(a), raison: 'texte' };
}

/** Vérifie une réponse contre une instance ; un trou multiple attend `;` entre les réponses. */
export function verifierReponse(instance, saisie) {
  if (instance.type === 'trou' && instance.reponses.length > 1) {
    const parts = String(saisie || '').split(/[;\n]/).map((p) => p.trim());
    if (parts.length !== instance.reponses.length) return { ok: false, raison: 'nombre', attendu: instance.attendu };
    const ok = parts.every((p, i) => comparer(p, instance.reponses[i]).ok);
    return { ok, raison: ok ? 'trous' : 'valeurs', attendu: instance.attendu };
  }
  return { ...comparer(saisie, instance.attendu), attendu: instance.attendu };
}

// --- Choix multiples -------------------------------------------------------------------------

/** Quatre propositions dont la bonne, distracteurs pris parmi les autres cartes du paquet. */
export function choixQcm(instance, autresVersos, alea = Math.random) {
  const bon = instance.verso;
  const pool = [...new Set(autresVersos.filter((v) => v && v !== bon))];
  for (let i = pool.length - 1; i > 0; i -= 1) { const j = Math.floor(alea() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
  const choix = [{ texte: bon, bon: true }, ...pool.slice(0, 3).map((texte) => ({ texte, bon: false }))];
  for (let i = choix.length - 1; i > 0; i -= 1) { const j = Math.floor(alea() * (i + 1)); [choix[i], choix[j]] = [choix[j], choix[i]]; }
  return choix;
}

// --- Modèles de manipulations ------------------------------------------------------------------

export const MODELES_MANIPULATION = [
  { nom: 'Développer un carré', recto: 'Développer $(ax + b)^2$.', reponse: 'a^2 x^2 + 2ab x + b^2', parametres: 'a: 1..4\nb: -6..6 sans 0' },
  { nom: 'Développer un produit', recto: 'Développer $(x + a)(x + b)$.', reponse: 'x^2 + (a+b) x + ab', parametres: 'a: -5..5 sans 0\nb: -5..5 sans 0' },
  { nom: 'Dériver un polynôme', recto: 'Dériver $f(x) = a x^3 + b x^2 + c x$.', reponse: '3a x^2 + 2b x + c', parametres: 'a: 1..4\nb: -5..5 sans 0\nc: -6..6 sans 0' },
  { nom: 'Dériver un produit avec exponentielle', recto: 'Dériver $f(x) = x^n e^{kx}$.', reponse: 'n x^(n-1) e^(kx) + k x^n e^(kx)', parametres: 'n: 2..4\nk: 1..3' },
  { nom: 'Résoudre une équation du premier degré', recto: 'Résoudre $a x + b = c$ (donner $x$).', reponse: '(c - b)/a', parametres: 'a: 1..6\nb: -8..8\nc: -8..8' },
  { nom: 'Primitive d\'une puissance', recto: 'Donner une primitive de $x^n$ (sans constante).', reponse: 'x^(n+1)/(n+1)', parametres: 'n: 1..6' },
  { nom: 'Somme des premiers entiers', recto: 'Calculer $1 + 2 + \\dots + n$ pour $n = k$.', reponse: 'k(k+1)/2', parametres: 'k: 5..30' },
  { nom: 'Factoriser une différence de carrés', recto: 'Factoriser $x^2 - a^2$.', reponse: '(x-a)(x+a)', parametres: 'a: 2..9' },
];
