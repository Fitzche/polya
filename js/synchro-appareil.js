// Synchronisation : le branchement sur cet appareil.
//
// `synchro.js` sait synchroniser des fichiers abstraits ; ce module lui donne
// les vrais — les collections de `S.data`, les images du mur — et s'occupe de
// ce qui entoure un échange : vider les écritures en attente avant, remettre
// l'écran d'aplomb après, dire ce qui s'est passé. C'est le même code dans la
// fenêtre de bureau et dans la version web : seul `api.synchro.requete` change
// (signé par le processus principal ici, par le navigateur là-bas).

import {
  S, api, saveNow, viderLesEcritures, emit, applyTheme, reindexer,
} from './state.js';
import { el, toast, modal, formatDate } from './ui.js';
import { synchroniser, verifierAcces, adaptateurLocal, normaliserDepot } from './synchro.js';

const DEFAUT = { depot: '', appareil: '', auto: false, dernier: null, bases: {}, bilan: null, erreur: null };

/**
 * Les réglages de synchronisation de cet appareil, toujours complets.
 * L'objet est complété **sur place**, jamais remplacé : plusieurs écrans en
 * gardent une référence, et une copie neuve à chaque appel ferait écrire
 * l'un d'eux dans un objet que plus personne ne lit.
 */
export function reglageSynchro() {
  if (!S.data.synchro || typeof S.data.synchro !== 'object') S.data.synchro = {};
  const reglage = S.data.synchro;
  for (const [cle, valeur] of Object.entries(DEFAUT)) if (!(cle in reglage)) reglage[cle] = valeur;
  if (!reglage.bases || typeof reglage.bases !== 'object') reglage.bases = {};
  return reglage;
}

export function appareilParDefaut() {
  if (api.plateforme !== 'web') return 'Ordinateur';
  return /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent) ? 'Téléphone' : 'Navigateur';
}

/** Vrai si un dépôt est choisi et qu'un jeton est enregistré. */
export async function synchroConfiguree() {
  if (!api.synchro) return false;
  return !!normaliserDepot(reglageSynchro().depot) && await api.synchro.jetonPresent();
}

const resume = (bilan) => ({
  envoyes: bilan.envoyes.length, recus: bilan.recus.length,
  conflits: bilan.conflits.length,
  supprimes: bilan.supprimesIci.length + bilan.supprimesDepot.length,
});

// Ce qui vient d'arriver d'un autre appareil a remplacé des collections en
// mémoire : le thème, l'index du contenu et l'écran affiché doivent suivre.
function apresReception(recus) {
  applyTheme();
  if (recus.includes('donnees/bibliotheque.json')) reindexer();
  emit('synchro');
}

let enCours = null;

/** Vrai pendant un échange — pour l'indicateur de la barre du haut. */
export const synchroEnCours = () => !!enCours;

/**
 * Un échange complet. Une seule synchronisation à la fois : un second appel
 * pendant qu'une tourne reçoit la même promesse. Lève une `ErreurSynchro`.
 */
export function lancerSynchro({ premier = null } = {}) {
  if (enCours) return enCours;
  enCours = (async () => {
    const reglage = reglageSynchro();
    emit('synchro:etat');
    try {
      // Ce qui attend encore d'être écrit doit partir avec le reste.
      await viderLesEcritures();
      const local = adaptateurLocal({
        donnees: S.data,
        cles: Object.keys(S.data),
        dates: await api.store.dates(),
        ecrire: (cle, valeur) => api.store.write(cle, valeur),
        fichiers: api.fichiers || null,
        conserver: (nom, octets) => api.store.conserver(nom, octets),
      });
      const bilan = await synchroniser({
        requete: api.synchro.requete,
        depot: reglage.depot,
        local,
        bases: reglage.bases,
        appareil: reglage.appareil || appareilParDefaut(),
        premier,
      });
      Object.assign(reglageSynchro(), { bases: bilan.bases, dernier: bilan.date, bilan: resume(bilan), erreur: null });
      await saveNow('synchro');
      if (bilan.recus.length || bilan.supprimesIci.length) apresReception(bilan.recus);
      return bilan;
    } catch (err) {
      // Une synchronisation abandonnée pour cause de concurrence a tout de même
      // reçu des fichiers : leurs empreintes sont à garder.
      if (err.bases) reglageSynchro().bases = err.bases;
      if (err.code !== 'premier') {
        reglageSynchro().erreur = { code: err.code || 'erreur', message: err.message, date: new Date().toISOString() };
      }
      await saveNow('synchro');
      throw err;
    }
  })().finally(() => { enCours = null; emit('synchro:etat'); });
  return enCours;
}

/** Vérifie dépôt et jeton sans rien échanger. */
export const verifierSynchro = () => verifierAcces({ requete: api.synchro.requete, depot: reglageSynchro().depot });

// --- Dire ce qui s'est passé ---------------------------------------------------------

export function phraseBilan(bilan) {
  const bouts = [];
  if (bilan.envoyes) bouts.push(`${bilan.envoyes} envoyée(s)`);
  if (bilan.recus) bouts.push(`${bilan.recus} reçue(s)`);
  if (bilan.supprimes) bouts.push(`${bilan.supprimes} image(s) retirée(s)`);
  if (!bouts.length) return 'tout était déjà à jour';
  return `${bouts.join(', ')}${bilan.conflits
    ? ` — ${bilan.conflits} conflit(s) : une version a été retenue, l'autre est mise de côté sur l'appareil qui l'avait` : ''}`;
}

// Tout premier échange, des données des deux côtés : c'est à l'utilisateur de
// dire qui fait foi. Résout avec 'recevoir', 'envoyer' ou null (annulé).
function demanderQuiFaitFoi(err) {
  return new Promise((resoudre) => {
    let choix = null;
    const d = err.distant || {};
    const origine = d.appareil ? `envoyées par « ${d.appareil} »${d.date ? ` le ${formatDate(d.date)}` : ''}` : 'déjà présentes';
    modal('Première synchronisation de cet appareil', el('div', {},
      el('p', {}, `Le dépôt contient déjà des données (${d.collections || '?'} collection(s), ${origine}), et cet appareil en a aussi.`),
      el('p', { class: 'muted' }, 'Sur un appareil neuf, reprends celles du dépôt : c\'est ton travail qui y est. '
        + 'Ce que cet appareil avait est mis de côté, pas détruit. Ce choix n\'est demandé qu\'une fois.')), {
      width: '560px',
      actions: [
        { label: 'Annuler' },
        { label: 'Cet appareil fait foi', onClick: () => { choix = 'envoyer'; } },
        { label: 'Reprendre les données du dépôt', class: 'btn-primary', onClick: () => { choix = 'recevoir'; } },
      ],
      onClose: () => resoudre(choix),
    });
  });
}

/**
 * Synchronise et raconte le résultat par un message. `silencieux` : pour les
 * échanges automatiques, qui ne doivent ni ouvrir de fenêtre ni annoncer qu'il
 * n'y avait rien à faire.
 */
export async function synchroniserAvecRetour({ silencieux = false } = {}) {
  try {
    let bilan;
    try {
      bilan = await lancerSynchro();
    } catch (err) {
      if (err.code !== 'premier') throw err;
      if (silencieux) { toast('Synchronisation : un choix t\'attend dans les Réglages.', 'warn', 6000); return null; }
      const choix = await demanderQuiFaitFoi(err);
      if (!choix) return null;
      bilan = await lancerSynchro({ premier: choix });
    }
    const r = resume(bilan);
    if (!silencieux || r.recus || r.conflits) toast(`Synchronisé : ${phraseBilan(r)}.`, r.conflits ? 'warn' : 'info', r.conflits ? 8000 : 3200);
    return bilan;
  } catch (err) {
    // Hors connexion, un échange automatique échoue sans bruit : on réessaiera.
    if (!(silencieux && err.code === 'reseau')) toast(`Synchronisation impossible : ${err.message}`, 'warn', 7000);
    return null;
  }
}

// --- Échanges automatiques ------------------------------------------------------------------
//
// Au démarrage, puis chaque fois qu'on quitte la fenêtre des yeux — c'est le
// moment où l'on change d'appareil, et celui où l'on n'est pas en train
// d'écrire : un écran qui se repeint ne dérange personne. Jamais plus d'une
// fois toutes les trois minutes.
const INTERVALLE = 3 * 60 * 1000;
let dernierAuto = 0;

async function automatique() {
  if (!reglageSynchro().auto || enCours) return;
  if (Date.now() - dernierAuto < INTERVALLE) return;
  if (!await synchroConfiguree()) return;
  dernierAuto = Date.now();
  await synchroniserAvecRetour({ silencieux: true });
}

export function demarrerSynchroAutomatique() {
  if (!api.synchro) return;
  setTimeout(automatique, 1500);
  window.addEventListener('blur', automatique);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') automatique(); });
}
