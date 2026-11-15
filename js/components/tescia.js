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
  const juste = comparer(String(reponse), String(question.reponse)).ok;
  return { auto: true, repondu: true, juste, points: juste ? max : BAREME.brutefaux, max };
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

/** Durée écoulée en minutes, bornée : une copie laissée ouverte la nuit ne compte pas. */
export const dureeMinutes = (debutISO, finISO = new Date().toISOString()) => {
  const m = Math.round((new Date(finISO) - new Date(debutISO)) / 60000);
  return Number.isFinite(m) && m >= 0 ? Math.min(m, 600) : 0;
};
