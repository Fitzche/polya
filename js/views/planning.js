// Planning : la semaine, et à côté la liste de révision.
//
// Rien n'est proposé d'avance : les notions sont celles que l'utilisateur
// écrit, avec le nombre de séances qu'il juge nécessaire (« 3*1h + 2h »). Une
// séance se glisse sur la grille, ou se place par un formulaire — le glisser
// n'existe pas au doigt. Surlignée quand elle est prévue, barrée quand elle est
// passée **et** confirmée ; ces états se lisent dans le planning (voir
// `components/planning.js`). Une séance faite sans avoir été prévue se coche
// directement dans la liste, et n'entre pas dans le planning.

import { el, clear, modal, toast, uid, todayISO, pad2, confirmDialog, formatDate, relativeDays } from '../ui.js';
import { S, save, subscribe, emit } from '../state.js';
import { icone } from '../icones.js';
import {
  TYPES, lireSeances, ecrireSeances, ecrireDuree, ajusterSeances, ajouterJours, lundiDe, jourSemaine,
  dateValide, heureDe, minutesDe, occurrences, etatOccurrence, aConfirmer, confirmer, deplacer, supprimerOccurrence,
  erreurElement, etatSeances, etatNotion, marquerSeance, disposer,
} from '../components/planning.js';
import { SOURCES, disparus, trancherDisparu } from '../components/echange.js';
import { ZONES, periodesVacances, vacancesLe } from '../components/vacances.js';

const HAUTEUR_HEURE = 46;
const PAS = 15;
const JOURS = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];

// La semaine regardée survit à un aller-retour vers un autre écran.
let semaine = null;

export function maintenant() {
  const d = new Date();
  return { date: todayISO(d), heure: `${pad2(d.getHours())}:${pad2(d.getMinutes())}` };
}

/** La collection, toujours complète. Complétée sur place : d'autres en gardent une référence. */
export function donneesPlanning() {
  if (!S.data.planning || typeof S.data.planning !== 'object') S.data.planning = {};
  const p = S.data.planning;
  for (const cle of ['elements', 'notions', 'retires', 'vacances']) if (!Array.isArray(p[cle])) p[cle] = [];
  return p;
}

// Après un échange entre appareils, la collection entière est remplacée : une
// référence prise avant ne serait plus enregistrée. On repasse donc toujours par
// l'identifiant au moment d'écrire.
const actuel = (element) => donneesPlanning().elements.find((e) => e.id === element.id) || element;

/** Enregistre, et prévient la pastille de la barre latérale. */
function enregistrerPlanning() {
  save('planning');
  emit('planning');
}

/** Retire un élément, en gardant trace de ceux qui existent aussi ailleurs. */
export function retirerElement(element) {
  const p = donneesPlanning();
  p.elements = p.elements.filter((e) => e.id !== element.id);
  if (element.liens) p.retires.push({ id: element.id, titre: element.titre, liens: element.liens, quand: new Date().toISOString() });
}

export const nombreAConfirmer = () => aConfirmer(donneesPlanning().elements, maintenant()).length;

const heureLisible = (h) => `${Number(h.slice(0, 2))} h${h.slice(3) === '00' ? '' : ` ${h.slice(3)}`}`;
const jourLong = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });

function titreSemaine(lundi) {
  const [a, b] = [new Date(`${lundi}T12:00:00`), new Date(`${ajouterJours(lundi, 6)}T12:00:00`)];
  const memeMois = a.getMonth() === b.getMonth();
  const debut = a.toLocaleDateString('fr-FR', memeMois ? { day: 'numeric' } : { day: 'numeric', month: 'short' });
  return `${debut} – ${b.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })}`;
}

const champ = (libelle, controle, aide = null) => el('label', { class: 'field' }, el('span', {}, libelle), controle, aide);
// Un groupe de boutons ne va pas dans un `label` : cliquer sur son intitulé
// appuierait sur le premier bouton.
const groupe = (libelle, controle) => el('div', { class: 'pl-groupe' }, el('span', {}, libelle), controle);

const saisie = (type, valeur, attributs = {}) => {
  const n = el('input', { type, ...attributs });
  n.value = valeur ?? '';
  return n;
};

function pastilles(choix, valeur, surChoix) {
  const hote = el('div', { class: 'pill-row', role: 'group' });
  const peindre = () => {
    clear(hote);
    for (const [v, libelle] of choix) {
      hote.append(el('button', {
        type: 'button', class: `pill ${v === valeur ? 'on' : ''}`, 'aria-pressed': String(v === valeur),
        onClick: () => { valeur = v; peindre(); surChoix(v); },
      }, libelle));
    }
  };
  peindre();
  return hote;
}

// --- Formulaire d'un élément ---------------------------------------------------

/**
 * Crée ou modifie un élément. `o` est l'occurrence ouverte (modification), et
 * `defaut` les valeurs de départ (création).
 */
function formulaire({ o = null, defaut = {}, apres }) {
  const existant = o?.element || null;
  // Une occurrence d'une série se modifie seule, ou avec toute la série.
  let portee = o?.periodique ? 'une' : 'tout';
  const depart = o
    ? { type: o.type, titre: o.titre, date: o.date, debut: o.debut, duree: o.duree, note: existant.note, repetition: existant.repetition }
    : { type: 'revision', titre: '', date: todayISO(), debut: null, duree: 60, note: '', repetition: null, ...defaut };
  let type = depart.type;

  const titre = saisie('text', depart.titre, { placeholder: 'Ex. : exercices sur les suites', maxlength: '200' });
  const date = saisie('date', depart.date);
  const debut = saisie('time', depart.debut || '', { step: '300' });
  const duree = saisie('text', ecrireDuree(depart.duree || 60), { placeholder: '1h30' });
  const note = el('textarea', { rows: '2', placeholder: 'Facultatif' });
  note.value = depart.note || '';

  const r = depart.repetition;
  const rythme = el('select', {}, [
    ['', 'Une seule fois'], ['jour:1', 'Tous les jours'], ['semaine:1', 'Toutes les semaines'],
    ['semaine:2', 'Une semaine sur deux'], ['mois:1', 'Tous les mois'],
  ].map(([v, t]) => el('option', { value: v }, t)));
  const rythmeInitial = r ? `${r.frequence}:${r.intervalle || 1}` : '';
  // Un rythme venu d'ailleurs (tous les trois jours…) n'est pas dans la liste :
  // on l'y ajoute plutôt que de le remplacer en silence.
  if (rythmeInitial && ![...rythme.options].some((x) => x.value === rythmeInitial)) {
    rythme.append(el('option', { value: rythmeInitial }, `Tous les ${r.intervalle} ${r.frequence === 'mois' ? 'mois' : `${r.frequence}s`}`));
  }
  rythme.value = rythmeInitial;
  const jours = new Set(r?.jours?.length ? r.jours : [jourSemaine(depart.date)]);
  let joursTouches = !!r?.jours?.length;
  const choixJours = el('div', { class: 'pill-row' });
  const peindreJours = () => {
    clear(choixJours);
    JOURS.forEach((nom, i) => choixJours.append(el('button', {
      type: 'button', class: `pill ${jours.has(i + 1) ? 'on' : ''}`, 'aria-pressed': String(jours.has(i + 1)),
      onClick: () => { joursTouches = true; if (jours.has(i + 1)) jours.delete(i + 1); else jours.add(i + 1); peindreJours(); },
    }, nom)));
  };
  peindreJours();
  const fin = saisie('date', r?.fin || '');
  const ligneJours = groupe('Quels jours', choixJours);
  const ligneFin = champ('Jusqu\'au (facultatif)', fin);
  const aussiVacances = el('input', { type: 'checkbox', checked: existant?.vacances ? true : null });
  const ligneVacances = el('label', { class: 'banc-case' }, aussiVacances, ' Aussi pendant les vacances scolaires');
  const blocRythme = el('div', {}, champ('Répétition', rythme), ligneJours, ligneFin, ligneVacances);
  const libelleDate = el('span', {}, 'Date');
  const alerte = el('div', { class: 'pl-alerte', role: 'alert' });

  const accorder = () => {
    blocRythme.hidden = portee === 'une';
    libelleDate.textContent = portee === 'tout' && rythme.value ? 'À partir du' : 'Date';
    ligneJours.hidden = !rythme.value.startsWith('semaine');
    ligneFin.hidden = !rythme.value;
    // Une révision ou une tâche répétée se poursuit pendant les vacances ; un cours, non.
    ligneVacances.hidden = !rythme.value || type !== 'cours';
  };
  rythme.addEventListener('change', accorder);
  date.addEventListener('change', () => {
    if (joursTouches || !date.value) return;
    jours.clear(); jours.add(jourSemaine(date.value)); peindreJours();
  });
  accorder();

  const enregistrer = () => {
    const lue = lireSeances(duree.value);
    const valeurs = {
      type, titre: titre.value.trim(), date: date.value, debut: debut.value || null,
      duree: lue.durees.length === 1 ? lue.durees[0] : null, note: note.value.trim(),
      vacances: type === 'cours' && !!rythme.value && aussiVacances.checked,
    };
    const [frequence, intervalle] = rythme.value.split(':');
    valeurs.repetition = rythme.value
      ? { frequence, intervalle: Number(intervalle), jours: frequence === 'semaine' ? [...jours].sort() : null, fin: fin.value || null }
      : null;
    const probleme = lue.durees.length !== 1 ? 'La durée s\'écrit par exemple 1h, 1h30 ou 45min.' : erreurElement(valeurs);
    if (probleme) { alerte.textContent = probleme; return true; }

    const cible = existant && actuel(existant);
    if (!cible) {
      donneesPlanning().elements.push({
        id: uid('pl'), ...valeurs, notion: defaut.notion || null, seance: defaut.seance || null,
        source: 'polya', exceptions: {}, faits: {}, cree: new Date().toISOString(), maj: new Date().toISOString(),
      });
    } else if (portee === 'une') {
      deplacer(cible, o.origine, { date: valeurs.date, debut: valeurs.debut, duree: valeurs.duree });
      cible.exceptions[o.origine].titre = valeurs.titre;
    } else {
      // Changer la date d'un élément ponctuel doit emporter sa confirmation.
      if (!cible.repetition && !valeurs.repetition) deplacer(cible, o.origine, { date: valeurs.date });
      Object.assign(cible, valeurs, { maj: new Date().toISOString() });
    }
    enregistrerPlanning();
    apres(valeurs.date);
    return false;
  };

  const corps = el('form', { onSubmit: (e) => { e.preventDefault(); if (!enregistrer()) fenetre.close(); } },
    o?.periodique ? groupe('Modifier', pastilles([['une', 'Cette fois seulement'], ['tout', 'Toute la série']], portee, (v) => {
      portee = v;
      date.value = v === 'tout' ? existant.date : o.date;
      titre.value = v === 'tout' ? existant.titre : o.titre;
      debut.value = (v === 'tout' ? existant.debut : o.debut) || '';
      duree.value = ecrireDuree((v === 'tout' ? existant.duree : o.duree) || 60);
      accorder();
    })) : null,
    groupe('Type', pastilles(Object.entries(TYPES).map(([v, t]) => [v, t.nom]), type, (v) => { type = v; accorder(); })),
    champ('Titre', titre),
    el('div', { class: 'pl-trois' },
      el('label', { class: 'field' }, libelleDate, date), champ('Heure (facultatif)', debut), champ('Durée', duree)),
    blocRythme,
    champ('Note', note), alerte,
    el('button', { type: 'submit', hidden: true }));

  const actions = [{ label: 'Annuler' }, { label: existant ? 'Enregistrer' : 'Ajouter', class: 'btn-primary', onClick: enregistrer }];
  if (existant) {
    actions.unshift({ label: 'Supprimer', class: 'btn-danger', onClick: () => { supprimer(o, portee, apres); return true; } });
    if (TYPES[o.type].aConfirmer) {
      actions.unshift({
        label: o.fait ? 'Annuler la confirmation' : 'C\'est fait',
        onClick: () => { basculerFait(o); apres(null); },
      });
    }
  }
  const fenetre = modal(existant ? 'Modifier' : 'Ajouter au planning', corps, { actions });
  // Après `modal`, qui donne le focus au premier bouton.
  setTimeout(() => titre.focus(), 45);
  return fenetre;
}

function basculerFait(o) {
  confirmer(actuel(o.element), o.origine, !o.fait);
  enregistrerPlanning();
  if (!o.fait) toast(`« ${o.titre} » : c'est fait.`);
}

// Une séance placée se confirme dans le planning ; les autres portent leur coche.
function basculerSeance(notion, { seance, etat, occurrence }) {
  if (occurrence) { basculerFait(occurrence); return; }
  const cible = donneesPlanning().notions.find((n) => n.id === notion.id) || notion;
  if (!marquerSeance(cible, seance.id, etat !== 'faite')) return;
  enregistrerPlanning();
  if (etat !== 'faite') toast(`« ${notion.titre} » : ${ecrireDuree(seance.duree)}, c'est fait.`);
}

async function supprimer(o, portee, apres) {
  const seule = o.periodique && portee === 'une';
  const message = seule ? `Retirer « ${o.titre} » du ${formatDate(o.date)} ? Les autres fois restent.`
    : o.periodique ? `Retirer toute la série « ${o.titre} », confirmations passées comprises ?`
      : o.element.seance ? `Retirer « ${o.titre} » du planning ? La séance redevient à placer dans ta liste.`
        : `Retirer « ${o.titre} » du planning ?`;
  if (!await confirmDialog('Supprimer', message, { danger: true })) return;
  if (seule) supprimerOccurrence(actuel(o.element), o.origine);
  else retirerElement(actuel(o.element));
  enregistrerPlanning();
  apres(null);
}

// --- Formulaire d'une notion ------------------------------------------------------

function formulaireNotion(notion, apres) {
  const titre = saisie('text', notion?.titre || '', { placeholder: 'Ex. : suites numériques', maxlength: '200' });
  const seances = saisie('text', ecrireSeances((notion?.seances || []).map((s) => s.duree)), { placeholder: '3*1h + 2h' });
  const apercu = el('div', { class: 'faint pl-apercu' });
  const relire = () => {
    const { durees, erreur } = lireSeances(seances.value);
    apercu.classList.toggle('pl-alerte', !!erreur);
    if (erreur) apercu.textContent = erreur;
    else if (!durees.length) apercu.textContent = '3*1h + 2h signifie trois séances de 1 h et une de 2 h.';
    else apercu.textContent = `${durees.length} séance${durees.length > 1 ? 's' : ''}, ${ecrireDuree(durees.reduce((a, b) => a + b, 0))} au total.`;
  };
  seances.addEventListener('input', relire);
  relire();

  const enregistrer = () => {
    const { durees, erreur } = lireSeances(seances.value);
    if (!titre.value.trim()) { toast('Donne un nom à la notion.', 'error'); titre.focus(); return true; }
    if (erreur) { seances.focus(); return true; }
    const p = donneesPlanning();
    const cible = (notion && p.notions.find((n) => n.id === notion.id)) || notion || { id: uid('no'), seances: [], cree: new Date().toISOString() };
    const placees = new Set(p.elements.filter((e) => e.notion === cible.id).map((e) => e.seance));
    const suite = ajusterSeances(cible.seances, durees, (s) => placees.has(s.id) || !!s.faite, () => uid('se'));
    cible.titre = titre.value.trim();
    cible.seances = suite.seances;
    cible.maj = new Date().toISOString();
    if (!notion) p.notions.push(cible);
    enregistrerPlanning();
    if (suite.conservees) toast(`${suite.conservees} séance(s) déjà faites ou placées ont été gardées. Décoche-les, ou retire-les du planning, pour les enlever.`, 'warn', 6000);
    apres();
    return false;
  };

  const actions = [{ label: 'Annuler' }, { label: notion ? 'Enregistrer' : 'Ajouter', class: 'btn-primary', onClick: enregistrer }];
  if (notion) actions.unshift({ label: 'Supprimer', class: 'btn-danger', onClick: () => { supprimerNotion(notion, apres); return true; } });
  const fenetre = modal(notion ? 'Modifier la notion' : 'Nouvelle notion',
    el('form', { onSubmit: (e) => { e.preventDefault(); if (!enregistrer()) fenetre.close(); } },
      champ('Notion', titre), champ('Séances nécessaires', seances, apercu),
      el('button', { type: 'submit', hidden: true })), { actions, width: '460px' });
}

async function supprimerNotion(notion, apres) {
  const p = donneesPlanning();
  const attente = p.elements.filter((e) => e.notion === notion.id && !Object.keys(e.faits || {}).length);
  const suite = attente.length ? ` Ses ${attente.length} séance(s) non faites quittent aussi le planning ; celles déjà faites y restent.` : '';
  if (!await confirmDialog('Supprimer la notion', `Retirer « ${notion.titre} » de ta liste ?${suite}`, { danger: true })) return;
  for (const e of attente) retirerElement(e);
  const suivant = donneesPlanning();
  suivant.notions = suivant.notions.filter((n) => n.id !== notion.id);
  enregistrerPlanning();
  apres();
}

// --- Vacances ---------------------------------------------------------------------

const nomVacances = (v) => (v.id ? v.nom : `Vacances ${{ Toussaint: 'de la Toussaint', Noël: 'de Noël', Hiver: 'd\'hiver', Printemps: 'de printemps', Été: 'd\'été' }[v.nom]}`);

function formulaireVacances(apres) {
  const corps = el('div', {});
  const nom = saisie('text', '', { placeholder: 'Ex. : semaine de stage', maxlength: '80', 'aria-label': 'Nom de la période' });
  const [du, au] = [saisie('date', '', { 'aria-label': 'Premier jour' }), saisie('date', '', { 'aria-label': 'Dernier jour' })];
  const alerte = el('div', { class: 'pl-alerte', role: 'alert' });
  const changer = () => { enregistrerPlanning(); apres(); peindre(); };
  const ajouter = () => {
    if (!dateValide(du.value) || !dateValide(au.value) || au.value < du.value) { alerte.textContent = 'Indique le premier et le dernier jour, dans cet ordre.'; return; }
    donneesPlanning().vacances.push({ id: uid('va'), nom: nom.value.trim() || 'Sans cours', du: du.value, au: au.value });
    nom.value = ''; du.value = ''; au.value = ''; alerte.textContent = '';
    changer();
  };
  function peindre() {
    const p = donneesPlanning();
    const suite = periodesVacances(p).filter((v) => v.au >= todayISO()).slice(0, 8);
    clear(corps);
    corps.append(...[
      el('p', { class: 'muted' }, 'Pendant ces périodes, les cours de Pronote et les cours répétés chaque semaine ne s\'affichent pas.'),
      groupe('Ta zone', pastilles([['', 'Je ne sais pas'], ...Object.keys(ZONES).map((z) => [z, z])], p.zone || '', (z) => { p.zone = z || null; changer(); })),
      el('p', { class: 'faint' }, p.zone ? ZONES[p.zone] + '.' : 'Sans zone, les vacances d\'hiver et de printemps ne sont pas prises en compte.'),
      ...suite.map((v) => el('div', { class: 'pl-attente-ligne' },
        el('span', { class: 'grow' }, nomVacances(v), el('span', { class: 'faint' }, ` du ${formatDate(v.du, { withYear: false })} au ${formatDate(v.au)}`)),
        v.id ? el('button', { class: 'btn btn-small', 'aria-label': `Retirer ${v.nom}`, onClick: () => { const q = donneesPlanning(); q.vacances = q.vacances.filter((x) => x.id !== v.id); changer(); } }, 'Retirer') : null)),
      el('div', { class: 'pl-trois' }, champ('Autre période sans cours', nom), champ('Du', du), champ('Au', au)), alerte,
      el('button', { class: 'btn btn-small', type: 'button', onClick: ajouter }, 'Ajouter cette période'),
    ].filter(Boolean));
  }
  peindre();
  modal('Vacances', corps, { actions: [{ label: 'Fermer', class: 'btn-primary' }], width: '560px' });
}

// --- Écran ---------------------------------------------------------------------------

export default function planning({ host, param, setCrumbs }) {
  setCrumbs([{ label: 'Planning' }]);
  let p = donneesPlanning();
  if (param && /^\d{4}-\d{2}-\d{2}$/.test(param)) semaine = lundiDe(param);
  if (!semaine) semaine = lundiDe(todayISO());

  const zone = el('div', { class: 'pl-ecran' });
  host.append(zone);
  const etroit = window.matchMedia('(max-width: 820px)');
  let defilement = null;
  let fenetreGrille = null;
  let glisse = null;
  let vacances = [];

  // Après une écriture : on repeint, et on suit l'élément s'il a changé de semaine.
  const apres = (date) => { if (date) semaine = lundiDe(date); peindre(); };
  const ouvrir = (o) => formulaire({ o, apres });
  const creer = (defaut) => formulaire({ defaut, apres });
  const placer = (notion, seance, ou = {}) => creer({
    type: 'revision', titre: notion.titre, duree: seance.duree, notion: notion.id, seance: seance.id, ...ou,
  });

  const classes = (o, instant) => {
    const etat = etatOccurrence(o, instant);
    return `pl-${o.type} ${etat === 'faite' ? 'faite' : etat === 'annulee' ? 'annulee' : ''} `
      + `${etat === 'passee' && TYPES[o.type].aConfirmer ? 'attend' : ''}`;
  };

  const coche = (o) => (TYPES[o.type].aConfirmer ? el('button', {
    type: 'button', class: `pl-coche ${o.fait ? 'on' : ''}`, 'aria-pressed': String(!!o.fait),
    title: o.fait ? 'Annuler la confirmation' : 'Marquer comme fait', 'aria-label': `${o.fait ? 'Annuler la confirmation de' : 'Marquer comme fait :'} ${o.titre}`,
    onClick: (e) => { e.stopPropagation(); basculerFait(o); peindre(); },
  }) : null);

  const bloc = (o, instant, style = null) => el('div', {
    class: `pl-bloc ${classes(o, instant)}`, style: style || {}, tabindex: '0', role: 'button', draggable: 'true',
    title: `${TYPES[o.type].nom} — ${o.titre}${o.debut ? `\n${heureLisible(o.debut)}, ${ecrireDuree(o.duree || 0)}` : ''}${o.element.note ? `\n${o.element.note}` : ''}`,
    onClick: (e) => { e.stopPropagation(); ouvrir(o); },
    onKeydown: (e) => { if (e.key === 'Enter' && e.target === e.currentTarget) { e.preventDefault(); ouvrir(o); } },
    onDragstart: (e) => {
      const saisi = e.currentTarget.getBoundingClientRect();
      glisse = { o, decalage: o.debut ? ((e.clientY - saisi.top) / HAUTEUR_HEURE) * 60 : 0 };
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', o.titre);
    },
    onDragend: () => { glisse = null; },
  },
  coche(o),
  el('div', { class: 'pl-texte' },
    o.debut ? el('span', { class: 'pl-heure' }, heureLisible(o.debut)) : null,
    el('span', { class: 'pl-titre' }, o.titre)));

  // Dépose une occurrence ou une séance à placer sur un jour, avec ou sans heure.
  const deposer = (date, debut) => {
    const g = glisse;
    glisse = null;
    if (!g) return;
    if (g.seance) { placer(g.notion, g.seance, { date, debut }); return; }
    const element = actuel(g.o.element);
    deplacer(element, g.o.origine, { date, debut });
    if (!element.duree) element.duree = 60;
    enregistrerPlanning();
    peindre();
  };

  function grille(instant) {
    const jours = Array.from({ length: 7 }, (_, i) => ajouterJours(semaine, i));
    const toutes = occurrences(p.elements, jours[0], jours[6], vacances);
    const corps = el('div', { class: 'pl-corps', style: { height: `${24 * HAUTEUR_HEURE}px` } },
      el('div', { class: 'pl-heures' }, Array.from({ length: 23 }, (_, i) => el('span', { style: { top: `${(i + 1) * HAUTEUR_HEURE}px` } }, `${i + 1} h`))));
    for (const jour of jours) {
      const colonne = el('div', { class: `pl-colonne ${jour === instant.date ? 'aujourdhui' : ''} ${vacancesLe(jour, vacances) ? 'vacances' : ''}` });
      const repere = el('div', { class: 'pl-repere', hidden: true });
      const heureA = (y, pas) => Math.max(0, Math.min(1440 - pas, Math.round(((y - colonne.getBoundingClientRect().top) / HAUTEUR_HEURE) * 60 / pas) * pas));
      colonne.addEventListener('click', (e) => { if (e.target === colonne) creer({ date: jour, debut: heureDe(Math.max(0, heureA(e.clientY - HAUTEUR_HEURE / 4, 30))) }); });
      colonne.addEventListener('dragover', (e) => {
        if (!glisse) return;
        e.preventDefault();
        const m = heureA(e.clientY - ((glisse.decalage || 0) / 60) * HAUTEUR_HEURE, PAS);
        repere.hidden = false;
        repere.style.top = `${(m / 60) * HAUTEUR_HEURE}px`;
        repere.textContent = heureLisible(heureDe(m));
      });
      colonne.addEventListener('dragleave', (e) => { if (!colonne.contains(e.relatedTarget)) repere.hidden = true; });
      colonne.addEventListener('drop', (e) => {
        e.preventDefault();
        deposer(jour, heureDe(heureA(e.clientY - ((glisse?.decalage || 0) / 60) * HAUTEUR_HEURE, PAS)));
      });
      for (const place of disposer(toutes.filter((o) => o.date === jour))) {
        const haut = (place.debut / 60) * HAUTEUR_HEURE;
        const hauteur = Math.max(20, ((Math.min(place.fin, 1440) - place.debut) / 60) * HAUTEUR_HEURE - 2);
        const b = bloc(place.occurrence, instant, {
          top: `${haut}px`, height: `${hauteur}px`,
          left: `calc(${(place.colonne / place.colonnes) * 100}% + 2px)`, width: `calc(${100 / place.colonnes}% - 4px)`,
        });
        if (hauteur < 36) b.classList.add('court');
        colonne.append(b);
      }
      if (jour === instant.date) colonne.append(el('div', { class: 'pl-maintenant', style: { top: `${(minutesDe(instant.heure) / 60) * HAUTEUR_HEURE}px` } }));
      colonne.append(repere);
      corps.append(colonne);
    }

    const entete = el('div', { class: 'pl-entete' }, el('span', {}), jours.map((jour, i) => el('div', { class: `pl-jour ${jour === instant.date ? 'aujourdhui' : ''}` },
      el('span', {}, JOURS[i]), el('strong', {}, String(Number(jour.slice(8)))))));
    const sansHeure = el('div', { class: 'pl-sansheure' }, el('span', { class: 'faint' }, 'Jour'), jours.map((jour) => el('div', {
      class: 'pl-case', title: 'Ajouter sans heure précise',
      onClick: () => creer({ date: jour, type: 'tache' }),
      onDragover: (e) => { if (glisse) e.preventDefault(); },
      onDrop: (e) => { e.preventDefault(); deposer(jour, null); },
    }, toutes.filter((o) => o.date === jour && !o.debut).map((o) => bloc(o, instant)))));

    const fenetre = el('div', { class: 'pl-defile' }, corps);
    fenetre.addEventListener('scroll', () => { defilement = fenetre.scrollTop; });
    const cadre = el('div', { class: 'pl-grille' }, entete, sansHeure, fenetre);
    // On ouvre sur le matin, ou un peu avant l'heure qu'il est.
    const arrivee = jours.includes(instant.date) ? Math.max(0, minutesDe(instant.heure) / 60 - 2) : 7;
    fenetreGrille = { fenetre, y: defilement ?? Math.min(arrivee, 14) * HAUTEUR_HEURE };
    return cadre;
  }

  // Sur un écran étroit, sept colonnes seraient illisibles : la semaine se lit
  // de haut en bas.
  function parJour(instant) {
    const jours = Array.from({ length: 7 }, (_, i) => ajouterJours(semaine, i));
    const toutes = occurrences(p.elements, jours[0], jours[6], vacances);
    return el('div', { class: 'pl-liste' }, jours.map((jour) => el('section', { class: `pl-liste-jour ${jour === instant.date ? 'aujourdhui' : ''}` },
      el('div', { class: 'row' }, el('h3', { class: 'grow' }, jourLong(jour)),
        el('button', { class: 'btn btn-ghost btn-icone btn-small', 'aria-label': `Ajouter le ${jourLong(jour)}`, onClick: () => creer({ date: jour }) }, icone('plus', 16))),
      toutes.filter((o) => o.date === jour).map((o) => bloc(o, instant)))));
  }

  function attente(instant) {
    const liste = aConfirmer(p.elements, instant);
    if (!liste.length) return null;
    return el('details', { class: 'pl-attente', open: liste.length <= 3 },
      el('summary', {}, liste.length === 1 ? 'Une chose passée à confirmer' : `${liste.length} choses passées à confirmer`),
      liste.map((o) => el('div', { class: 'pl-attente-ligne' },
        el('span', { class: 'grow' }, o.titre, el('span', { class: 'faint' }, ` ${relativeDays(o.date)}`)),
        el('button', { class: 'btn btn-small btn-primary', onClick: () => { basculerFait(o); peindre(); } }, 'C\'est fait'),
        el('button', { class: 'btn btn-small', onClick: () => ouvrir(o) }, 'Replacer'))));
  }

  // Supprimé sur le site, encore ici : c'est à l'utilisateur de trancher.
  function questions(instant) {
    const liste = disparus(p, instant.date);
    if (!liste.length) return null;
    const repondre = (d, garder) => {
      trancherDisparu(donneesPlanning(), { ...d, element: actuel(d.element) }, garder, new Date().toISOString());
      enregistrerPlanning();
      peindre();
    };
    return el('div', { class: 'pl-attente' }, liste.map((d) => el('div', { class: 'pl-attente-ligne' },
      el('span', { class: 'grow' }, `« ${d.titre} » (${formatDate(d.date, { withYear: false })}) n'est plus dans ${SOURCES[d.source]?.nom || d.source}.`),
      el('button', { class: 'btn btn-small', onClick: () => repondre(d, true) }, 'Garder ici'),
      el('button', { class: 'btn btn-small btn-danger', onClick: () => repondre(d, false) }, 'Supprimer aussi'))));
  }

  const LIBELLES = { aplacer: 'à placer', prevue: 'prévue', aconfirmer: 'à confirmer', faite: 'faite' };

  // Une séance : une case pour dire qu'elle est faite, et sa durée, qui se
  // glisse sur le planning ou l'ouvre.
  function pastilleSeance(notion, ligne) {
    const { seance, etat, occurrence: o } = ligne;
    const faite = etat === 'faite';
    const duree = ecrireDuree(seance.duree);
    const cocher = () => {
      basculerSeance(notion, ligne);
      peindre();
      // L'écran vient d'être refait : au clavier, on reste sur la même case.
      zone.querySelector(`[data-seance="${CSS.escape(seance.id)}"]`)?.focus({ preventScroll: true });
    };
    let info = 'À placer : glisse-la sur le planning, ou clique';
    if (o) info = `${LIBELLES[etat]} — ${jourLong(o.date)}${o.debut ? `, ${heureLisible(o.debut)}` : ''}`;
    else if (faite) info = `Cochée le ${formatDate(todayISO(new Date(seance.faite)), { withYear: false })}, hors planning. Clique pour décocher`;
    return el('span', { class: `pl-seance ${etat}` },
      el('button', {
        type: 'button', class: `pl-coche ${faite ? 'on' : ''}`, 'aria-pressed': String(faite), 'data-seance': seance.id,
        title: faite ? 'Décocher' : o ? 'Marquer comme faite' : 'Déjà faite, sans la mettre dans le planning',
        'aria-label': `Séance de ${duree} faite, ${notion.titre}`, onClick: cocher,
      }),
      el('button', {
        type: 'button', class: 'pl-seance-duree', draggable: etat === 'aplacer' ? 'true' : null,
        title: info, 'aria-label': `Séance de ${duree}, ${LIBELLES[etat]}`,
        onClick: () => { if (o) { semaine = lundiDe(o.date); peindre(); ouvrir(o); } else if (faite) cocher(); else placer(notion, seance); },
        onDragstart: (e) => { glisse = { notion, seance }; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', notion.titre); },
        onDragend: () => { glisse = null; },
      }, duree));
  }

  function listeRevision(instant) {
    const lignes = p.notions.map((notion) => {
      const seances = etatSeances(notion, p.elements, instant);
      return { notion, seances, bilan: etatNotion(seances) };
    });
    // Les notions finies descendent en bas ; les autres gardent l'ordre choisi.
    lignes.sort((a, b) => Number(a.bilan.etat === 'faite') - Number(b.bilan.etat === 'faite'));

    return el('aside', { class: 'card pl-revision' },
      el('div', { class: 'card-title' }, el('h2', {}, 'Liste de révision'),
        el('button', { class: 'btn btn-small', onClick: () => formulaireNotion(null, peindre) }, icone('plus', 14), 'Notion')),
      lignes.length ? null : el('div', { class: 'pl-vide' },
        'Écris ici les notions que tu veux réviser, avec les séances nécessaires. Par exemple 3*1h + 2h : trois séances de 1 h et une de 2 h.'),
      lignes.map(({ notion, seances, bilan }) => el('div', { class: `pl-notion ${bilan.etat}` },
        el('div', { class: 'pl-notion-tete' },
          el('button', { type: 'button', class: 'pl-notion-titre', title: 'Modifier', onClick: () => formulaireNotion(notion, peindre) }, el('span', {}, notion.titre)),
          bilan.total ? el('span', { class: 'faint nowrap' }, `${bilan.faite}/${bilan.total}`) : null),
        el('div', { class: 'pl-seances' }, seances.map((ligne) => pastilleSeance(notion, ligne))))),
      lignes.length ? el('div', { class: 'faint pl-legende' },
        el('span', { class: 'pl-seance aplacer' }, 'à placer'), el('span', { class: 'pl-seance prevue' }, 'prévue'),
        el('span', { class: 'pl-seance aconfirmer' }, 'à confirmer'), el('span', { class: 'pl-seance faite' }, 'faite')) : null);
  }

  function peindre() {
    p = donneesPlanning();
    vacances = periodesVacances(p);
    fenetreGrille = null;
    const instant = maintenant();
    const conges = Array.from({ length: 7 }, (_, i) => vacancesLe(ajouterJours(semaine, i), vacances)).find(Boolean);
    const aller = (n) => { semaine = ajouterJours(semaine, 7 * n); peindre(); };
    // Tout est refait : sans cela, une longue liste remonterait en haut à chaque
    // coche, et à chaque minute.
    const vue = document.getElementById('view');
    const [yVue, yListe] = [vue?.scrollTop || 0, zone.querySelector('aside.pl-revision')?.scrollTop || 0];
    clear(zone);
    zone.append(
      el('div', { class: 'row pl-barre' },
        el('button', { class: 'btn btn-icone pl-prec', 'aria-label': 'Semaine précédente', onClick: () => aller(-1) }, icone('chevron', 16)),
        el('button', { class: 'btn', onClick: () => { semaine = lundiDe(todayISO()); defilement = null; peindre(); } }, 'Aujourd\'hui'),
        el('button', { class: 'btn btn-icone', 'aria-label': 'Semaine suivante', onClick: () => aller(1) }, icone('chevron', 16)),
        el('h1', { class: 'pl-semaine' }, titreSemaine(semaine)),
        conges ? el('span', { class: 'tag pl-conges' }, nomVacances(conges)) : null,
        el('span', { class: 'spacer' }),
        el('button', { class: 'btn', onClick: () => formulaireVacances(peindre) }, 'Vacances'),
        el('button', { class: 'btn btn-primary', onClick: () => creer({ date: semaine <= instant.date && instant.date <= ajouterJours(semaine, 6) ? instant.date : semaine }) }, icone('plus', 16), 'Ajouter')),
      el('div', { class: 'pl-colonnes' },
        el('div', { class: 'pl-principal' }, questions(instant) || '', attente(instant) || '', etroit.matches ? parJour(instant) : grille(instant)),
        listeRevision(instant)));
    // Une fois dans la page seulement : avant, il n'y a rien à faire défiler.
    if (fenetreGrille) fenetreGrille.fenetre.scrollTop = fenetreGrille.y;
    if (yListe) zone.querySelector('aside.pl-revision').scrollTop = yListe;
    if (yVue) vue.scrollTop = yVue;
  }

  peindre();

  // L'heure avance, et une synchronisation peut apporter des éléments : on
  // repeint, sauf pendant un glisser. Tout s'arrête avec l'écran.
  const vivant = () => zone.isConnected;
  const horloge = setInterval(() => { if (!vivant()) nettoyer(); else if (!glisse) peindre(); }, 60000);
  const surChangement = () => { if (vivant()) peindre(); };
  const desabonner = subscribe((raison) => { if (!vivant()) nettoyer(); else if (raison === 'donnees:planning' || raison === 'synchro') peindre(); });
  etroit.addEventListener('change', surChangement);
  function nettoyer() { clearInterval(horloge); desabonner(); etroit.removeEventListener('change', surChangement); }
}
