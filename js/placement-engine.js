// Moteur du test de positionnement.
//
// Modèle : une échelle de difficulté unique de 1 à 7 étalonnée sur le cursus
// français — 1 ≈ entrée en seconde, 2 ≈ seconde, 3 ≈ première, 4 ≈ terminale
// spécialité, 4,5 ≈ maths expertes, 5 ≈ prépa 1re année / L1, 6 ≈ prépa 2e année
// / L2-L3, 7 ≈ agrégation, olympiade. Le test estime une aptitude θ sur cette
// même échelle, à plusieurs granularités simultanées (global, matière, domaine,
// notion) : c'est un Elo hiérarchique, une réponse mettant à jour la notion puis,
// avec un poids décroissant, tous ses ancêtres. Une notion qui n'a reçu qu'une
// seule question hérite donc d'une estimation utilisable.
//
// Deux points font toute la différence avec une simple suite de QCM :
//
//   * la correction du hasard. Un QCM à quatre choix se devine une fois sur
//     quatre ; sans en tenir compte, un élève qui coche au hasard est estimé au
//     niveau des questions qu'il a eu la chance de deviner. Le modèle logistique
//     à trois paramètres (3PL) intègre ce plancher c = 1/k, et l'information
//     apportée par une question décroît avec c — ce qui pousse mécaniquement le
//     test à préférer les questions à réponse libre.
//
//   * le crédit partiel. Une réponse à moitié juste (deux cases sur trois, une
//     primitive juste à la constante près) porte de l'information ; la traiter
//     comme un échec en jette la moitié.

export const LEVEL_DIFFICULTY = {
  '2nde': 2.0, '1ere': 3.0, 'tle-spe': 4.0, 'tle-expertes': 4.5,
  prepa1: 5.2, prepa2: 6.0, l1: 5.0, l2: 5.7, l3: 6.3,
  olympiade: 6.6, sup: 5.2, spe: 6.0,
};

export const START_THETA = {
  '2nde': 2.0, '1ere': 2.8, 'tle-spe': 3.6, 'tle-expertes': 4.1,
  prepa1: 4.8, prepa2: 5.5, l1: 4.8, l2: 5.3, l3: 5.9,
};

// Paliers affichés dans le bilan : « jusqu'où le niveau est-il tenu ? »
export const PALIERS = [
  { cle: '2nde', libelle: 'Seconde', difficulte: 2.0 },
  { cle: '1ere', libelle: 'Première', difficulte: 3.0 },
  { cle: 'tle-spe', libelle: 'Terminale spécialité', difficulte: 4.0 },
  { cle: 'tle-expertes', libelle: 'Maths expertes', difficulte: 4.5 },
  { cle: 'prepa1', libelle: 'Prépa 1re année / L1', difficulte: 5.2 },
  { cle: 'prepa2', libelle: 'Prépa 2e année / L2-L3', difficulte: 6.0 },
  { cle: 'expert', libelle: 'Au-delà (L3+, olympiade)', difficulte: 6.6 },
];

const SPREAD = 1.20;                 // pente de la courbe logistique
const LN10_S = Math.LN10 / SPREAD;
const THETA_MIN = 0.6;
const THETA_MAX = 7.6;

// Écart-type de l'a priori à chaque étage de l'arbre. Plus on descend, plus
// l'estimation d'une notion est tirée vers celle de son parent : c'est ce qui
// rend exploitable une notion qui n'a reçu qu'une seule question.
const PRIOR_SIGMA = [1.6, 0.95, 0.75, 0.62, 0.55, 0.5, 0.48];

// Plancher de réussite au hasard selon le format de la question.
export function hasard(q) {
  if (typeof q?.hasard === 'number') return q.hasard;
  switch (q?.type) {
    case 'qcm': return 1 / Math.max(2, (q.choix || q.choices || []).length || 4);
    case 'multiple': return 0.12;      // il faut trouver la bonne combinaison
    case 'ordre': return 0.10;
    case 'vraifaux': return 0.5;
    default: return 0.02;              // numérique, expression, texte, rédaction
  }
}

// Probabilité de réussite : logistique corrigée du hasard (3PL, a = 1).
export function probability(theta, difficulty, c = 0) {
  const p = 1 / (1 + 10 ** ((difficulty - theta) / SPREAD));
  return c + (1 - c) * p;
}

// Information de Fisher apportée par la question : maximale quand la difficulté
// est légèrement au-dessus de l'aptitude, et d'autant plus faible que le format
// se devine.
function information(theta, difficulty, c = 0) {
  const p = 1 / (1 + 10 ** ((difficulty - theta) / SPREAD));
  const P = c + (1 - c) * p;
  if (P <= 1e-6 || P >= 1 - 1e-6) return 0;
  const dP = (1 - c) * LN10_S * p * (1 - p);
  return (dP * dP) / (P * (1 - P));
}

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

export function createRun({
  bank, treeIndex, length = 100, startLevel = 'tle-spe', branches = null,
  maxPerNode = 2, arretAdaptatif = true, seuilSE = 0.22, minimum = 30,
}) {
  const asked = [];                  // historique complet des réponses
  const askedIds = new Set();
  const perNode = new Map();
  const perDomaine = new Map();      // avant-dernier niveau du chemin

  const start = START_THETA[startLevel] ?? 3.6;
  const cache = new Map();           // portée -> { theta, se }
  let version = 0;

  const pathOf = (nodeId) => {
    const n = treeIndex.get(nodeId);
    return n?.path ? [...n.path] : [nodeId];
  };
  const branchOf = (nodeId) => pathOf(nodeId)[0] || '__global__';
  const domaineOf = (nodeId) => {
    const p = pathOf(nodeId);
    return p[Math.min(2, p.length - 1)] || branchOf(nodeId);
  };

  const pool = bank.filter((q) => {
    if (!q.node || !treeIndex.has(q.node)) return false;
    if (branches && branches.length && !branches.includes(branchOf(q.node))) return false;
    return true;
  });

  const difficultes = pool.map((q) => q.difficulty ?? 4).sort((a, b) => a - b);
  const dMin = difficultes[0] ?? 1;
  const dMax = difficultes[difficultes.length - 1] ?? 7;

  // --- Estimation ------------------------------------------------------------
  //
  // θ n'est pas mis à jour pas à pas : il est ré-estimé à chaque fois par
  // maximum de vraisemblance sur *tout* l'historique, avec un a priori centré
  // sur l'étage supérieur de l'arbre. Une mise à jour incrémentale à la Elo
  // paraît plus simple, mais son pas doit décroître pour se stabiliser, ce qui
  // l'empêche de parcourir l'échelle : un élève de prépa parti d'un a priori
  // « terminale » n'atteignait jamais son vrai niveau, et l'estimation finale
  // dépendait du niveau déclaré au départ — exactement ce qu'un test de
  // positionnement doit éviter.

  // Log-vraisemblance d'un lot de réponses, plus le terme d'a priori.
  function logPosterior(t, lot, mu, sigma) {
    let s = -((t - mu) ** 2) / (2 * sigma * sigma);
    for (const r of lot) {
      const p = probability(t, r.d, r.c);
      s += r.s * Math.log(Math.max(p, 1e-9)) + (1 - r.s) * Math.log(Math.max(1 - p, 1e-9));
    }
    return s;
  }

  // Maximisation par balayage grossier puis affinage : sans dérivée, donc sans
  // risque de diverger, et assez rapide (quelques dizaines d'évaluations).
  function maximiser(lot, mu, sigma) {
    let best = mu;
    let bestVal = -Infinity;
    for (let t = THETA_MIN; t <= THETA_MAX + 1e-9; t += 0.2) {
      const v = logPosterior(t, lot, mu, sigma);
      if (v > bestVal) { bestVal = v; best = t; }
    }
    for (let t = Math.max(THETA_MIN, best - 0.2); t <= Math.min(THETA_MAX, best + 0.2) + 1e-9; t += 0.02) {
      const v = logPosterior(t, lot, mu, sigma);
      if (v > bestVal) { bestVal = v; best = t; }
    }
    // Erreur type : courbure de la log-vraisemblance au maximum.
    const h = 0.1;
    const courbure = (2 * bestVal - logPosterior(best - h, lot, mu, sigma)
      - logPosterior(best + h, lot, mu, sigma)) / (h * h);
    return { theta: best, se: courbure > 1e-6 ? Math.min(2.5, 1 / Math.sqrt(courbure)) : 2.5 };
  }

  // Estimation d'une portée : ses propres réponses, avec pour a priori
  // l'estimation de l'étage au-dessus (rétrécissement hiérarchique).
  function estimer(scope, profondeur, mu) {
    const cle = `${scope}@${version}`;
    if (cache.has(cle)) return cache.get(cle);
    const lot = scope === '__global__'
      ? asked
      : asked.filter((a) => (treeIndex.get(a.node)?.path || []).includes(scope));
    const sigma = PRIOR_SIGMA[Math.min(profondeur, PRIOR_SIGMA.length - 1)];
    const res = lot.length ? maximiser(lot, mu, sigma) : { theta: mu, se: sigma };
    cache.set(cle, res);
    return res;
  }

  // Descend l'arbre depuis la racine, chaque étage servant d'a priori au suivant.
  function estimationChaine(nodeId) {
    let courant = estimer('__global__', 0, start);
    if (!nodeId) return courant;
    const chemin = pathOf(nodeId);
    for (let i = 0; i < chemin.length; i += 1) {
      courant = estimer(chemin[i], i + 1, courant.theta);
    }
    return courant;
  }

  const thetaFor = (nodeId) => estimationChaine(nodeId).theta;
  const erreurType = (scope = null) => (scope ? estimationChaine(scope).se : estimer('__global__', 0, start).se);
  const thetaGlobal = () => estimer('__global__', 0, start).theta;

  // Répartition cible entre matières : proportionnelle au nombre de questions
  // disponibles mais adoucie, pour qu'une petite branche reste représentée.
  const branchQuota = (() => {
    const tally = new Map();
    for (const q of pool) tally.set(branchOf(q.node), (tally.get(branchOf(q.node)) || 0) + 1);
    let total = 0;
    const lisse = new Map();
    for (const [b, n] of tally) { const v = Math.sqrt(n); lisse.set(b, v); total += v; }
    const quota = new Map();
    for (const [b, v] of lisse) quota.set(b, v / total);
    return quota;
  })();

  const branchAsked = new Map();

  // Phase 1 : escalier de calibrage. Quel que soit le niveau déclaré, on balaie
  // l'échelle en une dizaine de questions pour localiser θ vite et sans préjugé.
  // Sans cela, un élève de terminale qui se déclare « prépa » perd trente
  // questions à échouer avant que l'estimation redescende.
  const ESCALIER = [-1.6, 1.1, -0.9, 0.8, -0.6, 0.6, -0.4, 0.4];
  const phaseCalibrage = Math.min(ESCALIER.length, Math.max(6, Math.round(length * 0.12)));

  function cible(indice, t) {
    if (indice < phaseCalibrage) return clamp(t + ESCALIER[indice % ESCALIER.length], dMin, dMax);
    // Ensuite on vise légèrement au-dessus : c'est là que l'information est
    // maximale et que l'élève apprend quelque chose sur ses limites.
    return clamp(t + 0.25, dMin, dMax);
  }

  function next() {
    if (asked.length >= length) return null;
    if (arretAdaptatif && asked.length >= Math.max(minimum, length * 0.4)
        && erreurType() < seuilSE && couvertureSuffisante()) return null;

    const dispo = pool.filter((q) => !askedIds.has(q.id) && (perNode.get(q.node) || 0) < maxPerNode);
    if (!dispo.length) return null;

    const totalAsked = asked.length || 1;
    const enCalibrage = asked.length < phaseCalibrage;
    const global = thetaGlobal();
    const viser = cible(asked.length, global);

    let best = [];
    let bestScore = -Infinity;

    for (const q of dispo) {
      const d = q.difficulty ?? 4;
      const c = hasard(q);
      const t = enCalibrage ? global : thetaFor(q.node);

      // Pendant le calibrage on suit l'escalier ; ensuite on maximise
      // l'information réellement apportée par la question.
      const valeur = enCalibrage
        ? -Math.abs(d - viser) * 1.6
        : information(t, d, c) * 6;

      // Balayage : une notion neuve, et surtout un domaine neuf, valent cher.
      const vuesNoeud = perNode.get(q.node) || 0;
      const vuesDomaine = perDomaine.get(domaineOf(q.node)) || 0;
      const couverture = (vuesNoeud === 0 ? 0.9 : -0.7 * vuesNoeud)
        + (vuesDomaine === 0 ? 1.2 : -0.35 * Math.min(vuesDomaine, 4));

      // Respect de la répartition entre matières.
      const b = branchOf(q.node);
      const part = (branchAsked.get(b) || 0) / totalAsked;
      const equilibre = ((branchQuota.get(b) || 0) - part) * 4;

      // À information égale, une question à réponse libre départage mieux.
      const format = q.type && q.type !== 'qcm' ? 0.45 : 0;

      const score = valeur + couverture + equilibre + format + Math.random() * 0.3;
      if (score > bestScore + 1e-9) { bestScore = score; best = [q]; }
      else if (score > bestScore - 0.1) best.push(q);
    }
    return best[Math.floor(Math.random() * best.length)];
  }

  // On ne s'arrête pas tôt tant que chaque matière retenue n'a pas été sondée.
  function couvertureSuffisante() {
    for (const b of branchQuota.keys()) {
      if ((branchAsked.get(b) || 0) < 4) return false;
    }
    return perDomaine.size >= 8;
  }

  // `resultat` : { score ∈ [0,1], correct, skipped }.
  function answer(question, resultat = {}) {
    const d = question.difficulty ?? 4;
    const c = hasard(question);
    const skipped = !!resultat.skipped;
    const brut = typeof resultat.score === 'number'
      ? clamp(resultat.score, 0, 1)
      : (resultat.correct ? 1 : 0);
    // « Je ne sais pas » n'est pas un échec au hasard : c'est un aveu, et donc
    // une information plus nette qu'une mauvaise réponse. On l'ancre sous le
    // plancher de devinette.
    const observe = skipped ? 0 : brut;

    perNode.set(question.node, (perNode.get(question.node) || 0) + 1);
    const dom = domaineOf(question.node);
    perDomaine.set(dom, (perDomaine.get(dom) || 0) + 1);
    const b = branchOf(question.node);
    branchAsked.set(b, (branchAsked.get(b) || 0) + 1);
    askedIds.add(question.id);
    asked.push({
      id: question.id, node: question.node, difficulty: d, type: question.type || 'qcm',
      score: observe, correct: !!resultat.correct, skipped, ms: resultat.ms || 0,
      // Champs consommés par la vraisemblance. « Je ne sais pas » écarte le
      // plancher de devinette : l'élève n'a pas tenté sa chance.
      d, c: skipped ? 0 : c, s: observe,
    });
    version += 1;
    cache.clear();
    return { theta: thetaFor(question.node), global: thetaGlobal() };
  }

  // Une réponse écrite refusée que l'élève fait compter juste : la comparaison
  // automatique bute parfois sur une écriture qu'elle ne sait pas ramener. On
  // réécrit l'observation déjà enregistrée, sans compter la question deux fois.
  function requalifier(questionId, resultat = {}) {
    const a = asked.find((x) => x.id === questionId);
    if (!a || a.skipped) return false;
    const s = typeof resultat.score === 'number' ? clamp(resultat.score, 0, 1) : (resultat.correct ? 1 : 0);
    a.score = s;
    a.s = s;
    a.correct = !!resultat.correct;
    a.forcee = !!resultat.forcee;
    version += 1;
    cache.clear();
    return true;
  }

  // Conversion aptitude → maîtrise : probabilité de réussir une question au
  // niveau visé par la notion, sans crédit de hasard.
  function masteryFor(nodeId) {
    const n = treeIndex.get(nodeId);
    const levels = n?.levels || [];
    const target = levels.length
      ? Math.max(...levels.map((l) => LEVEL_DIFFICULTY[l] ?? 4.0))
      : (LEVEL_DIFFICULTY[startLevel] ?? 4.0);
    return Math.round(100 * probability(thetaFor(nodeId), target));
  }

  function report() {
    const noeuds = [];
    for (const [nodeId, n] of perNode) {
      const reponses = asked.filter((a) => a.node === nodeId);
      const est = estimationChaine(nodeId);
      noeuds.push({
        node: nodeId,
        asked: n,
        correct: reponses.filter((a) => a.correct).length,
        score: reponses.reduce((s, a) => s + a.score, 0),
        theta: est.theta,
        se: est.se,
        mastery: masteryFor(nodeId),
        // La confiance tient compte du nombre de questions *et* de la précision
        // réellement atteinte : deux questions devinées valent moins qu'une
        // question à réponse libre.
        confidence: clamp(Math.min(1, n / 2.5) * Math.min(1, 0.75 / Math.max(est.se, 0.2)), 0.1, 1),
      });
    }

    const matieres = [];
    for (const [b, n] of branchAsked) {
      const reponses = asked.filter((a) => (treeIndex.get(a.node)?.path?.[0]) === b);
      const est = estimationChaine(b);
      matieres.push({
        branch: b,
        asked: n,
        correct: reponses.filter((a) => a.correct).length,
        theta: est.theta,
        se: est.se,
      });
    }

    // Profil par palier : ce que l'élève a réellement réussi à chaque niveau du
    // cursus, et non seulement l'estimation globale.
    const g = thetaGlobal();
    const paliers = PALIERS.map((p, i) => {
      const bas = i === 0 ? -Infinity : (PALIERS[i - 1].difficulte + p.difficulte) / 2;
      const haut = i === PALIERS.length - 1 ? Infinity : (p.difficulte + PALIERS[i + 1].difficulte) / 2;
      const lot = asked.filter((a) => a.difficulty >= bas && a.difficulty < haut);
      const obtenu = lot.reduce((s, a) => s + a.score, 0);
      return {
        ...p,
        asked: lot.length,
        reussite: lot.length ? obtenu / lot.length : null,
        attendu: probability(g, p.difficulte),
        // Être « au niveau » d'un palier, c'est réussir la moitié de ses
        // exercices : exiger 60 % reviendrait à ne créditer un palier qu'une
        // fois le suivant entamé.
        acquis: lot.length >= 3 ? obtenu / lot.length >= 0.5 : probability(g, p.difficulte) >= 0.5,
      };
    });
    const atteint = [...paliers].reverse().find((p) => p.acquis) || paliers[0];

    return {
      total: asked.length,
      correct: asked.filter((a) => a.correct).length,
      score: asked.reduce((s, a) => s + a.score, 0),
      globalTheta: g,
      se: erreurType(),
      libres: asked.filter((a) => a.type !== 'qcm').length,
      branches: matieres,
      domaines: perDomaine.size,
      paliers,
      palierAtteint: atteint.cle,
      nodes: noeuds.sort((a, b) => a.mastery - b.mastery),
      answers: asked,
    };
  }

  return {
    next, answer, requalifier, report, masteryFor, thetaFor, erreurType,
    get asked() { return asked; },
    get length() { return length; },
    get theta() { return thetaGlobal(); },
    poolSize: pool.length,
  };
}

// Niveau lisible correspondant à une aptitude.
export function describeTheta(t) {
  if (t < 1.8) return 'bases de collège à consolider';
  if (t < 2.6) return 'niveau seconde';
  if (t < 3.4) return 'niveau première';
  if (t < 4.2) return 'niveau terminale spécialité';
  if (t < 4.9) return 'terminale + maths expertes';
  if (t < 5.6) return 'prépa 1re année / L1';
  if (t < 6.3) return 'prépa 2e année / L2-L3';
  return 'niveau L3+ / olympiade';
}
