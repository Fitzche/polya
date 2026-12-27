// Planning : le moteur, sans interface ni stockage.
//
// Deux collections le nourrissent. `planning.elements` porte ce qui est daté —
// révisions, tâches, cours —, ponctuel ou périodique. `planning.notions` est la
// liste de révision : des notions écrites par l'utilisateur, chacune avec les
// séances qu'il juge nécessaires. L'état d'une séance placée (prévue, à confirmer,
// faite) n'est jamais enregistré : il se **déduit** du planning. Deux copies d'une
// même vérité finissent toujours par se contredire. Seule exception, une séance
// faite sans avoir été placée : le planning n'en sait rien, elle porte donc
// elle-même la date où elle a été cochée (`faite`).
//
// Un élément périodique est enregistré une seule fois ; ses occurrences sont
// calculées à la demande. Ce qui distingue une occurrence des autres — faite,
// déplacée, supprimée — est rangé sous sa date d'origine.
//
// Les dates sont des chaînes « AAAA-MM-JJ » et les calculs passent par des
// numéros de jour en temps universel : une heure d'été ne peut pas faire sauter
// un jour.

import { coursSuspendu } from './vacances.js';

export const TYPES = {
  revision: { nom: 'Révision', aConfirmer: true },
  tache: { nom: 'Tâche', aConfirmer: true },
  cours: { nom: 'Cours', aConfirmer: false },
};

export const FREQUENCES = { jour: 'jour', semaine: 'semaine', mois: 'mois' };

// --- Dates et heures ---------------------------------------------------------

const deux = (n) => String(n).padStart(2, '0');
const EST_DATE = /^\d{4}-\d{2}-\d{2}$/;
const EST_HEURE = /^([01]\d|2[0-3]):[0-5]\d$/;

export const numeroJour = (iso) => {
  const [a, m, j] = iso.split('-').map(Number);
  return Math.round(Date.UTC(a, m - 1, j) / 86400000);
};

export const depuisNumero = (n) => {
  const d = new Date(n * 86400000);
  return `${d.getUTCFullYear()}-${deux(d.getUTCMonth() + 1)}-${deux(d.getUTCDate())}`;
};

export const ajouterJours = (iso, n) => depuisNumero(numeroJour(iso) + n);

/** 1 = lundi … 7 = dimanche. */
export const jourSemaine = (iso) => ((numeroJour(iso) + 3) % 7 + 7) % 7 + 1;

export const lundiDe = (iso) => ajouterJours(iso, 1 - jourSemaine(iso));

export const dateValide = (iso) => typeof iso === 'string' && EST_DATE.test(iso)
  && depuisNumero(numeroJour(iso)) === iso;

export const heureValide = (h) => typeof h === 'string' && EST_HEURE.test(h);

export const minutesDe = (heure) => {
  const [h, m] = heure.split(':').map(Number);
  return h * 60 + m;
};

export const heureDe = (minutes) => {
  const m = Math.max(0, Math.min(1439, Math.round(minutes)));
  return `${deux(Math.floor(m / 60))}:${deux(m % 60)}`;
};

// --- Séances : « 3*1h + 2h » ---------------------------------------------------

export function ecrireDuree(minutes) {
  if (minutes < 60) return `${minutes}min`;
  const h = Math.floor(minutes / 60);
  return minutes % 60 ? `${h}h${deux(minutes % 60)}` : `${h}h`;
}

// « 1h », « 1h30 », « 1,5h », « 45min », « 45 mn ». Un nombre seul est refusé :
// « 3 » peut vouloir dire trois heures, trois minutes ou trois séances.
function lireDuree(texte) {
  const t = texte.trim().toLowerCase().replace(',', '.');
  let m = /^(\d+)\s*h\s*([0-5]?\d)\s*(?:min|mn|m)?$/.exec(t);
  if (m) return Number(m[1]) * 60 + Number(m[2]);
  m = /^(\d+(?:\.\d+)?)\s*(?:h|heures?)$/.exec(t);
  if (m) return Math.round(Number(m[1]) * 60);
  m = /^(\d+)\s*(?:min|mn|minutes?)$/.exec(t);
  if (m) return Number(m[1]);
  return null;
}

const SEANCES_MAX = 60;
const DUREE_MAX = 12 * 60;

/**
 * Lit une écriture de séances : « 3*1h + 2h » → trois séances de 60 minutes et
 * une de 120. Rend `{ durees, erreur }` ; `erreur` est une phrase montrable.
 */
export function lireSeances(texte) {
  const brut = String(texte || '').trim();
  if (!brut) return { durees: [], erreur: null };
  const durees = [];
  for (const morceau of brut.split(/[+;]/)) {
    const m = /^\s*(?:(\d+)\s*[*x×]\s*)?(.+?)\s*$/i.exec(morceau);
    const duree = m ? lireDuree(m[2]) : null;
    const fois = m && m[1] ? Number(m[1]) : 1;
    if (duree === null) {
      return { durees: [], erreur: `« ${morceau.trim() || '+'} » n'est pas compris. Exemple : 3*1h + 2h` };
    }
    if (duree < 5 || duree > DUREE_MAX) {
      return { durees: [], erreur: 'Une séance dure entre 5 minutes et 12 heures.' };
    }
    if (fois < 1 || durees.length + fois > SEANCES_MAX) {
      return { durees: [], erreur: `Une notion porte entre 1 et ${SEANCES_MAX} séances.` };
    }
    for (let i = 0; i < fois; i += 1) durees.push(duree);
  }
  return { durees, erreur: null };
}

/** L'inverse : regroupe les séances consécutives de même durée. */
export function ecrireSeances(durees) {
  const groupes = [];
  for (const d of durees) {
    const dernier = groupes[groupes.length - 1];
    if (dernier && dernier.d === d) dernier.n += 1;
    else groupes.push({ d, n: 1 });
  }
  return groupes.map(({ d, n }) => (n > 1 ? `${n}*${ecrireDuree(d)}` : ecrireDuree(d))).join(' + ');
}

/**
 * Applique une nouvelle écriture aux séances d'une notion. Les séances déjà
 * placées ou faites sont gardées quoi qu'il arrive : réécrire « 2h » à la place
 * de « 3*1h » ne doit pas effacer un travail accompli. `conservees` compte
 * celles que la nouvelle écriture ne prévoyait plus.
 */
export function ajusterSeances(seances, durees, estLiee, nouvelId) {
  const reste = [...seances].sort((a, b) => Number(estLiee(b)) - Number(estLiee(a)));
  const suite = durees.map((duree) => {
    const i = reste.findIndex((s) => s.duree === duree);
    return i >= 0 ? reste.splice(i, 1)[0] : { id: nouvelId(), duree };
  });
  const conservees = reste.filter(estLiee);
  return { seances: [...suite, ...conservees], conservees: conservees.length };
}

// --- Occurrences ---------------------------------------------------------------

function tombeLe(element, n) {
  const debut = numeroJour(element.date);
  if (n < debut) return false;
  const r = element.repetition;
  if (!r) return n === debut;
  if (r.fin && n > numeroJour(r.fin)) return false;
  const pas = Math.max(1, r.intervalle || 1);
  if (r.frequence === 'jour') return (n - debut) % pas === 0;
  if (r.frequence === 'semaine') {
    const iso = depuisNumero(n);
    const jours = r.jours?.length ? r.jours : [jourSemaine(element.date)];
    if (!jours.includes(jourSemaine(iso))) return false;
    const semaines = (numeroJour(lundiDe(iso)) - numeroJour(lundiDe(element.date))) / 7;
    return semaines % pas === 0;
  }
  if (r.frequence === 'mois') {
    // Le 31 n'existe pas partout : les mois trop courts sont sautés, plutôt que
    // de déplacer l'échéance sans le dire.
    const [a0, m0, j0] = element.date.split('-').map(Number);
    const [a, m, j] = depuisNumero(n).split('-').map(Number);
    return j === j0 && ((a - a0) * 12 + (m - m0)) % pas === 0;
  }
  return false;
}

function occurrence(element, origine) {
  const ecart = element.exceptions?.[origine] || {};
  return {
    cle: `${element.id}@${origine}`,
    id: element.id,
    origine,
    date: ecart.date || origine,
    debut: ecart.debut !== undefined ? ecart.debut : (element.debut || null),
    duree: ecart.duree || element.duree || null,
    titre: ecart.titre || element.titre,
    type: element.type,
    fait: element.faits?.[origine] || null,
    periodique: !!element.repetition,
    annule: !!(ecart.annule ?? element.annule),
    element,
  };
}

const ordre = (a, b) => a.date.localeCompare(b.date)
  || (a.debut || '').localeCompare(b.debut || '')
  || a.titre.localeCompare(b.titre, 'fr');

/**
 * Toutes les occurrences visibles entre deux dates incluses, triées. `vacances`
 * (voir `vacances.js`) retire les cours ordinaires qui y tombent.
 */
export function occurrences(elements, du, au, vacances = null) {
  const [n1, n2] = [numeroJour(du), numeroJour(au)];
  const sorties = [];
  for (const element of elements || []) {
    if (!dateValide(element.date)) continue;
    const vues = new Set();
    const ajouter = (origine) => {
      if (vues.has(origine)) return;
      vues.add(origine);
      if (element.exceptions?.[origine]?.supprime) return;
      const o = occurrence(element, origine);
      const n = numeroJour(o.date);
      if (n >= n1 && n <= n2 && !(vacances && coursSuspendu(o, vacances))) sorties.push(o);
    };
    if (!element.repetition) { ajouter(element.date); continue; }
    for (let n = Math.max(n1, numeroJour(element.date)); n <= n2; n += 1) {
      if (tombeLe(element, n)) ajouter(depuisNumero(n));
    }
    // Une occurrence déplacée peut entrer dans la fenêtre alors que sa date
    // d'origine est dehors.
    for (const [origine, ecart] of Object.entries(element.exceptions || {})) {
      if (ecart.date && tombeLe(element, numeroJour(origine))) ajouter(origine);
    }
  }
  return sorties.sort(ordre);
}

/** `maintenant` : `{ date, heure }`. Rend 'faite', 'annulee', 'passee' ou 'avenir'. */
export function etatOccurrence(o, maintenant) {
  if (o.fait) return 'faite';
  if (o.annule) return 'annulee';
  if (o.date !== maintenant.date) return o.date < maintenant.date ? 'passee' : 'avenir';
  if (!o.debut) return 'avenir';
  return minutesDe(o.debut) + (o.duree || 0) <= minutesDe(maintenant.heure) ? 'passee' : 'avenir';
}

/** Révisions et tâches passées que l'utilisateur n'a pas encore confirmées. */
export function aConfirmer(elements, maintenant, jours = 30) {
  return occurrences(elements, ajouterJours(maintenant.date, -jours), maintenant.date)
    .filter((o) => TYPES[o.type]?.aConfirmer && etatOccurrence(o, maintenant) === 'passee');
}

// --- Modifications -------------------------------------------------------------
//
// Chaque fonction modifie l'élément reçu et date sa modification : c'est cette
// date qui départage deux versions lors d'un échange.

const dater = (element, quand) => { element.maj = quand || new Date().toISOString(); return element; };

export function confirmer(element, origine, fait = true, quand = null) {
  const date = quand || new Date().toISOString();
  element.faits = { ...(element.faits || {}) };
  if (fait) element.faits[origine] = date;
  else delete element.faits[origine];
  return dater(element, date);
}

/** Déplace une occurrence. Un élément ponctuel change simplement de date. */
export function deplacer(element, origine, { date, debut, duree }, quand = null) {
  if (!element.repetition) {
    const fait = element.faits?.[origine];
    if (date && date !== element.date) {
      element.faits = fait ? { [date]: fait } : {};
      element.date = date;
    }
    if (debut !== undefined) element.debut = debut;
    if (duree) element.duree = duree;
    return dater(element, quand);
  }
  const ecart = { ...(element.exceptions?.[origine] || {}) };
  if (date) ecart.date = date;
  if (debut !== undefined) ecart.debut = debut;
  if (duree) ecart.duree = duree;
  element.exceptions = { ...(element.exceptions || {}), [origine]: ecart };
  return dater(element, quand);
}

export function supprimerOccurrence(element, origine, quand = null) {
  element.exceptions = { ...(element.exceptions || {}), [origine]: { supprime: true } };
  return dater(element, quand);
}

/** Contrôle ce que l'utilisateur a saisi. Rend une phrase, ou `null`. */
export function erreurElement(e) {
  if (!TYPES[e.type]) return 'Choisis un type : révision, tâche ou cours.';
  if (!String(e.titre || '').trim()) return 'Donne un titre.';
  if (!dateValide(e.date)) return 'La date n\'est pas valide.';
  if (e.debut && !heureValide(e.debut)) return 'L\'heure n\'est pas valide.';
  if (e.debut && !(e.duree >= 5 && e.duree <= DUREE_MAX)) return 'La durée va de 5 minutes à 12 heures.';
  const r = e.repetition;
  if (r) {
    if (!FREQUENCES[r.frequence]) return 'La périodicité n\'est pas valide.';
    if (r.fin && (!dateValide(r.fin) || r.fin < e.date)) return 'La fin de la répétition précède son début.';
    if (r.frequence === 'semaine' && r.jours && !r.jours.length) return 'Choisis au moins un jour de la semaine.';
  }
  return null;
}

// --- Liste de révision -----------------------------------------------------------

/**
 * L'état de chaque séance d'une notion, lu dans le planning :
 * 'aplacer', 'prevue' (à surligner), 'aconfirmer' (passée, pas encore validée)
 * ou 'faite' (à barrer). Une séance absente du planning est faite si elle a été
 * cochée dans la liste ; si elle y est, c'est le planning qui a raison.
 */
export function etatSeances(notion, elements, maintenant) {
  const parSeance = new Map();
  for (const e of elements || []) if (e.notion === notion.id && e.seance) parSeance.set(e.seance, e);
  return (notion.seances || []).map((seance) => {
    const element = parSeance.get(seance.id);
    if (!element) return { seance, etat: seance.faite ? 'faite' : 'aplacer', occurrence: null };
    const o = occurrence(element, element.date);
    const etat = { faite: 'faite', passee: 'aconfirmer' }[etatOccurrence(o, maintenant)] || 'prevue';
    return { seance, etat, occurrence: o };
  });
}

/** Coche une séance sans la placer dans le planning, ou retire cette coche. */
export function marquerSeance(notion, idSeance, faite = true, quand = null) {
  const seance = (notion.seances || []).find((s) => s.id === idSeance);
  if (!seance) return false;
  const date = quand || new Date().toISOString();
  if (faite) seance.faite = date;
  else delete seance.faite;
  dater(notion, date);
  return true;
}

/** Le résumé d'une notion : barrée quand tout est fait, surlignée si une séance est prévue. */
export function etatNotion(seances) {
  const compte = { aplacer: 0, prevue: 0, aconfirmer: 0, faite: 0 };
  for (const s of seances) compte[s.etat] += 1;
  let etat = 'aplacer';
  if (seances.length && compte.faite === seances.length) etat = 'faite';
  else if (compte.prevue || compte.aconfirmer) etat = 'prevue';
  return { etat, ...compte, total: seances.length };
}

// --- Mise en page d'une journée ----------------------------------------------------

/**
 * Range côte à côte les occurrences qui se chevauchent. Rend, pour chacune, sa
 * colonne et le nombre de colonnes de son groupe.
 */
export function disposer(liste) {
  const horaires = liste.filter((o) => o.debut)
    .map((o) => ({ o, a: minutesDe(o.debut), b: minutesDe(o.debut) + Math.max(o.duree || 0, 20) }))
    .sort((x, y) => x.a - y.a || y.b - x.b);
  const places = [];
  let groupe = [];
  let finGroupe = -1;
  const clore = () => {
    const colonnes = Math.max(0, ...groupe.map((p) => p.colonne + 1));
    for (const p of groupe) places.push({ occurrence: p.o, debut: p.a, fin: p.b, colonne: p.colonne, colonnes });
    groupe = [];
  };
  for (const p of horaires) {
    if (p.a >= finGroupe) { clore(); finGroupe = -1; }
    const prises = new Set(groupe.filter((q) => q.b > p.a).map((q) => q.colonne));
    p.colonne = 0;
    while (prises.has(p.colonne)) p.colonne += 1;
    groupe.push(p);
    finGroupe = Math.max(finGroupe, p.b);
  }
  clore();
  return places;
}
