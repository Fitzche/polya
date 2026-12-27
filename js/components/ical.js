// Lecteur d'agenda iCalendar (.ics), pour l'export officiel de Pronote.
//
// Pronote propose lui-même cet export pour alimenter un agenda personnel : on
// passe par là plutôt que par la lecture de ses pages, que ses conditions
// d'utilisation n'autorisent pas clairement.
//
// On n'en garde que la matière, l'horaire et la mention « annulé » ou « absent ».
// Le nom du professeur et la salle, présents dans le fichier, sont laissés de côté.

import { ajouterJours, lundiDe } from './planning.js';

const JOURS_AGENDA = 28;
export const fenetreAgenda = (jour) => ({ du: jour, au: ajouterJours(jour, JOURS_AGENDA) });

const ANNULE = /annul|absen|supprim/i;
const STATUT = /annul|absen|supprim|d[ée]plac|modifi|changement|exceptionnel|remplac|report[ée]/i;
const net = (t) => String(t || '').replace(/\s+/g, ' ').trim();
const deux = (n) => String(n).padStart(2, '0');

// « MATHÉMATIQUES » se lit mieux « Mathématiques ». Les sigles courts et les
// mots portant un chiffre (LV1, 3A) gardent leur forme.
function casse(t) {
  if (t !== t.toUpperCase() || t.length <= 4) return t;
  const s = t.split(' ').map((mot) => (/\d/.test(mot) ? mot : mot.toLowerCase())).join(' ');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Les évènements du fichier : { NOM: { valeur, params } }, premier exemplaire de chaque propriété. */
function evenements(texte) {
  // Une ligne trop longue est repliée : la suite commence par une espace.
  const lignes = String(texte).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, '').split('\n');
  const sortie = [];
  const pile = [];
  let courant = null;
  for (const ligne of lignes) {
    const m = /^([A-Za-z0-9-]+)((?:;[^:;="]+=(?:"[^"]*"|[^:;"]*))*):(.*)$/.exec(ligne);
    if (!m) continue;
    const nom = m[1].toUpperCase();
    if (nom === 'BEGIN') {
      pile.push(m[3].trim().toUpperCase());
      if (pile.at(-1) === 'VEVENT') courant = {};
    } else if (nom === 'END') {
      if (pile.pop() === 'VEVENT' && courant) { sortie.push(courant); courant = null; }
    // Un rappel (VALARM) à l'intérieur a ses propres propriétés, qui ne sont pas celles du cours.
    } else if (courant && pile.at(-1) === 'VEVENT' && !Object.hasOwn(courant, nom)) courant[nom] = { params: m[2].toUpperCase(), valeur: m[3] };
  }
  return sortie;
}

const texteDe = (p) => (p ? p.valeur.replace(/\\([nN,;\\])/g, (_, c) => (c === 'n' || c === 'N' ? '\n' : c)) : '');

/** Date et heure du lieu. Une heure en « Z » est universelle ; les autres sont déjà locales. */
function moment(p, enLocal) {
  const m = /^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)?(Z)?)?$/.exec(p?.valeur.trim() || '');
  if (!m || m[4] === undefined) return null;
  let [a, mo, j, h, mi] = m.slice(1, 6).map(Number);
  if (m[7]) ({ a, mo, j, h, mi } = enLocal(Date.UTC(a, mo - 1, j, h, mi)));
  return { date: `${a}-${deux(mo)}-${deux(j)}`, heure: `${deux(h)}:${deux(mi)}`, repere: Date.UTC(a, mo - 1, j, h, mi) / 60000 };
}

function dureeDe(p) {
  const m = /^\+?P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:\d+S)?)?$/.exec(p?.valeur.trim() || '');
  return m ? Number(m[1] || 0) * 1440 + Number(m[2] || 0) * 60 + Number(m[3] || 0) : null;
}

/** Matière et mention. La description, quand elle nomme la matière, est plus sûre que le titre. */
function intitule(ev) {
  const morceaux = texteDe(ev.SUMMARY).split(/\s+-\s+|\n/).map(net).filter(Boolean);
  const nommee = /^\s*Mati[èe]re\s*:\s*(.+)$/im.exec(texteDe(ev.DESCRIPTION));
  const statut = morceaux.find((x) => STATUT.test(x)) || '';
  return {
    titre: casse(net(nommee?.[1]) || morceaux.find((x) => !STATUT.test(x)) || ''),
    statut,
    annule: ANNULE.test(statut) || /^CANCELLED$/i.test(ev.STATUS?.valeur.trim() || ''),
  };
}

/**
 * Lit un agenda et rend une lecture prête pour `integrer` (voir `echange.js`) :
 * les cours de la fenêtre et les jours couverts. `ignores` compte ce qui n'est
 * pas un cours à heure fixe : journées entières, évènements répétés, illisibles.
 */
export function lireAgenda(texte, fenetre, fuseau) {
  if (!/^\uFEFF?\s*BEGIN:VCALENDAR/i.test(String(texte || ''))) throw new Error('Ce n\'est pas un fichier d\'agenda (.ics).');
  const horloge = new Intl.DateTimeFormat('en-GB', { timeZone: fuseau, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' });
  const enLocal = (ms) => {
    const p = Object.fromEntries(horloge.formatToParts(ms).map((x) => [x.type, Number(x.value)]));
    return { a: p.year, mo: p.month, j: p.day, h: p.hour, mi: p.minute };
  };

  const semaines = new Set();
  const cours = [];
  let ignores = 0;
  for (const ev of evenements(texte)) {
    const debut = moment(ev.DTSTART, enLocal);
    const fin = moment(ev.DTEND, enLocal);
    const duree = debut && (fin ? fin.repere - debut.repere : dureeDe(ev.DURATION));
    const { titre, statut, annule } = intitule(ev);
    if (!titre || !(duree >= 5 && duree <= 720) || ev.RRULE) { ignores += 1; continue; }
    semaines.add(lundiDe(debut.date));
    if (debut.date < fenetre.du || debut.date > fenetre.au) continue;
    cours.push({
      cle: `${debut.date}|${debut.heure}|${titre}`, type: 'cours', titre, date: debut.date, debut: debut.heure, duree, note: statut, annule,
    });
  }
  // Même matière à la même heure, annulée puis rétablie : celle qui a lieu l'emporte.
  cours.sort((a, b) => a.date.localeCompare(b.date) || a.debut.localeCompare(b.debut) || a.annule - b.annule);
  const vues = new Set();
  const elements = cours.filter((c) => !vues.has(c.cle) && vues.add(c.cle));

  // L'export porte sur les semaines choisies : seules celles où il y a cours sont
  // tenues pour lues. Une semaine absente du fichier n'efface rien.
  const jours = [];
  for (let d = fenetre.du; d <= fenetre.au; d = ajouterJours(d, 1)) if (semaines.has(lundiDe(d))) jours.push(d);
  return { elements, jours, ignores };
}
