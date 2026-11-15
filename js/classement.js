// Compte de classement : ce qu'on envoie, et ce qu'on n'envoie pas.
//
// L'envoi est un geste explicite. Cette liste est donc volontairement courte et
// entièrement chiffrée : des totaux, un niveau estimé, une série de jours. Rien
// qui décrive *ce que* tu travailles — aucun nom de notion, aucune note, aucun
// brouillon, aucun texte libre. Ce qui part d'ici tient sur un écran, et
// l'application le montre avant l'envoi.

import {
  S, allNodes, masteryAggregate, activityByDay, streaks, arbreDe, lesArbres,
} from './state.js';
import { describeTheta } from './placement-engine.js';

/** Un point de maîtrise à partir duquel on considère la notion acquise. */
const SEUIL_MAITRISE = 0.75;

/**
 * Compose l'instantané envoyé au serveur.
 * Renvoie aussi `details`, la même chose en clair, pour l'afficher à
 * l'utilisateur avant qu'il ne décide d'envoyer quoi que ce soit.
 */
export function statsPubliables(version = '') {
  const jours = activityByDay();
  const serie = streaks(jours);

  // Le temps vient des séances chronométrées, comme sur l'écran Statistiques :
  // deux sources pour un même chiffre finiraient par diverger, et l'utilisateur
  // verrait un total dans l'application et un autre au classement.
  const minutes = (S.data.sessions || []).reduce((somme, s) => somme + (s.minutes || 0), 0);

  const exercices = Object.values(S.data.exercises || {});
  const exercicesReussis = exercices.filter((e) => ['resolu', 'aide'].includes(e.status)).length;
  const exercicesTentes = exercices.filter((e) => (e.attempts || 0) > 0 || e.status !== 'nouveau').length;

  const cartes = Object.values(S.data.reviews || {});
  const revisions = cartes.reduce((somme, c) => somme + (c.repetitions || 0), 0);

  const feuilles = allNodes().filter((n) => !n.children?.length);
  let notionsEvaluees = 0;
  let notionsMaitrisees = 0;
  for (const feuille of feuilles) {
    const score = masteryAggregate(feuille.id);
    if (score === null) continue;
    notionsEvaluees += 1;
    if (score >= SEUIL_MAITRISE) notionsMaitrisees += 1;
  }

  const runs = S.data.placement?.runs || [];
  const dernier = runs.length ? runs[runs.length - 1] : null;
  const niveau = Number.isFinite(dernier?.globalTheta) ? Number(dernier.globalTheta.toFixed(2)) : 0;

  const mr = S.data.mathraining?.stats || {};

  const stats = {
    minutes: Math.round(minutes),
    seances: (S.data.sessions || []).length,
    exercices: exercicesTentes,
    exercicesReussis,
    cartes: cartes.length,
    revisions,
    notionsEvaluees,
    notionsMaitrisees,
    niveau,
    niveauLabel: niveau ? describeTheta(niveau) : '',
    serie: serie.current,
    serieMax: serie.best,
    joursActifs: serie.activeDays,
    mathrainingPoints: Number(mr.points) || 0,
    mathrainingResolus: Number(mr.solvedCount) || 0,
    version,
  };

  stats.arbres = statsParArbre();
  return { stats, details: enClair(stats) };
}

/**
 * Le même travail, ventilé par arbre de savoir.
 * C'est ce qui permet au classement de comparer des gens qui ne travaillent pas
 * sur le même contenu : deux personnes qui ont importé PolyaMath se mesurent sur
 * PolyaMath, pas sur un total où l'un a trois arbres et l'autre un seul.
 */
export function statsParArbre() {
  const parArbre = {};
  const pour = (id) => {
    if (!id) return null;
    if (!parArbre[id]) {
      parArbre[id] = {
        nom: (lesArbres().find((a) => a.id === id) || {}).nom || id,
        exercicesReussis: 0, notionsEvaluees: 0, notionsMaitrisees: 0, revisions: 0,
      };
    }
    return parArbre[id];
  };

  for (const feuille of allNodes().filter((n) => !n.children?.length)) {
    const score = masteryAggregate(feuille.id);
    if (score === null) continue;
    const cible = pour(arbreDe(feuille.id));
    if (!cible) continue;
    cible.notionsEvaluees += 1;
    if (score >= SEUIL_MAITRISE) cible.notionsMaitrisees += 1;
  }

  for (const [exerciceId, etat] of Object.entries(S.data.exercises || {})) {
    if (!['resolu', 'aide'].includes(etat.status)) continue;
    const exercice = S.content?.exerciseById.get(exerciceId);
    const cible = pour(arbreDe(exercice?.node));
    if (cible) cible.exercicesReussis += 1;
  }

  for (const carte of Object.values(S.data.reviews || {})) {
    const cible = pour(arbreDe(carte.nodeId));
    if (cible) cible.revisions += carte.repetitions || 0;
  }

  return parArbre;
}

/** La même chose, telle qu'on la montre avant d'envoyer. */
export function enClair(s) {
  const heures = Math.floor(s.minutes / 60);
  const reste = s.minutes % 60;
  return [
    ['Temps chronométré', heures ? `${heures} h ${String(reste).padStart(2, '0')}` : `${reste} min`],
    ['Séances', String(s.seances)],
    ['Exercices tentés / réussis', `${s.exercices} / ${s.exercicesReussis}`],
    ['Cartes de révision', String(s.cartes)],
    ['Révisions faites', String(s.revisions)],
    ['Notions évaluées / maîtrisées', `${s.notionsEvaluees} / ${s.notionsMaitrisees}`],
    ['Niveau estimé', s.niveau ? `${String(s.niveau).replace('.', ',')} — ${s.niveauLabel}` : 'test non passé'],
    ['Série en cours / record', `${s.serie} j / ${s.serieMax} j`],
    ['Jours actifs', String(s.joursActifs)],
    ['Mathraining', s.mathrainingPoints ? `${s.mathrainingPoints} points, ${s.mathrainingResolus} résolus` : 'non synchronisé'],
    ...Object.values(s.arbres || {}).map((a) => [
      `Arbre « ${a.nom} »`,
      `${a.exercicesReussis} exercice(s), ${a.notionsMaitrisees}/${a.notionsEvaluees} notion(s) maîtrisée(s)`,
    ]),
  ];
}

/** Le compte est utilisable dès qu'il a une adresse, un pseudo et une clé. */
export const compteConfigure = () => {
  const c = S.data.compte || {};
  return !!(c.adresse && c.pseudo && c.cle);
};
