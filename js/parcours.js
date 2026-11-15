// Parcours d'apprentissage : proposer un ordre pour les notions non acquises.
//
// Le problème n'est pas de lister ce qui reste à faire — l'arbre le dit déjà —
// mais de le **mettre dans un ordre où chaque étape est abordable**. Trois
// contraintes s'additionnent :
//
//   * les **prérequis** déclarés dans l'arbre (`prereqs`), qui forment un graphe
//     orienté ; ils sont **hérités** : travailler une notion suppose d'avoir vu
//     les prérequis de son chapitre et de sa branche ;
//   * le **niveau** : on ne propose pas une notion de prépa 2 avant d'avoir
//     couvert la terminale, même si aucun prérequis explicite ne l'interdit ;
//   * l'**ordre pédagogique** interne à un chapitre, porté par le champ `order`.
//
// Tout est écrit sans DOM ni accès au store : le moteur prend des données
// simples et rend un tableau d'identifiants, ce qui le rend vérifiable par
// `tools/test-parcours.mjs` sans ouvrir de fenêtre.

// Difficulté indicative de chaque niveau. Reprise de `placement-engine.js` pour
// que le parcours et le test de positionnement parlent de la même échelle.
export const DIFFICULTE_NIVEAU = {
  '2nde': 2.0, '1ere': 3.0, 'tle-spe': 4.0, 'tle-expertes': 4.5,
  prepa1: 5.2, prepa2: 6.0, l1: 5.0, l2: 5.7, l3: 6.3,
  olympiade: 6.6, sup: 5.2, spe: 6.0,
};

/** Difficulté d'un nœud : celle du plus accessible de ses niveaux. */
export function difficulteDe(noeud) {
  const niveaux = noeud?.levels;
  if (!niveaux || !niveaux.length) return 4.0;
  const valeurs = niveaux.map((n) => DIFFICULTE_NIVEAU[n]).filter(Number.isFinite);
  return valeurs.length ? Math.min(...valeurs) : 4.0;
}

/**
 * Prérequis **effectifs** d'un nœud : les siens, plus ceux de tous ses
 * ancêtres. Sans cet héritage, une notion profonde paraîtrait libre de toute
 * contrainte alors que son chapitre en porte une.
 */
export function prereqsEffectifs(id, parIdentifiant) {
  const vus = new Set();
  let courant = parIdentifiant.get(id);
  while (courant) {
    for (const p of courant.prereqs || []) vus.add(p);
    courant = courant.parent ? parIdentifiant.get(courant.parent) : null;
  }
  vus.delete(id);
  return [...vus];
}

/**
 * Une notion est **à travailler** si son score est absent ou sous le seuil.
 * `null` (jamais évaluée) compte comme non acquise : c'est le cas de départ.
 */
export function aTravailler(id, mastery, seuil) {
  const score = mastery?.[id]?.score;
  return !Number.isFinite(score) || score < seuil;
}

/**
 * Construit l'ordre d'apprentissage.
 *
 * @param {Array}  noeuds   nœuds de l'arbre, avec `id`, `parent`, `title`,
 *                          `levels`, `order`, `prereqs`, et `feuille`.
 * @param {Object} options
 *   - `mastery`      : { [id]: { score } }
 *   - `seuil`        : score à partir duquel une notion est considérée acquise (défaut 70)
 *   - `plafond`      : difficulté maximale retenue (défaut : aucune)
 *   - `racine`       : ne garder qu'une branche (préfixe d'identifiant)
 *   - `limite`       : nombre maximal d'étapes
 * @returns {{ etapes: string[], ignores: number, cycles: string[] }}
 */
export function construireParcours(noeuds, {
  mastery = {}, seuil = 70, plafond = null, racine = null, limite = 60,
} = {}) {
  const parIdentifiant = new Map(noeuds.map((n) => [n.id, n]));

  // 1. Sélection : les feuilles pédagogiques non acquises, dans la portée
  //    demandée. On travaille sur les feuilles — proposer « Analyse » comme
  //    étape n'aiderait personne.
  const retenus = noeuds.filter((n) => {
    if (!n.feuille) return false;
    if (racine && n.id !== racine && !n.id.startsWith(`${racine}.`)) return false;
    if (plafond !== null && difficulteDe(n) > plafond) return false;
    return aTravailler(n.id, mastery, seuil);
  });
  const dansLeLot = new Set(retenus.map((n) => n.id));

  // 2. Arêtes de précédence, restreintes au lot retenu. Un prérequis déjà acquis
  //    — ou hors sélection — ne contraint plus rien : on l'oublie, sinon des
  //    notions parfaitement abordables resteraient bloquées derrière lui.
  const precedents = new Map(retenus.map((n) => [n.id, new Set()]));
  const suivants = new Map(retenus.map((n) => [n.id, []]));
  for (const n of retenus) {
    for (const p of prereqsEffectifs(n.id, parIdentifiant)) {
      // Un prérequis désigne souvent un chapitre : il contraint alors toutes
      // les feuilles retenues de ce chapitre.
      const cibles = dansLeLot.has(p)
        ? [p]
        : retenus.filter((m) => m.id.startsWith(`${p}.`)).map((m) => m.id);
      for (const cible of cibles) {
        if (cible === n.id) continue;
        precedents.get(n.id).add(cible);
        suivants.get(cible).push(n.id);
      }
    }
  }

  // 3. Tri topologique. À chaque tour on prend, parmi les étapes **libres**, la
  //    plus accessible : d'abord la difficulté, puis la place dans l'arbre.
  const rang = new Map(noeuds.map((n, i) => [n.id, i]));
  const cle = (id) => {
    const n = parIdentifiant.get(id);
    return [difficulteDe(n), rang.get(id) ?? 0];
  };
  const plusAccessible = (a, b) => {
    const [da, ra] = cle(a);
    const [db, rb] = cle(b);
    return da !== db ? da - db : ra - rb;
  };

  const restants = new Set(dansLeLot);
  const etapes = [];
  while (restants.size && etapes.length < limite) {
    const libres = [...restants].filter((id) => {
      for (const p of precedents.get(id)) if (restants.has(p)) return false;
      return true;
    });
    // Aucune étape libre : le graphe de prérequis contient un cycle. On ne
    // s'arrête pas — on débloque la plus accessible et on continue, sinon une
    // donnée mal saisie viderait tout le parcours.
    const choix = (libres.length ? libres : [...restants]).sort(plusAccessible)[0];
    etapes.push(choix);
    restants.delete(choix);
  }

  return {
    etapes,
    ignores: dansLeLot.size - etapes.length,
    total: dansLeLot.size,
  };
}

/**
 * Position de reprise : on saute les étapes devenues acquises depuis la
 * construction. Sans cela, le parcours redemanderait une notion travaillée
 * entre-temps par un exercice ou une révision.
 */
export function positionDeReprise(parcours, mastery, seuil = 70) {
  const etapes = parcours?.etapes || [];
  let i = Math.max(0, Math.min(parcours?.position ?? 0, etapes.length));
  while (i < etapes.length && !aTravailler(etapes[i], mastery, seuil)) i += 1;
  return i;
}

/** Avancement : nombre d'étapes franchies et pourcentage. */
export function avancement(parcours) {
  const total = parcours?.etapes?.length || 0;
  const faites = Math.min(parcours?.position ?? 0, total);
  return { faites, total, pourcent: total ? Math.round((faites / total) * 100) : 0 };
}
