// Emploi du temps : du fichier ou du lien iCal vers le planning.

import { S, api, saveNow, emit } from './state.js';
import { todayISO, uid } from './ui.js';
import { donneesPlanning } from './views/planning.js';
import { lireAgenda, fenetreAgenda } from './components/ical.js';
import { nettoyerLecture, integrer } from './components/echange.js';
import { periodesVacances, vacancesLe } from './components/vacances.js';

const HEURE = 3600000;

/**
 * Les cours du fichier, sans ceux qui tombent en vacances. Les jours de vacances
 * sont aussi retirés des jours lus : rien n'y sera ajouté, ni barré.
 */
export function lireEmploiDuTemps(texte) {
  const lu = lireAgenda(texte, fenetreAgenda(todayISO()));
  const periodes = periodesVacances(donneesPlanning());
  const elements = lu.elements.filter((e) => !vacancesLe(e.date, periodes));
  return { ...lu, elements, jours: lu.jours.filter((j) => !vacancesLe(j, periodes)), enVacances: lu.elements.length - elements.length };
}

/** Reporte une lecture dans le planning. N'écrit que si quelque chose a bougé. */
export async function reporterEmploiDuTemps(lu) {
  const fenetre = fenetreAgenda(todayISO());
  const bilan = integrer({
    planning: donneesPlanning(), source: 'pronote', lecture: nettoyerLecture(lu, fenetre), fenetre,
    quand: new Date().toISOString(), nouvelId: () => uid('pl'),
  });
  if (bilan.ajoutes + bilan.modifies + bilan.lies) { await saveNow('planning'); emit('donnees:planning'); }
  return bilan;
}

/** Note, sur cet appareil seulement, quand et comment s'est passé le dernier relevé. */
export async function noterReleve(erreur = null) {
  const avant = S.data.settings.agenda || {};
  S.data.settings = { ...S.data.settings, agenda: { dernier: erreur ? avant.dernier || null : new Date().toISOString(), erreur } };
  await saveNow('settings');
}

export async function actualiserEmploiDuTemps() {
  const r = await api.agenda.relever();
  let bilan = null;
  let erreur = r.erreur || null;
  if (!erreur) { try { bilan = await reporterEmploiDuTemps(lireEmploiDuTemps(r.texte)); } catch (e) { erreur = e.message; } }
  await noterReleve(erreur);
  return { bilan, erreur };
}

/** À l'ouverture puis toutes les trois heures, si un lien est enregistré. */
export async function brancherAgenda() {
  if (!api.agenda) return;
  const passer = async (ecart) => {
    if (!(await api.agenda.present())) return;
    if (Date.now() - Date.parse(S.data.settings.agenda?.dernier || 0) < ecart) return;
    await actualiserEmploiDuTemps();
  };
  setInterval(() => passer(0), 3 * HEURE);
  await passer(HEURE);
}
