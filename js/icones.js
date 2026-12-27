// Icônes de l'interface.
//
// Les entrées de navigation portaient des glyphes Unicode — ◈ ⏱ ▦ ✎ ⟩ ❖ ⚙ —
// pris dans cinq blocs différents. Ils n'ont ni la même graisse ni la même
// hauteur, la police de repli change d'une machine à l'autre, et certains
// (⏱, ⚙) sont rendus en émoji couleur par Windows au milieu d'une barre
// monochrome. Un jeu de tracés dessinés sur la même grille règle les trois.
//
// Grille de 24, trait de 1,8, extrémités et jonctions arrondies, aucune
// surface pleine : `currentColor` fait le reste, donc une icône prend la
// couleur du texte qui l'entoure, état actif compris.

const TRACES = {
  accueil: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20h14V9.5"/><path d="M10 20v-6h4v6"/>',
  chrono: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2.5"/><path d="M9.5 2.5h5"/>',
  mur: '<rect x="3" y="3" width="8" height="10" rx="1.5"/><rect x="13" y="3" width="8" height="6" rx="1.5"/>'
    + '<rect x="13" y="11" width="8" height="10" rx="1.5"/><rect x="3" y="15" width="8" height="6" rx="1.5"/>',
  formule: '<path d="M17 5H7l6 7-6 7h10"/>',
  terminal: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="m7 9 3 3-3 3"/><path d="M13 15h4"/>',
  bibliotheque: '<path d="M4 4h4v16H4z"/><path d="M10 4h4v16h-4z"/><path d="m15.6 6.3 3.4-.9 3 12.8-3.4.9z"/>',
  reglages: '<path d="M4 6h10"/><path d="M18 6h2"/><circle cx="16" cy="6" r="2"/><path d="M4 12h2"/><path d="M10 12h10"/>'
    + '<circle cx="8" cy="12" r="2"/><path d="M4 18h10"/><path d="M18 18h2"/><circle cx="16" cy="18" r="2"/>',
  chevron: '<path d="m9 6 6 6-6 6"/>',
  revisions: '<path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/>',
  exercices: '<path d="M4 20v-3.5L16.2 4.3a2 2 0 0 1 2.8 0l.7.7a2 2 0 0 1 0 2.8L7.5 20z"/><path d="m14.5 6 3.5 3.5"/>',
  arbre: '<circle cx="6" cy="5" r="2.2"/><circle cx="6" cy="19" r="2.2"/><circle cx="18" cy="8" r="2.2"/>'
    + '<path d="M6 7.2v9.6"/><path d="M18 10.2c0 3.8-6 2.8-12 5"/>',
  parcours: '<circle cx="6" cy="18" r="2.2"/><circle cx="18" cy="6" r="2.2"/><path d="M8.2 18H15a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h6.8"/>',
  objectifs: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.2"/>',
  positionnement: '<path d="M4 16a8 8 0 1 1 16 0"/><path d="m12 16 4-6"/><path d="M4 20h16"/>',
  banc: '<path d="M9 3h6"/><path d="M10 3v6l-5 9a2 2 0 0 0 1.8 3h10.4a2 2 0 0 0 1.8-3l-5-9V3"/><path d="M7.5 15h9"/>',
  mathraining: '<path d="m3 19 6-11 4 6 2.5-4 5.5 9z"/>',
  ressources: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  statistiques: '<path d="M5 20V11"/><path d="M12 20V5"/><path d="M19 20v-6"/><path d="M3 20h18"/>',
  problemes: '<circle cx="12" cy="12" r="9"/><path d="M9.4 9.6a2.7 2.7 0 1 1 4 2.3c-.9.5-1.4 1-1.4 2"/><path d="M12 17h.01"/>',
  carnet: '<path d="M6 3h9l4 4v14H6z"/><path d="M15 3v4h4"/><path d="M9 12h7"/><path d="M9 16h7"/>',
  document: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8"/><path d="M8 12h8"/><path d="M8 16h5"/>',
  listes: '<rect x="3" y="7" width="14" height="12" rx="2"/><path d="M7 4h12a2 2 0 0 1 2 2v10"/>',
  planning: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18"/><path d="M8 3v4"/><path d="M16 3v4"/><path d="m9 15.5 2 2 4-4"/>',
  synchro: '<path d="M20 11a8 8 0 0 0-14.3-4.3L4 8.5"/><path d="M4 4v4.5h4.5"/>'
    + '<path d="M4 13a8 8 0 0 0 14.3 4.3l1.7-1.8"/><path d="M20 20v-4.5h-4.5"/>',
  recherche: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
  agrandir: '<path d="M4 9V4h5"/><path d="M20 15v5h-5"/><path d="m4 4 6 6"/><path d="m20 20-6-6"/>',
  menu: '<path d="M4 6h16"/><path d="M4 12h16"/><path d="M4 18h16"/>',
  plus: '<path d="M12 5v14"/><path d="M5 12h14"/>',
  fermer: '<path d="m6 6 12 12"/><path d="M18 6 6 18"/>',
  detacher: '<path d="M14 4h6v6"/><path d="M20 4 11 13"/><path d="M19 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h4"/>',
  importer: '<path d="M12 4v11"/><path d="m7 10 5 5 5-5"/><path d="M4 20h16"/>',
  corbeille: '<path d="M4 7h16"/><path d="M9 7V4h6v3"/><path d="M6 7l1 13h10l1-13"/>',
};

const NS = 'http://www.w3.org/2000/svg';

/** L'icône `nom`, en élément SVG. Un nom inconnu rend une icône vide, pas une erreur. */
export function icone(nom, taille = 18) {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(taille));
  svg.setAttribute('height', String(taille));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('icone');
  svg.innerHTML = TRACES[nom] || '';
  return svg;
}

/** Remplit chaque `[data-icone]` de `racine` — la navigation est écrite dans la page. */
export function poserIcones(racine = document) {
  for (const hote of racine.querySelectorAll('[data-icone]')) {
    if (hote.firstElementChild) continue;
    hote.textContent = '';
    hote.append(icone(hote.dataset.icone, Number(hote.dataset.taille) || 18));
  }
}

export const NOMS_ICONES = Object.keys(TRACES);
