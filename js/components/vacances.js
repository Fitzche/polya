// Vacances scolaires : les jours où l'emploi du temps ordinaire ne s'applique pas.
//
// Dates de service-public.gouv.fr (arrêtés du 22 octobre 2025 et du 21 juillet
// 2026), France métropolitaine. Les vacances commencent après la classe du jour
// officiel et finissent la veille de la reprise : `du` et `au` sont donc le
// premier et le dernier jour entiers sans cours.
//
// Sans zone choisie, seules les périodes communes à toutes les zones comptent :
// mieux vaut un cours en trop en février qu'une semaine de cours effacée à tort.

const COMMUNES = [
  ['Toussaint', '2026-10-18', '2026-11-01'],
  ['Noël', '2026-12-20', '2027-01-03'],
  ['Été', '2027-07-04', '2027-09-01'],
  ['Toussaint', '2027-10-24', '2027-11-07'],
  ['Noël', '2027-12-19', '2028-01-02'],
  ['Été', '2028-07-05', '2028-08-31'],
];
const PAR_ZONE = {
  A: [['Hiver', '2027-02-14', '2027-02-28'], ['Printemps', '2027-04-11', '2027-04-25'], ['Hiver', '2028-02-20', '2028-03-05'], ['Printemps', '2028-04-23', '2028-05-08']],
  B: [['Hiver', '2027-02-21', '2027-03-07'], ['Printemps', '2027-04-18', '2027-05-02'], ['Hiver', '2028-02-06', '2028-02-20'], ['Printemps', '2028-04-09', '2028-04-23']],
  C: [['Hiver', '2027-02-07', '2027-02-21'], ['Printemps', '2027-04-04', '2027-04-18'], ['Hiver', '2028-02-13', '2028-02-27'], ['Printemps', '2028-04-16', '2028-05-01']],
};

export const ZONES = {
  A: 'Besançon, Bordeaux, Clermont-Ferrand, Dijon, Grenoble, Limoges, Lyon, Poitiers',
  B: 'Aix-Marseille, Amiens, Lille, Nancy-Metz, Nantes, Nice, Normandie, Orléans-Tours, Reims, Rennes, Strasbourg',
  C: 'Créteil, Montpellier, Paris, Toulouse, Versailles',
};

/** Toutes les périodes : officielles, puis ajoutées par l'utilisateur (`id`). Triées. */
export function periodesVacances(planning) {
  const officielles = [...COMMUNES, ...(Object.hasOwn(PAR_ZONE, planning?.zone) ? PAR_ZONE[planning.zone] : [])]
    .map(([nom, du, au]) => ({ nom, du, au }));
  return [...officielles, ...(planning?.vacances || [])].sort((a, b) => a.du.localeCompare(b.du));
}

export const vacancesLe = (date, periodes) => (periodes || []).find((p) => date >= p.du && date <= p.au) || null;

/**
 * Vrai pour un cours de l'emploi du temps ordinaire tombant en vacances : cours
 * répété, ou venu de Pronote. Un cours isolé, écrit pour ce jour-là, reste.
 */
export function coursSuspendu(o, periodes) {
  if (o.type !== 'cours' || o.element.vacances) return false;
  if (!o.periodique && o.element.source !== 'pronote') return false;
  // Déplacé à la main sur un jour de vacances : c'est voulu.
  if (o.element.exceptions?.[o.origine]?.date) return false;
  return !!vacancesLe(o.date, periodes);
}
