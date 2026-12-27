// Réponses de Polya à son extension de navigateur.
//
// L'extension reporte ici le planning affiché dans Prévision, et rien d'autre.
// La fenêtre principale tient le planning en mémoire : c'est donc elle qui fait
// entrer les lectures. Le processus principal ne
// fait que transmettre (voir `src/main/pont-navigateur.js`).

import { S, api, saveNow, emit } from './state.js';
import { todayISO, uid, toast } from './ui.js';
import { donneesPlanning } from './views/planning.js';
import { PROTOCOLE, fenetreEchange, nettoyerLecture, integrer } from './components/echange.js';

export async function repondreExtension(demande) {
  if (!demande || typeof demande !== 'object') return { erreur: 'illisible', protocole: PROTOCOLE };
  // Une extension plus récente ou plus ancienne : on le dit, plutôt que
  // d'interpréter de travers. Les deux sont livrées ensemble, l'écart ne dure
  // que le temps de recharger l'extension.
  if (demande.protocole !== PROTOCOLE) return { erreur: 'protocole', protocole: PROTOCOLE };
  if (demande.action === 'etat') return { protocole: PROTOCOLE, pret: !!S.ready };
  // Pronote n'est pas du ressort de l'extension : il passe par son export iCal.
  if (!S.ready || demande.action !== 'lecture' || demande.source !== 'prevision') return { erreur: 'refuse', protocole: PROTOCOLE };

  const planning = donneesPlanning();
  const fenetre = fenetreEchange(todayISO());
  const retires = planning.retires.length;
  const bilan = integrer({
    planning, source: 'prevision', lecture: nettoyerLecture(demande.lecture, fenetre), fenetre,
    quand: new Date().toISOString(), nouvelId: () => uid('pl'),
  });
  // Rien n'a bougé : on n'écrit pas, sinon chaque page ouverte daterait la
  // collection et la ferait repartir vers les autres appareils.
  if (bilan.ajoutes + bilan.modifies + bilan.lies + bilan.confirmes + bilan.disparus || retires !== planning.retires.length) {
    await saveNow('planning');
    emit('donnees:planning');
  }
  if (bilan.ajoutes) toast(`Prévision : ${bilan.ajoutes} élément${bilan.ajoutes > 1 ? 's reportés' : ' reporté'} dans le planning.`, 'info');
  return { protocole: PROTOCOLE, bilan };
}

/** Branche la fenêtre principale, et rouvre la liaison si elle avait été activée. */
export function brancherPont() {
  if (!api.pont) return;
  api.on('polya:pont', async ({ numero, demande }) => {
    let reponse;
    try { reponse = await repondreExtension(demande); } catch (e) { console.error('extension :', e); reponse = { erreur: 'interne', protocole: PROTOCOLE }; }
    await api.pont.repondre(numero, reponse);
    emit('pont');
  });
  if (S.data.settings.pontNavigateur) api.pont.activer(true);
}
