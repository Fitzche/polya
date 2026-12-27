// État global : données utilisateur (persistées côté Node) et contenu pédagogique.
import { todayISO, uid } from './ui.js';

const api = window.polya;

export const S = {
  data: null,
  content: null,
  ready: false,
};

const listeners = new Set();
export const subscribe = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
export const emit = (reason = 'change') => { for (const fn of listeners) fn(reason); };

// --- Chargement / sauvegarde -------------------------------------------------

const pending = new Map();

export function save(key) {
  clearTimeout(pending.get(key));
  pending.set(key, setTimeout(() => {
    api.store.write(key, S.data[key]);
    pending.delete(key);
  }, 220));
}

/** Écrit tout de suite ce qui attendait encore — avant une synchronisation, par exemple. */
export function viderLesEcritures() {
  return Promise.all([...pending.keys()].map((key) => saveNow(key)));
}

// Une autre fenêtre de l'application — le carnet détaché — a écrit une
// collection : on la relit, sauf si l'on a soi-même une écriture en attente
// dessus, auquel cas c'est la nôtre qui partira et fera foi.
api.on?.('polya:donnees', async (cle) => {
  if (!S.ready || pending.has(cle)) return;
  S.data[cle] = await api.store.read(cle);
  emit('donnees:' + cle);
});

export function saveNow(key) {
  clearTimeout(pending.get(key));
  pending.delete(key);
  return api.store.write(key, S.data[key]);
}

export async function boot() {
  const [data, content] = await Promise.all([api.store.getAll(), api.content.load()]);
  S.data = data;
  S.brut = content;
  trancherBibliotheque(content);
  accueillirNouveauxArbres(content);
  S.content = buildContentIndex(content, arbresActifs());
  if (!S.data.profile.createdAt) {
    S.data.profile.createdAt = new Date().toISOString();
    save('profile');
  }
  applyTheme();
  S.ready = true;
  return S;
}

export async function reloadContent() {
  S.brut = await api.content.reload();
  accueillirNouveauxArbres(S.brut);
  S.content = buildContentIndex(S.brut, arbresActifs());
  emit('content');
}

// Un arbre qu'on vient de créer ou d'importer doit se voir : il est activé
// d'office. Ceux qu'on a mis de côté restent de côté — d'où la liste des
// arbres déjà rencontrés, qui distingue « nouveau » de « écarté ».
function accueillirNouveauxArbres(content) {
  const b = S.data.bibliotheque;
  if (!Array.isArray(b.connus)) b.connus = [...(b.actifs || [])];
  let change = false;
  for (const a of content.arbres || []) {
    if (b.connus.includes(a.id)) continue;
    b.connus.push(a.id);
    if (!b.actifs.includes(a.id)) b.actifs.push(a.id);
    change = true;
  }
  if (change) save('bibliotheque');
}

// --- Bibliothèque d'arbres ---------------------------------------------------

/** Identifiants des arbres actifs (livrés ou importés). */
export const arbresActifs = () => S.data?.bibliotheque?.actifs || [];

// Premier démarrage après l'arrivée de la bibliothèque : un profil qui a déjà
// une progression garde ses arbres, sans quoi son tableau de bord se viderait
// sous ses yeux ; un profil neuf part sans rien et choisit.
function trancherBibliotheque(content) {
  if (!S.data.bibliotheque) S.data.bibliotheque = { actifs: null };
  if (Array.isArray(S.data.bibliotheque.actifs)) return;
  // Sur le web, pas de bibliothèque où choisir ses arbres : un profil neuf y
  // reçoit tout le contenu livré, sans quoi il n'aurait ni exercices ni test.
  const travaille = Object.keys(S.data.mastery || {}).length > 0 || Object.keys(S.data.reviews || {}).length > 0
    || api.plateforme === 'web';
  const tous = (content.arbres || []).map((a) => a.id);
  S.data.bibliotheque.actifs = travaille ? tous : [];
  S.data.bibliotheque.connus = tous;
  save('bibliotheque');
}

/** Active ou met de côté un arbre, puis réindexe le contenu visible. */
export function activerArbre(id, actif) {
  const suite = new Set(arbresActifs());
  if (actif) suite.add(id); else suite.delete(id);
  S.data.bibliotheque.actifs = [...suite];
  save('bibliotheque');
  S.content = buildContentIndex(S.brut, S.data.bibliotheque.actifs);
  invalidateMastery();
  emit('content');
}

/** Refait l'index du contenu visible — après réception d'une bibliothèque synchronisée. */
export function reindexer() {
  S.content = buildContentIndex(S.brut, arbresActifs());
  invalidateMastery();
  emit('content');
}

export function applyTheme() {
  document.documentElement.dataset.theme = S.data?.profile?.theme === 'clair' ? 'clair' : 'sombre';
}

// --- Index du contenu --------------------------------------------------------

function buildContentIndex(raw, actifs = null) {
  const index = new Map(Object.entries(raw.tree.index || {}));
  // Seuls les arbres actifs sont visibles : racines, exercices et questions
  // des autres restent chargés (l'index complet sert à la bibliothèque et aux
  // données de progression qui les référencent) mais n'apparaissent nulle part.
  const appartenance = new Map(Object.entries(raw.appartenance || {}));
  const visible = (nodeId) => {
    if (actifs === null) return true;
    const proprietaire = appartenance.get(nodeId);
    return !proprietaire || actifs.includes(proprietaire);
  };
  const roots = (raw.tree.roots || []).filter((r) => visible(r.id));
  const exercises = raw.exercises.filter((ex) => visible(ex.node));
  const placement = raw.placement.filter((q) => visible(q.node));
  const exercisesByNode = new Map();
  for (const ex of exercises) {
    if (!exercisesByNode.has(ex.node)) exercisesByNode.set(ex.node, []);
    exercisesByNode.get(ex.node).push(ex);
  }
  for (const list of exercisesByNode.values()) {
    list.sort((a, b) => (a.difficulty || 3) - (b.difficulty || 3) || String(a.id).localeCompare(String(b.id)));
  }
  const exerciseById = new Map(exercises.map((e) => [e.id, e]));
  const questionsByNode = new Map();
  for (const q of placement) {
    if (!questionsByNode.has(q.node)) questionsByNode.set(q.node, []);
    questionsByNode.get(q.node).push(q);
  }
  return {
    roots,
    toutesRacines: raw.tree.roots || [],
    index,
    orphans: raw.tree.orphans || [],
    sheets: raw.sheets || {},
    exercises,
    exercisesByNode,
    exerciseById,
    placement,
    questionsByNode,
    mathraining: raw.mathraining || { sections: [] },
    tescia: raw.tescia || [],
    tesciaEntrainement: raw.tesciaEntrainement || [],
    tesciaRapide: raw.tesciaRapide || [],
    problemes: raw.problemes || [],
    arbres: raw.arbres || [],
    appartenance,
    errors: raw.errors || [],
  };
}

/** L'arbre de savoir dont vient une notion, ou `null` si elle n'en a aucun. */
export const arbreDe = (id) => S.content?.appartenance.get(id) || null;
export const arbreNomme = (id) => S.content?.arbres.find((a) => a.id === id) || null;
export const lesArbres = () => S.content?.arbres || [];
/** Les problèmes ouverts, par domaine. */
export const lesProblemes = () => S.content?.problemes || [];
export const lesSujets = () => S.content?.tescia || [];
export const sujetTescia = (id) => (S.content?.tescia || []).find((x) => x.id === id) || null;
// Les séries de questions puisent ici, et non dans les vraies épreuves : ce sont
// des questions écrites pour PolyaMath, pour que l'entraînement au format ne
// consomme pas les sujets réservés aux compositions chronométrées.
export const lesEntrainements = () => S.content?.tesciaEntrainement || [];
/** Les questions rapides, un élément par thème. */
export const lesRapides = () => S.content?.tesciaRapide || [];
/** Un exercice d'entraînement par son nom (`urne-polya` pour `ex.urne-polya`). */
export const exerciceEntrainement = (nom) => lesEntrainements().find((x) => x.id === `ex.${nom}`) || null;

export const node = (id) => S.content.index.get(id) || null;
export const sheet = (id) => S.content.sheets[id] || null;
export const exercisesOf = (id) => S.content.exercisesByNode.get(id) || [];

// La fiche qui traite réellement une notion. Les cours sont portés par les
// **chapitres** (`math.analyse.derivation`), jamais par les feuilles
// (`…derivation.formulaire`) : interroger `sheet()` sur une feuille répond
// toujours « pas de fiche », alors que le cours existe un cran au-dessus.
// Renvoie `{ id, noeud, fiche }` du porteur, ou `null` si personne n'en a.
export function ficheDe(id) {
  const n = node(id);
  if (!n) return null;
  // `path` se termine par le nœud lui-même : on remonte donc de la feuille
  // vers la racine, et la fiche la plus proche gagne.
  for (const pid of [...(n.path || [id])].reverse()) {
    const f = sheet(pid);
    if (f) return { id: pid, noeud: node(pid), fiche: f };
  }
  return null;
}

export function walk(fn, roots = S.content.roots) {
  const stack = [...roots];
  while (stack.length) {
    const current = stack.pop();
    fn(current);
    if (current.children) stack.push(...current.children);
  }
}

export function allNodes() {
  const out = [];
  walk((n) => out.push(n));
  return out;
}

export function descendants(id) {
  const start = node(id);
  if (!start) return [];
  const out = [];
  walk((n) => out.push(n), start.children || []);
  return out;
}

export function ancestors(id) {
  const start = node(id);
  if (!start) return [];
  return (start.path || []).slice(0, -1).map((pid) => node(pid)).filter(Boolean);
}

// Un nœud « feuille pédagogique » porte du contenu : fiche ou exercices.
export const isLeafContent = (n) => !n.children?.length || !!sheet(n.id) || exercisesOf(n.id).length > 0;

// --- Correspondance avec Mathraining -----------------------------------------

// Seuls 64 nœuds portent une liste de chapitres Mathraining, et ce sont des
// nœuds de haut niveau. Une feuille est donc « couverte par Mathraining » si
// elle-même ou l'un de ses ancêtres l'est : on remonte le chemin et on retient
// la correspondance la plus précise.
export function mathrainingDe(id) {
  const n = node(id);
  if (!n) return null;
  for (const pid of [...(n.path || [id])].reverse()) {
    const p = node(pid);
    if (p?.mathraining?.length) return { noeud: p, chapitres: p.mathraining };
  }
  return null;
}

export const estMathraining = (id) => !!mathrainingDe(id);

// Nom lisible d'un chapitre Mathraining à partir de son identifiant numérique.
export function chapitreMathraining(numero) {
  for (const s of S.content.mathraining?.sections || []) {
    const c = (s.chapitres || []).find((x) => x.id === numero);
    if (c) return { ...c, section: s.nom };
  }
  return null;
}

// --- Maîtrise ----------------------------------------------------------------

// Score explicite d'un nœud (0-100) ou null s'il n'a jamais été évalué.
export function masteryOf(id) {
  const entry = S.data.mastery[id];
  return entry && Number.isFinite(entry.score) ? entry.score : null;
}

// Score agrégé : le score propre s'il existe, sinon la moyenne des descendants.
const aggregateCache = new Map();
export function masteryAggregate(id) {
  if (aggregateCache.has(id)) return aggregateCache.get(id);
  const own = masteryOf(id);
  const n = node(id);
  let result = own;
  if (n && n.children && n.children.length) {
    const scores = n.children.map((c) => masteryAggregate(c.id)).filter((s) => s !== null);
    if (scores.length) {
      const mean = scores.reduce((a, b) => a + b, 0) / scores.length;
      result = own === null ? mean : own * 0.4 + mean * 0.6;
    }
  }
  aggregateCache.set(id, result);
  return result;
}

export function setMastery(id, score, { source = 'manuel', confidence = 1, silent = false } = {}) {
  const avant = masteryOf(id) ?? 0;
  S.data.mastery[id] = {
    score: Math.max(0, Math.min(100, Math.round(score))),
    confidence,
    source,
    updatedAt: new Date().toISOString(),
  };
  aggregateCache.clear();
  save('mastery');

  // Une progression réelle de maîtrise est une activité à part entière : c'est
  // elle qui traduit l'avancement d'un thème dans le calendrier.
  const gain = S.data.mastery[id].score - avant;
  if (!silent && gain >= 5) {
    logActivity('maitrise', {
      ref: id,
      gain,
      label: `Progression : ${node(id)?.title || id} (+${Math.round(gain)} pts)`,
    });
  }
}

export function bumpMastery(id, delta, source = 'exercice') {
  const current = masteryOf(id);
  const base = current === null ? 40 : current;
  setMastery(id, base + delta, { source, confidence: S.data.mastery[id]?.confidence ?? 0.6 });
}

export const invalidateMastery = () => aggregateCache.clear();

// --- Activité ----------------------------------------------------------------

// Une séance de travail n'est pas linéaire : deux heures de blocage sur un
// problème valent moins qu'un exercice difficile résolu. Le poids d'une journée
// est donc porté d'abord par ce qui est **accompli** — exercices validés,
// objectifs atteints, progression de maîtrise — le temps ne comptant que comme
// appoint.
const WEIGHTS = {
  exercice: 3,          // + la difficulté de l'exercice
  objectif: 4,          // un objectif atteint est un jalon
  positionnement: 5,
  fiche: 1,
  revision: 0.6,
  maitrise: 0,          // pondérée par le gain de maîtrise
  seance: 0,            // pondérée par la durée, volontairement peu
  mathraining: 0,       // pondérée par les points gagnés
};

export function logActivity(type, {
  minutes = 0, points = 0, gain = 0, difficulty = 0, ref = null, label = '', extra = {},
} = {}) {
  const weight = (WEIGHTS[type] ?? 1)
    + difficulty / 2       // un exercice de difficulté 5 pèse deux fois un de difficulté 1
    + gain / 5             // +25 points de maîtrise sur une notion = +5
    + points / 4           // points Mathraining
    + minutes / 30;        // le temps, en appoint seulement
  const entry = {
    id: uid('act'),
    type,
    date: todayISO(),
    ts: new Date().toISOString(),
    minutes,
    points,
    gain,
    difficulty,
    weight: Math.round(weight * 100) / 100,
    ref,
    label,
    ...extra,
  };
  S.data.activity.push(entry);
  // Le journal reste borné : au-delà de 3 ans on ne garde que les agrégats
  // quotidiens, ce qui suffit au calendrier.
  save('activity');
  return entry;
}

export function activityByDay() {
  const map = new Map();
  for (const a of S.data.activity) {
    const day = map.get(a.date) || { date: a.date, weight: 0, minutes: 0, points: 0, gain: 0, count: 0, types: {} };
    day.weight += a.weight || 0;
    day.minutes += a.minutes || 0;
    day.points += a.points || 0;
    day.gain += a.gain || 0;
    day.count += 1;
    day.types[a.type] = (day.types[a.type] || 0) + 1;
    map.set(a.date, day);
  }
  return map;
}

// Seuils dynamiques façon GitHub : quartiles des jours actifs.
export function heatLevels(days) {
  const values = [...days.values()].map((d) => d.weight).filter((v) => v > 0).sort((a, b) => a - b);
  if (!values.length) return [1, 2, 3, 4];
  const q = (p) => values[Math.min(values.length - 1, Math.floor(values.length * p))];
  const raw = [q(0.001), q(0.45), q(0.72), q(0.9)];
  // On garantit des seuils strictement croissants même avec peu de données.
  const out = [];
  for (let i = 0; i < 4; i += 1) out.push(Math.max(raw[i] || 0, (out[i - 1] || 0) + 0.01));
  return out;
}

export function levelFor(weight, thresholds) {
  if (!weight) return 0;
  if (weight >= thresholds[3]) return 4;
  if (weight >= thresholds[2]) return 3;
  if (weight >= thresholds[1]) return 2;
  return 1;
}

export function streaks(days) {
  const today = todayISO();
  let current = 0;
  const cursor = new Date(`${today}T12:00:00`);
  // La série courante tolère que la journée d'aujourd'hui soit encore vide.
  if (!days.has(today)) cursor.setDate(cursor.getDate() - 1);
  for (;;) {
    const key = todayISO(cursor);
    if (!days.has(key)) break;
    current += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  const sorted = [...days.keys()].sort();
  let best = 0;
  let run = 0;
  let previous = null;
  for (const key of sorted) {
    if (previous) {
      const gap = (new Date(`${key}T12:00:00`) - new Date(`${previous}T12:00:00`)) / 86400000;
      run = gap === 1 ? run + 1 : 1;
    } else run = 1;
    best = Math.max(best, run);
    previous = key;
  }
  return { current, best, activeDays: days.size };
}

// --- Exercices ---------------------------------------------------------------

export function exerciseState(id) {
  return S.data.exercises[id] || { status: 'nouveau', attempts: 0, lastAt: null, notes: '', rating: null };
}

export function setExerciseState(id, patch) {
  const current = exerciseState(id);
  S.data.exercises[id] = { ...current, ...patch, lastAt: new Date().toISOString() };
  save('exercises');
  return S.data.exercises[id];
}

// --- Révisions espacées (SM-2 simplifié) -------------------------------------

export function reviewCard(id) {
  return S.data.reviews[id] || null;
}

export function ensureCard(id, meta = {}) {
  if (!S.data.reviews[id]) {
    S.data.reviews[id] = {
      id,
      ease: 2.5,
      interval: 0,
      repetitions: 0,
      due: todayISO(),
      createdAt: new Date().toISOString(),
      lapses: 0,
      ...meta,
    };
    save('reviews');
  }
  return S.data.reviews[id];
}

// quality : 0 = oublié, 1 = difficile, 2 = correct, 3 = facile.
export function gradeCard(id, quality) {
  const card = ensureCard(id);
  const q = Math.max(0, Math.min(3, quality));
  if (q === 0) {
    card.repetitions = 0;
    card.interval = 1;
    card.lapses += 1;
    card.ease = Math.max(1.3, card.ease - 0.25);
  } else {
    card.repetitions += 1;
    card.ease = Math.max(1.3, Math.min(2.9, card.ease + (q === 1 ? -0.15 : q === 2 ? 0.03 : 0.13)));
    if (card.repetitions === 1) card.interval = q === 1 ? 1 : 2;
    else if (card.repetitions === 2) card.interval = q === 1 ? 3 : 6;
    else card.interval = Math.round(card.interval * card.ease * (q === 1 ? 0.7 : 1));
    card.interval = Math.max(1, Math.min(365, card.interval));
  }
  const due = new Date();
  due.setDate(due.getDate() + card.interval);
  card.due = todayISO(due);
  card.lastAt = new Date().toISOString();
  card.lastQuality = q;
  save('reviews');
  return card;
}

export function dueCards(on = todayISO()) {
  return Object.values(S.data.reviews).filter((c) => String(c.due) <= on);
}

// --- Objectifs ---------------------------------------------------------------

export function addGoal(goal) {
  const entry = {
    id: uid('obj'),
    title: '',
    kind: 'ponctuel',          // ponctuel | recurrent | jalon
    scope: 'perso',            // perso | mathraining | arbre
    target: 1,
    progress: 0,
    unit: 'unité',
    period: 'semaine',         // pour les objectifs récurrents
    due: null,
    nodeId: null,
    createdAt: new Date().toISOString(),
    done: false,
    history: [],
    ...goal,
  };
  S.data.goals.push(entry);
  save('goals');
  return entry;
}

export function updateGoal(id, patch) {
  const goal = S.data.goals.find((g) => g.id === id);
  if (!goal) return null;
  Object.assign(goal, patch);
  save('goals');
  return goal;
}

export function removeGoal(id) {
  S.data.goals = S.data.goals.filter((g) => g.id !== id);
  save('goals');
}

// Fenêtre courante d'un objectif récurrent (clé de période + bornes).
export function periodKey(period, date = new Date()) {
  const d = new Date(date);
  if (period === 'jour') return todayISO(d);
  if (period === 'mois') return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  // Semaine ISO
  const tmp = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const day = tmp.getUTCDay() || 7;
  tmp.setUTCDate(tmp.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(tmp.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((tmp - yearStart) / 86400000 + 1) / 7);
  return `${tmp.getUTCFullYear()}-S${String(week).padStart(2, '0')}`;
}

export function goalProgress(goal) {
  if (goal.kind !== 'recurrent') return { value: goal.progress || 0, target: goal.target || 1 };
  const key = periodKey(goal.period);
  const entry = (goal.history || []).find((h) => h.key === key);
  return { value: entry ? entry.value : 0, target: goal.target || 1, key };
}

export function incrementGoal(goal, amount = 1) {
  if (goal.kind === 'recurrent') {
    const key = periodKey(goal.period);
    goal.history = goal.history || [];
    const entry = goal.history.find((h) => h.key === key);
    if (entry) entry.value += amount;
    else goal.history.push({ key, value: amount });
  } else {
    goal.progress = (goal.progress || 0) + amount;
    if (goal.progress >= goal.target) goal.done = true;
  }
  save('goals');
  return goal;
}

// Objectifs automatiquement alimentés par une activité donnée.
export function feedGoals(activity) {
  for (const goal of S.data.goals) {
    if (goal.done && goal.kind !== 'recurrent') continue;
    if (goal.auto === 'exercices' && activity.type === 'exercice') incrementGoal(goal, 1);
    else if (goal.auto === 'minutes' && activity.minutes) incrementGoal(goal, activity.minutes);
    else if (goal.auto === 'points-mr' && activity.points) incrementGoal(goal, activity.points);
    else if (goal.auto === 'revisions' && activity.type === 'revision') incrementGoal(goal, 1);
  }
}

export { api };
