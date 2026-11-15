// Éditeur d'algorithme sans code : le modèle et la traduction.
//
// Le parti pris : on ne construit pas un langage de plus. On construit un
// **arbre de blocs** qui se traduit en Python lisible — celui que l'élève
// aurait écrit à la main. Il voit donc, à chaque clic, le programme grandir :
// l'éditeur est une passerelle vers le code, pas un substitut.
//
// Tout ce fichier est pur (ni DOM ni état global) pour être testable hors
// Electron : c'est `tools/test-algorithme.mjs` qui le vérifie.

/** Les blocs disponibles, dans l'ordre de la palette. */
export const BLOCS = {
  affectation: { nom: 'Affecter', gabarit: () => ({ type: 'affectation', variable: 'n', expression: '0' }) },
  afficher: { nom: 'Afficher', gabarit: () => ({ type: 'afficher', expression: 'n' }) },
  si: { nom: 'Si … sinon', gabarit: () => ({ type: 'si', condition: 'n > 0', alors: [], sinon: [] }) },
  tantque: { nom: 'Tant que', gabarit: () => ({ type: 'tantque', condition: 'n > 0', corps: [] }) },
  pour: { nom: 'Pour … de … à …', gabarit: () => ({ type: 'pour', variable: 'i', debut: '1', fin: '10', corps: [] }) },
  commentaire: { nom: 'Commentaire', gabarit: () => ({ type: 'commentaire', texte: 'ce que fait cette partie' }) },
};

/** Les listes d'enfants d'un bloc, par type. Sert à la fois au rendu et au parcours. */
export const ENFANTS = {
  si: ['alors', 'sinon'],
  tantque: ['corps'],
  pour: ['corps'],
};

const INDENT = '    ';

// Python et le français ne s'écrivent pas pareil : on traduit les opérateurs
// que l'élève tape naturellement. La substitution est textuelle et volontaire-
// ment minimale — on ne cherche pas à analyser l'expression.
const OPERATEURS = [
  [/\bet\b/g, 'and'],
  [/\bou\b/g, 'or'],
  [/\bnon\b/g, 'not'],
  [/≠/g, '!='],
  [/≤/g, '<='],
  [/≥/g, '>='],
  [/×/g, '*'],
  [/÷/g, '/'],
];

/** Traduit une expression saisie en une expression Python. */
export function expressionPython(texte) {
  let s = String(texte ?? '').trim();
  for (const [motif, vers] of OPERATEURS) s = s.replace(motif, vers);
  return s;
}

/**
 * Traduit un algorithme (liste de blocs) en Python.
 * @param {Array} blocs
 * @param {number} [niveau] profondeur d'indentation, usage interne
 * @returns {string}
 */
export function versPython(blocs, niveau = 0) {
  const marge = INDENT.repeat(niveau);
  const lignes = [];

  // Un corps vide produirait un bloc Python invalide : `pass` le comble.
  const corps = (liste, n) => (liste && liste.length ? versPython(liste, n) : `${INDENT.repeat(n)}pass`);

  for (const b of blocs || []) {
    if (!b || !b.type) continue;
    switch (b.type) {
      case 'affectation':
        lignes.push(`${marge}${(b.variable || 'x').trim()} = ${expressionPython(b.expression)}`);
        break;
      case 'afficher':
        lignes.push(`${marge}print(${expressionPython(b.expression)})`);
        break;
      case 'commentaire':
        // Un commentaire sur plusieurs lignes garde son `#` sur chacune.
        for (const l of String(b.texte ?? '').split('\n')) lignes.push(`${marge}# ${l}`);
        break;
      case 'si':
        lignes.push(`${marge}if ${expressionPython(b.condition)}:`);
        lignes.push(corps(b.alors, niveau + 1));
        if (b.sinon && b.sinon.length) {
          lignes.push(`${marge}else:`);
          lignes.push(corps(b.sinon, niveau + 1));
        }
        break;
      case 'tantque':
        lignes.push(`${marge}while ${expressionPython(b.condition)}:`);
        lignes.push(corps(b.corps, niveau + 1));
        break;
      case 'pour': {
        // `range` exclut sa borne haute ; « de a à b » en français l'inclut.
        const fin = expressionPython(b.fin);
        const borne = /^-?\d+$/.test(fin) ? String(Number(fin) + 1) : `(${fin}) + 1`;
        lignes.push(`${marge}for ${(b.variable || 'i').trim()} in range(${expressionPython(b.debut)}, ${borne}):`);
        lignes.push(corps(b.corps, niveau + 1));
        break;
      }
      default:
        break;
    }
  }
  return lignes.join('\n');
}

/** Rend l'algorithme en pseudo-code français, pour la lecture et l'impression. */
export function versPseudoCode(blocs, niveau = 0) {
  const marge = '  '.repeat(niveau);
  const lignes = [];
  for (const b of blocs || []) {
    if (!b || !b.type) continue;
    switch (b.type) {
      case 'affectation': lignes.push(`${marge}${(b.variable || 'x').trim()} ← ${String(b.expression ?? '').trim()}`); break;
      case 'afficher': lignes.push(`${marge}Afficher ${String(b.expression ?? '').trim()}`); break;
      case 'commentaire': lignes.push(`${marge}« ${String(b.texte ?? '').trim()} »`); break;
      case 'si':
        lignes.push(`${marge}Si ${String(b.condition ?? '').trim()} alors`);
        if (b.alors?.length) lignes.push(versPseudoCode(b.alors, niveau + 1));
        if (b.sinon?.length) { lignes.push(`${marge}Sinon`); lignes.push(versPseudoCode(b.sinon, niveau + 1)); }
        lignes.push(`${marge}Fin Si`);
        break;
      case 'tantque':
        lignes.push(`${marge}Tant que ${String(b.condition ?? '').trim()} faire`);
        if (b.corps?.length) lignes.push(versPseudoCode(b.corps, niveau + 1));
        lignes.push(`${marge}Fin Tant que`);
        break;
      case 'pour':
        lignes.push(`${marge}Pour ${(b.variable || 'i').trim()} allant de ${String(b.debut ?? '').trim()} à ${String(b.fin ?? '').trim()}`);
        if (b.corps?.length) lignes.push(versPseudoCode(b.corps, niveau + 1));
        lignes.push(`${marge}Fin Pour`);
        break;
      default: break;
    }
  }
  return lignes.join('\n');
}

// --- Manipulation de l'arbre -------------------------------------------------
// Les blocs sont désignés par un **chemin** : la suite des indices et des noms
// de listes à suivre depuis la racine. `['2','corps','0']` = premier bloc du
// corps du troisième bloc. C'est ce qui permet de déplacer et de supprimer sans
// identifiants, donc sans état à maintenir.

/** Renvoie la liste qui contient le bloc désigné, et son indice dedans. */
export function localiser(racine, chemin) {
  let liste = racine;
  for (let i = 0; i < chemin.length - 1; i += 2) {
    const bloc = liste[Number(chemin[i])];
    if (!bloc) return null;
    liste = bloc[chemin[i + 1]] = bloc[chemin[i + 1]] || [];
  }
  return { liste, index: Number(chemin[chemin.length - 1]) };
}

export function ajouter(racine, chemin, bloc) {
  const cible = chemin.length ? localiser(racine, [...chemin, '0']) : { liste: racine };
  (cible?.liste || racine).push(bloc);
  return racine;
}

export function supprimer(racine, chemin) {
  const p = localiser(racine, chemin);
  if (p && p.liste[p.index]) p.liste.splice(p.index, 1);
  return racine;
}

/** Déplace un bloc d'un cran vers le haut ou vers le bas, dans sa propre liste. */
export function deplacer(racine, chemin, sens) {
  const p = localiser(racine, chemin);
  if (!p) return racine;
  const cible = p.index + sens;
  if (cible < 0 || cible >= p.liste.length) return racine;
  const [bloc] = p.liste.splice(p.index, 1);
  p.liste.splice(cible, 0, bloc);
  return racine;
}

/** Compte les blocs, descendants compris. Sert à l'affichage et aux tests. */
export function compterBlocs(blocs) {
  let n = 0;
  for (const b of blocs || []) {
    if (!b || !b.type) continue;
    n += 1;
    for (const cle of ENFANTS[b.type] || []) n += compterBlocs(b[cle]);
  }
  return n;
}

/** Quelques algorithmes tout faits, pour démarrer sans page blanche. */
export const EXEMPLES = {
  somme: {
    nom: 'Somme des entiers de 1 à n',
    blocs: [
      { type: 'commentaire', texte: 'Calcule 1 + 2 + … + n' },
      { type: 'affectation', variable: 'n', expression: '10' },
      { type: 'affectation', variable: 's', expression: '0' },
      { type: 'pour', variable: 'i', debut: '1', fin: 'n', corps: [
        { type: 'affectation', variable: 's', expression: 's + i' },
      ] },
      { type: 'afficher', expression: 's' },
    ],
  },
  syracuse: {
    nom: 'Suite de Syracuse',
    blocs: [
      { type: 'affectation', variable: 'u', expression: '27' },
      { type: 'affectation', variable: 'etapes', expression: '0' },
      { type: 'tantque', condition: 'u ≠ 1', corps: [
        { type: 'si', condition: 'u % 2 == 0', alors: [
          { type: 'affectation', variable: 'u', expression: 'u ÷ 2' },
        ], sinon: [
          { type: 'affectation', variable: 'u', expression: '3 × u + 1' },
        ] },
        { type: 'affectation', variable: 'etapes', expression: 'etapes + 1' },
      ] },
      { type: 'afficher', expression: 'etapes' },
    ],
  },
  dichotomie: {
    nom: 'Racine par dichotomie',
    blocs: [
      { type: 'commentaire', texte: 'Résout x² = 2 sur [1 ; 2] à 1e-6 près' },
      { type: 'affectation', variable: 'a', expression: '1' },
      { type: 'affectation', variable: 'b', expression: '2' },
      { type: 'tantque', condition: 'b - a > 1e-6', corps: [
        { type: 'affectation', variable: 'm', expression: '(a + b) ÷ 2' },
        { type: 'si', condition: 'm × m > 2', alors: [
          { type: 'affectation', variable: 'b', expression: 'm' },
        ], sinon: [
          { type: 'affectation', variable: 'a', expression: 'm' },
        ] },
      ] },
      { type: 'afficher', expression: 'a' },
    ],
  },
};
