// Report dans le planning de ce qui a été lu ailleurs : le moteur, pur.
//
// Une **lecture** dit ce qui a été vu — planning affiché dans Prévision, export
// de Pronote — et les jours qu'elle couvre entièrement. Ce module la rapproche du
// planning. Le sens est unique : rien ne repart vers ces sites.
//
// Trois principes :
//   - rien n'est supprimé d'office. Ce qui a disparu d'un côté est signalé, et
//     c'est l'utilisateur qui tranche ;
//   - une absence n'a de sens que sur un jour entièrement lu. Une page à moitié
//     chargée ne doit pas passer pour un planning vidé ;
//   - une lecture vient d'une page web : elle est contrôlée champ par champ
//     avant d'entrer dans les données.
//
// Le lien entre une occurrence et son double est rangé dans l'élément, sous la
// date d'origine : `liens[origine][source] = { cle, vu, quand }`. `vu` est le
// dernier état connu de l'autre côté : c'est lui qui dit qui a changé.

import {
  TYPES, ajouterJours, numeroJour, dateValide, heureValide, occurrences, confirmer,
  deplacer, supprimerOccurrence,
} from './planning.js';

export const PROTOCOLE = 1;
export const SOURCES = {
  prevision: { nom: 'Prévision', miroir: false },
  // Un miroir : ce qui n'y est plus est barré, sans poser de question.
  pronote: { nom: 'Pronote', miroir: true },
};
// Assez pour les semaines qu'on ouvre d'avance ; le passé, lui, n'est pas repris.
const JOURS_ECHANGE = 60;
const LECTURE_MAX = 1000;

export const fenetreEchange = (jour) => ({ du: jour, au: ajouterJours(jour, JOURS_ECHANGE) });

const plier = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, ' ').trim();

/** Même intitulé, en tenant compte d'un titre coupé par l'affichage (« Fonctions … »). */
export function memeTitre(a, b) {
  const [x, y] = [plier(a), plier(b)];
  if (x === y) return x !== '';
  const coupe = (t) => /(…|\.\.\.)\s*$/.test(String(t));
  return (coupe(a) && x.length >= 3 && y.startsWith(x)) || (coupe(b) && y.length >= 3 && x.startsWith(y));
}

// --- Contrôle de ce qui arrive ------------------------------------------------------

const texte = (v, max) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');

function nettoyerElement(brut) {
  if (!brut || typeof brut !== 'object') return null;
  const titre = texte(brut.titre, 200);
  if (!titre || !dateValide(brut.date)) return null;
  const debut = heureValide(brut.debut) ? brut.debut : null;
  const duree = Number.isInteger(brut.duree) && brut.duree >= 5 && brut.duree <= 720 ? brut.duree : null;
  return {
    cle: texte(brut.cle, 300) || `${brut.date}|${debut || ''}|${plier(titre)}`,
    type: Object.hasOwn(TYPES, brut.type) ? brut.type : 'tache',
    titre, date: brut.date, debut, duree,
    // Absent veut dire « cette page ne le dit pas », ce qui n'est ni vide ni « non ».
    note: typeof brut.note === 'string' ? texte(brut.note, 400) : undefined,
    annule: typeof brut.annule === 'boolean' ? brut.annule : undefined,
    fait: brut.fait === true,
  };
}

/** Rend une lecture sûre : éléments valides, dans la fenêtre, sans doublon de clé. */
export function nettoyerLecture(brut, fenetre) {
  const dans = (d) => d >= fenetre.du && d <= fenetre.au;
  const vues = new Set();
  const elements = (Array.isArray(brut?.elements) ? brut.elements.slice(0, LECTURE_MAX) : [])
    .map(nettoyerElement)
    .filter((e) => e && dans(e.date) && !vues.has(e.cle) && vues.add(e.cle));
  const jours = [...new Set((Array.isArray(brut?.jours) ? brut.jours : []).filter((d) => dateValide(d) && dans(d)))];
  return { elements, jours };
}

// --- Liens -----------------------------------------------------------------------------

const CHAMPS = ['titre', 'date', 'debut', 'duree', 'note', 'annule'];
const empreinte = (lu) => Object.fromEntries(CHAMPS.filter((c) => lu[c] !== undefined).map((c) => [c, lu[c]]));

const lienDe = (o, source) => o.element.liens?.[o.origine]?.[source] || null;

function lier(element, origine, source, valeur) {
  element.liens = { ...(element.liens || {}) };
  element.liens[origine] = { ...(element.liens[origine] || {}), [source]: valeur };
}

/** Applique à une occurrence ce qui a changé de l'autre côté depuis la dernière fois. */
function appliquer(o, lu, vu, quand) {
  const change = CHAMPS.filter((c) => lu[c] !== undefined && lu[c] !== (vu ? vu[c] : undefined) && lu[c] !== (o[c] ?? o.element[c])
    // Un titre que le site affiche coupé n'est pas un titre changé.
    && !(c === 'titre' && memeTitre(lu.titre, o.titre)));
  if (!change.length) return false;
  const { element, origine } = o;
  if (element.repetition) {
    deplacer(element, origine, { date: lu.date, debut: lu.debut, duree: lu.duree || undefined }, quand);
    if (change.includes('titre')) element.exceptions[origine].titre = lu.titre;
    if (change.includes('annule')) element.exceptions[origine].annule = lu.annule;
    return true;
  }
  const liens = element.liens?.[origine];
  if (change.includes('date') || change.includes('debut') || change.includes('duree')) {
    deplacer(element, origine, { date: lu.date, debut: lu.debut, duree: lu.duree || undefined }, quand);
    // Le lien d'un élément ponctuel est rangé sous sa date : il la suit.
    if (liens && element.date !== origine) element.liens = { [element.date]: liens };
  }
  for (const c of ['titre', 'note', 'annule']) if (change.includes(c)) element[c] = lu[c];
  element.maj = quand;
  return true;
}

/**
 * Fait entrer une lecture dans le planning, qu'il modifie sur place.
 * Rend le compte de ce qui s'est passé.
 */
export function integrer({ planning, source, lecture, fenetre, quand, nouvelId }) {
  const bilan = { ajoutes: 0, modifies: 0, lies: 0, confirmes: 0, disparus: 0, douteuse: false };
  const presentes = occurrences(planning.elements, fenetre.du, fenetre.au);
  const parCle = new Map();
  for (const o of presentes) { const l = lienDe(o, source); if (l) parCle.set(l.cle, o); }
  const retires = new Set((planning.retires || []).flatMap((r) => Object.values(r.liens || {}).map((l) => l[source]?.cle).filter(Boolean)));

  const couverts = new Set(lecture.jours);
  const lues = new Set(lecture.elements.map((e) => e.cle));
  const manquantes = [...parCle.values()].filter((o) => couverts.has(lienDe(o, source).vu.date) && !lues.has(lienDe(o, source).cle));
  // Tout a disparu d'un coup : la page n'a sans doute pas fini de charger.
  if (!lecture.elements.length && manquantes.length >= 2) return { ...bilan, douteuse: true };

  const prises = new Set();
  const rattacher = (o, lu) => {
    prises.add(o.cle);
    const vu = lienDe(o, source)?.vu;
    if (appliquer(o, lu, vu, quand)) bilan.modifies += 1;
    const origine = o.element.repetition ? o.origine : o.element.date;
    lier(o.element, origine, source, { cle: lu.cle, vu: empreinte(lu), quand });
    if (lu.fait && !o.element.faits?.[origine] && TYPES[o.element.type].aConfirmer) { confirmer(o.element, origine, true, quand); bilan.confirmes += 1; }
  };

  const restes = [];
  for (const lu of lecture.elements) {
    const o = parCle.get(lu.cle);
    if (o) rattacher(o, lu);
    else if (!retires.has(lu.cle)) restes.push(lu);
  }

  const nouveaux = [];
  for (const lu of restes) {
    // Le double qui n'a pas encore de lien : écrit à la main des deux côtés, ou
    // déjà lu sur l'autre site.
    const jumeau = presentes.find((o) => !prises.has(o.cle) && !lienDe(o, source)
      && o.date === lu.date && (o.debut || null) === lu.debut && memeTitre(o.titre, lu.titre));
    if (jumeau) { rattacher(jumeau, lu); bilan.lies += 1; } else nouveaux.push(lu);
  }

  // Une clé disparue et une clé nouvelle au même intitulé : c'est un déplacement,
  // à condition qu'il n'y ait aucune ambiguïté.
  const absentes = manquantes.filter((o) => !prises.has(o.cle));
  for (const lu of [...nouveaux]) {
    const candidats = absentes.filter((o) => !prises.has(o.cle) && memeTitre(o.titre, lu.titre));
    const rivaux = nouveaux.filter((n) => memeTitre(n.titre, lu.titre));
    if (candidats.length === 1 && rivaux.length === 1) { rattacher(candidats[0], lu); nouveaux.splice(nouveaux.indexOf(lu), 1); }
  }

  for (const lu of nouveaux) {
    const element = {
      id: nouvelId(), type: lu.type, titre: lu.titre, date: lu.date, debut: lu.debut, duree: lu.duree, note: lu.note || '',
      annule: lu.annule === true, repetition: null, notion: null, seance: null, source,
      exceptions: {}, faits: {}, cree: quand, maj: quand,
    };
    lier(element, lu.date, source, { cle: lu.cle, vu: empreinte(lu), quand });
    if (lu.fait && TYPES[lu.type].aConfirmer) element.faits[lu.date] = quand;
    planning.elements.push(element);
    bilan.ajoutes += 1;
  }

  for (const o of absentes) {
    if (prises.has(o.cle)) continue;
    const l = lienDe(o, source);
    if (o.element.source === source && SOURCES[source].miroir) {
      if (!o.annule) { o.element.annule = true; o.element.maj = quand; bilan.modifies += 1; }
    } else if (!l.disparu && !l.garde) {
      lier(o.element, o.origine, source, { ...l, disparu: quand });
      bilan.disparus += 1;
    }
  }

  // Ce qui a été retiré ici et n'est plus là-bas non plus, ou dont le jour est
  // passé : l'affaire est close.
  planning.retires = (planning.retires || []).filter((r) => !Object.values(r.liens || {}).every((l) => {
    const vu = l[source];
    return vu ? vu.vu.date < fenetre.du || (couverts.has(vu.vu.date) && !lues.has(vu.cle)) : !Object.keys(l).length;
  }));
  return bilan;
}

// --- Disparitions ---------------------------------------------------------------------------

/** Disparus du site, encore dans Polya : la question à poser. */
export function disparus(planning, depuis) {
  const sortie = [];
  for (const element of planning.elements) {
    for (const [origine, liens] of Object.entries(element.liens || {})) {
      if (numeroJour(origine) < numeroJour(depuis)) continue;
      for (const [source, l] of Object.entries(liens)) if (l.disparu) sortie.push({ element, origine, source, titre: element.titre, date: element.repetition ? origine : element.date });
    }
  }
  return sortie;
}

/** La réponse : garder dans Polya (on n'en reparle plus), ou supprimer ici aussi. */
export function trancherDisparu(planning, { element, origine, source }, garder, quand) {
  if (garder) {
    const { disparu, ...l } = element.liens[origine][source];
    lier(element, origine, source, { ...l, garde: true });
    element.maj = quand;
  } else if (element.repetition) supprimerOccurrence(element, origine, quand);
  else planning.elements = planning.elements.filter((e) => e.id !== element.id);
}
