// Entraînement TeScIA : barème, correction, notes.
//
// Un sujet est un fichier de `content/tescia/`. Trois natures de questions,
// celles de l'épreuve :
//   qcm     (M1, M2…)  une seule bonne réponse parmi 3 à 5
//   brute   (L1, L2…)  résultat à écrire, sans justification
//   redige  (R1, R2…)  réponse rédigée — l'application ne corrige pas, elle
//                      te demande de t'auto-évaluer
//
// Sur le barème : l'énoncé dit seulement qu'une réponse fausse à un QCM retire
// des points et que plusieurs réponses cochées en donnent zéro ; il ne publie
// pas les coefficients. Celui qui suit est donc une **convention de Polya**,
// affichée comme telle, et réglable. Elle reprend l'esprit annoncé : ne jamais
// répondre au hasard doit être le bon calcul, et l'espérance d'un choix
// uniforme au hasard vaut zéro.
//
// Tout est pur : aucun accès au DOM, à l'état ni au contenu.

import { comparer } from './cartes.js';
import { evaluer, nettoyerReponse } from '../reponses.js';

export const BAREME = {
  // Un QCM à n choix : +1 si juste, -1/(n-1) si faux. L'espérance d'une
  // réponse tirée au hasard vaut alors exactement 0.
  qcmJuste: 1,
  // Les questions à réponse brute ne sont pas pénalisées : rien n'y est à deviner.
  bruteJuste: 1,
  brutefaux: 0,
  redigeJuste: 1,
};

export const penaliteQcm = (nbChoix) => (nbChoix > 1 ? -BAREME.qcmJuste / (nbChoix - 1) : 0);

/** Toutes les questions d'un sujet, à plat, avec leur exercice d'origine. */
export function questionsDe(sujet) {
  const out = [];
  for (const [i, ex] of (sujet?.exercices || []).entries()) {
    for (const q of ex.questions || []) out.push({ ...q, exercice: i, exerciceTitre: ex.titre });
  }
  return out;
}

/**
 * Corrige une réponse. `null`/'' = pas de réponse : jamais pénalisée.
 * Pour un « rédigé », la correction ne peut pas être automatique ; on renvoie
 * `auto: false` et la note vient de l'auto-évaluation.
 */
export function corrigerQuestion(question, reponse) {
  const vide = reponse === null || reponse === undefined || reponse === '';
  if (question.type === 'redige') {
    return { auto: false, repondu: !vide, juste: null, points: 0, max: BAREME.redigeJuste };
  }
  if (question.type === 'qcm') {
    const max = BAREME.qcmJuste;
    if (vide) return { auto: true, repondu: false, juste: null, points: 0, max };
    const juste = Number(reponse) === Number(question.reponse);
    return { auto: true, repondu: true, juste, points: juste ? max : penaliteQcm((question.choix || []).length), max };
  }
  // Réponse brute : comparée comme une expression (2/4 vaut 0,5), sinon comme un texte.
  const max = BAREME.bruteJuste;
  if (vide) return { auto: true, repondu: false, juste: null, points: 0, max };
  const juste = bruteJuste(question, String(reponse));
  return { auto: true, repondu: true, juste, points: juste ? max : BAREME.brutefaux, max };
}

/**
 * Une réponse brute est juste si elle vaut la réponse attendue **ou l'une des
 * formes acceptées** (`accepte` : « 2³·3·11 » pour « 2^3 x 3 x 11 », « n=101 »
 * pour « 101 »…), ou, quand la question fixe une `tolerance`, si sa valeur
 * numérique en est assez proche. Ces deux champs étaient dans les sujets depuis
 * le début sans que la correction les lise.
 */
function bruteJuste(question, saisie) {
  const attendus = [question.reponse, ...(question.accepte || [])].filter((a) => a !== undefined && a !== null);
  // La réponse tapée telle qu'attendue est juste, quoi qu'en pense la
  // comparaison d'expressions : « -∞ » ne se calcule pas, et était refusé.
  const brut = (t) => String(t).replace(/\s+/g, '').toLowerCase();
  if (attendus.some((a) => brut(a) === brut(saisie))) return true;
  if (attendus.some((a) => comparer(saisie, String(a)).ok)) return true;
  if (!question.tolerance) return false;
  try {
    const x = evaluer(nettoyerReponse(saisie));
    const y = evaluer(nettoyerReponse(String(question.reponse)));
    return Number.isFinite(x) && Number.isFinite(y) && Math.abs(x - y) <= Number(question.tolerance);
  } catch {
    return false;
  }
}

/**
 * Bilan d'une copie. `autoEvaluations` note les questions rédigées, de 0 à 1.
 * La note sur 20 se calcule sur le **total du sujet**, pas sur les seules
 * questions traitées : c'est ce que fait une vraie épreuve, et laisser 40
 * questions blanches ne doit pas donner 20.
 */
export function corriger(sujet, reponses = {}, autoEvaluations = {}) {
  const questions = questionsDe(sujet);
  const details = [];
  let points = 0;
  let total = 0;
  const compte = { juste: 0, faux: 0, blanc: 0, redige: 0 };

  for (const q of questions) {
    const r = corrigerQuestion(q, reponses[q.id]);
    total += r.max;
    if (!r.auto) {
      const note = Math.max(0, Math.min(1, Number(autoEvaluations[q.id] ?? 0)));
      const gagnes = r.repondu || autoEvaluations[q.id] !== undefined ? note * r.max : 0;
      points += gagnes;
      compte.redige += 1;
      details.push({ ...r, question: q, points: gagnes, note });
      continue;
    }
    points += r.points;
    if (!r.repondu) compte.blanc += 1;
    else if (r.juste) compte.juste += 1;
    else compte.faux += 1;
    details.push({ ...r, question: q });
  }

  // Une copie peut valoir moins que zéro point brut ; la note, elle, part de 0.
  const note20 = total > 0 ? Math.max(0, (points / total) * 20) : 0;
  return {
    details,
    points: Math.round(points * 100) / 100,
    total,
    note20: Math.round(note20 * 10) / 10,
    compte,
    traitees: compte.juste + compte.faux + compte.redige,
    questions: questions.length,
  };
}

/** Réussite par exercice, pour voir où ça casse. */
export function parExercice(sujet, resultat) {
  const out = (sujet.exercices || []).map((ex, i) => ({
    titre: ex.titre, index: i, juste: 0, faux: 0, blanc: 0, points: 0, total: 0,
  }));
  for (const d of resultat.details) {
    const e = out[d.question.exercice];
    if (!e) continue;
    e.points += d.points;
    e.total += d.max;
    if (!d.auto) continue;
    if (!d.repondu) e.blanc += 1;
    else if (d.juste) e.juste += 1;
    else e.faux += 1;
  }
  return out;
}

/** Réussite par notion de l'arbre : c'est elle qui dit quoi réviser. */
export function parNotion(resultat) {
  const carte = new Map();
  for (const d of resultat.details) {
    const n = d.question.notion;
    if (!n || !d.auto || !d.repondu) continue;
    if (!carte.has(n)) carte.set(n, { notion: n, juste: 0, faux: 0 });
    const e = carte.get(n);
    if (d.juste) e.juste += 1; else e.faux += 1;
  }
  return [...carte.values()]
    .map((e) => ({ ...e, total: e.juste + e.faux, taux: e.juste / (e.juste + e.faux) }))
    .sort((a, b) => a.taux - b.taux || b.total - a.total);
}

/** Moyenne et progression sur l'historique des copies d'un même sujet. */
export function progression(copies = []) {
  const notes = copies.map((c) => c.note20).filter((n) => Number.isFinite(n));
  if (!notes.length) return { moyenne: null, meilleure: null, derniere: null, evolution: null, nombre: 0 };
  const moyenne = notes.reduce((a, b) => a + b, 0) / notes.length;
  return {
    moyenne: Math.round(moyenne * 10) / 10,
    meilleure: Math.max(...notes),
    derniere: notes[notes.length - 1],
    evolution: notes.length > 1 ? Math.round((notes[notes.length - 1] - notes[0]) * 10) / 10 : null,
    nombre: notes.length,
  };
}

// --- Questions en série -------------------------------------------------------------
//
// Composer un sujet entier demande deux à trois heures. Pour s'entraîner un
// quart d'heure, on tire plutôt des questions dans **tous** les sujets et on
// les pose une à une, corrigées aussitôt. Ce qui suit choisit ces questions et
// tient leur historique ; l'écran est dans `views/tescia.js`.

/** Clé d'une question, unique parmi tous les sujets. */
export const cleQuestion = (sujetId, questionId) => `${sujetId}:${questionId}`;

// « Comme dans la question **M17** » : une question qui renvoie à une autre n'a
// pas de sens posée seule. Elles sont rares (5 hors rédigés), on les écarte.
const CITE_UNE_AUTRE = /question\s*\**\s*[MLR]\s*\d/i;

/**
 * Le réservoir de questions qu'on peut poser seules : les natures corrigées
 * automatiquement (pas les rédigés, qu'on ne sait pas noter), chacune avec ce
 * qu'il faut pour la comprendre hors de son sujet — l'énoncé de son exercice et
 * le sous-titre sous lequel elle tombe.
 */
export function reservoir(sujets, { natures = ['qcm', 'brute'], series = null, filtre = null } = {}) {
  const out = [];
  for (const s of sujets || []) {
    if (series && !series.includes(s.serie)) continue;
    for (const [i, ex] of (s.exercices || []).entries()) {
      let sousTitre = null;
      for (const q of ex.questions || []) {
        if (q.sousTitre) sousTitre = q.sousTitre;
        if (!natures.includes(q.type) || CITE_UNE_AUTRE.test(q.enonce || '')) continue;
        const entree = {
          cle: cleQuestion(s.id, q.id), sujet: s.id, sujetTitre: s.titre, serie: s.serie, annee: s.annee,
          exercice: i, exerciceTitre: ex.titre, contexte: ex.enonce || '', sousTitre, question: q,
        };
        if (filtre && !filtre(entree)) continue;
        out.push(entree);
      }
    }
  }
  return out;
}

function melanger(liste, alea) {
  const a = [...liste];
  for (let i = a.length - 1; i > 0; i -= 1) {
    const j = Math.floor(alea() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Tire `nombre` questions du réservoir.
 *   priorite  celles ratées la dernière fois, puis les jamais vues (ou passées),
 *             puis les réussies — les plus anciennement vues d'abord ;
 *   hasard    au hasard, sans tenir compte de l'historique ;
 *   ratees    seulement celles ratées la dernière fois.
 * Deux questions d'un même sujet ne se suivent pas tant qu'on peut l'éviter :
 * c'est tout l'intérêt de mêler les sujets.
 */
export function choisirSerie(pool, { nombre = 20, mode = 'priorite' } = {}, historique = {}, alea = Math.random) {
  const h = (e) => historique[e.cle];
  let candidats = mode === 'ratees' ? pool.filter((e) => h(e)?.dernier === 'faux') : pool;
  candidats = melanger(candidats, alea);
  if (mode !== 'hasard') {
    const groupe = (e) => {
      const x = h(e);
      if (!x) return 1;
      if (x.dernier === 'faux') return 0;
      if (x.dernier === 'passe') return 1;
      return 2;
    };
    // Le tri est stable : à rang égal, l'ordre tiré au hasard est conservé.
    candidats.sort((a, b) => groupe(a) - groupe(b)
      || (groupe(a) === 2 ? String(h(a).date || '').localeCompare(String(h(b).date || '')) : 0));
  }
  const choisies = candidats.slice(0, Math.max(0, nombre));
  return repartir(choisies);
}

/**
 * Ordonne une série pour que deux questions d'un même sujet ne se suivent pas.
 * À chaque pas, on prend dans le sujet qui a **le plus** de questions restantes
 * parmi ceux qui diffèrent du précédent. Prendre simplement « la prochaine
 * d'un autre sujet » laissait parfois deux questions du même sujet pour la fin,
 * côte à côte ; ainsi, une répétition n'arrive que si un sujet fournit plus de
 * la moitié de la série, où elle est inévitable. Dans un même sujet, l'ordre du
 * tirage — donc la priorité — est conservé.
 */
export function repartir(series) {
  const parSujet = new Map();
  for (const e of series) {
    if (!parSujet.has(e.sujet)) parSujet.set(e.sujet, []);
    parSujet.get(e.sujet).push(e);
  }
  const out = [];
  let precedent = null;
  while (out.length < series.length) {
    let meilleur = null;
    for (const [sujet, file] of parSujet) {
      if (!file.length || sujet === precedent) continue;
      if (!meilleur || file.length > parSujet.get(meilleur).length) meilleur = sujet;
    }
    if (meilleur === null) meilleur = precedent; // un seul sujet reste : la répétition est inévitable
    out.push(parSujet.get(meilleur).shift());
    precedent = meilleur;
  }
  return out;
}

/** L'historique d'une question après une réponse : 'juste', 'faux' ou 'passe'. */
export function noterReponse(historique, cle, resultat, date = new Date().toISOString()) {
  const h = historique[cle] || { vus: 0, justes: 0, faux: 0, passes: 0 };
  return {
    ...historique,
    [cle]: {
      vus: h.vus + 1,
      justes: h.justes + (resultat === 'juste' ? 1 : 0),
      faux: h.faux + (resultat === 'faux' ? 1 : 0),
      passes: h.passes + (resultat === 'passe' ? 1 : 0),
      dernier: resultat,
      date,
    },
  };
}

/**
 * Bilan d'une série. `reponses` : `[{ cle, sujet, notion, resultat, points, max }]`.
 * La note sur 20 suit la convention des copies : sur le total des questions
 * posées, plancher à zéro.
 */
export function bilanSerie(reponses = []) {
  const compte = { juste: 0, faux: 0, passe: 0 };
  let points = 0;
  let total = 0;
  const notions = new Map();
  for (const r of reponses) {
    compte[r.resultat] = (compte[r.resultat] || 0) + 1;
    points += r.points || 0;
    total += r.max || 0;
    if (r.notion && r.resultat !== 'passe') {
      if (!notions.has(r.notion)) notions.set(r.notion, { notion: r.notion, juste: 0, faux: 0 });
      notions.get(r.notion)[r.resultat === 'juste' ? 'juste' : 'faux'] += 1;
    }
  }
  return {
    compte,
    points: Math.round(points * 100) / 100,
    total,
    note20: total > 0 ? Math.round(Math.max(0, (points / total) * 20) * 10) / 10 : 0,
    aRevoir: [...notions.values()].filter((n) => n.faux > 0).sort((a, b) => b.faux - a.faux || a.juste - b.juste),
  };
}

/** Où l'on en est sur l'ensemble du réservoir : vues, réussies la dernière fois, à revoir. */
export function etatReservoir(pool, historique = {}) {
  let vues = 0;
  let reussies = 0;
  let aRevoir = 0;
  for (const e of pool) {
    const h = historique[e.cle];
    if (!h || !h.vus) continue;
    vues += 1;
    if (h.dernier === 'juste') reussies += 1;
    if (h.dernier === 'faux') aRevoir += 1;
  }
  return { total: pool.length, vues, reussies, aRevoir };
}

/** Durée écoulée en minutes, bornée : une copie laissée ouverte la nuit ne compte pas. */
export const dureeMinutes = (debutISO, finISO = new Date().toISOString()) => {
  const m = Math.round((new Date(finISO) - new Date(debutISO)) / 60000);
  return Number.isFinite(m) && m >= 0 ? Math.min(m, 600) : 0;
};
