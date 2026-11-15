// Rangement des rendus en dossiers.
//
// Un dossier est plat : `{ id, nom }`, et chaque rendu porte `dossier` (ou
// `null` pour « Sans dossier »). Pas d'arborescence — un rendu appartient à un
// dossier et c'est tout : une hiérarchie profonde coûte plus à naviguer qu'elle
// ne range, pour quelques dizaines de fichiers.
//
// La partie pure — regroupement, tri, renommage, suppression — est testée sous
// Node ; la colonne de gauche de l'éditeur s'en sert pour dessiner.

export const SANS_DOSSIER = '__sans__';

/** Un nom lisible, sans doublon dans la liste. */
export function nomLibre(dossiers, souhaite, sauf = null) {
  const pris = new Set(dossiers.filter((d) => d.id !== sauf).map((d) => d.nom.toLowerCase()));
  const base = String(souhaite || '').trim() || 'Dossier';
  if (!pris.has(base.toLowerCase())) return base;
  for (let n = 2; n < 500; n += 1) {
    const essai = `${base} ${n}`;
    if (!pris.has(essai.toLowerCase())) return essai;
  }
  return `${base} ${Date.now()}`;
}

/**
 * Regroupe les rendus par dossier, dans l'ordre des dossiers, « Sans dossier »
 * en dernier. Un rendu dont le dossier a disparu retombe dans « Sans dossier »
 * plutôt que de devenir invisible.
 */
export function grouper(brouillons, dossiers, { tri = 'maj' } = {}) {
  const connus = new Set(dossiers.map((d) => d.id));
  const paquets = new Map(dossiers.map((d) => [d.id, { id: d.id, nom: d.nom, rendus: [] }]));
  const sans = { id: SANS_DOSSIER, nom: 'Sans dossier', rendus: [] };
  for (const b of brouillons) {
    const cible = b.dossier && connus.has(b.dossier) ? paquets.get(b.dossier) : sans;
    cible.rendus.push(b);
  }
  const ordre = {
    maj: (a, b) => String(b.maj || '').localeCompare(String(a.maj || '')),
    titre: (a, b) => String(a.titre || '').localeCompare(String(b.titre || ''), 'fr'),
  }[tri] || (() => 0);
  for (const p of paquets.values()) p.rendus.sort(ordre);
  sans.rendus.sort(ordre);
  const out = [...paquets.values()];
  if (sans.rendus.length) out.push(sans);
  return out;
}

/** Déplace un rendu ; `null` ou SANS_DOSSIER le sort de tout dossier. */
export function deplacer(brouillons, idRendu, idDossier) {
  return brouillons.map((b) => (b.id === idRendu
    ? { ...b, dossier: idDossier && idDossier !== SANS_DOSSIER ? idDossier : null }
    : b));
}

/**
 * Supprime un dossier. Ses rendus ne sont jamais supprimés : ils reviennent
 * dans « Sans dossier ». Perdre un dossier ne doit pas perdre du travail.
 */
export function supprimerDossier(dossiers, brouillons, id) {
  return {
    dossiers: dossiers.filter((d) => d.id !== id),
    brouillons: brouillons.map((b) => (b.dossier === id ? { ...b, dossier: null } : b)),
  };
}

// La botte de foin d'un rendu — titre et texte en minuscules — est gardée :
// la recherche porte sur le contenu entier, et la refabriquer pour chaque
// rendu à chaque lettre tapée faisait recopier en minuscules tout ce qui est
// écrit dans l'application. La clé est le rendu lui-même, donc rien ne traîne
// quand il disparaît.
const BOTTES = new WeakMap();

function botteDe(b) {
  const vue = BOTTES.get(b);
  // Comparaison avant tout : sur des chaînes identiques elle est immédiate,
  // là où la mise en minuscules alloue une copie de tout le texte.
  if (vue && vue.titre === b.titre && vue.texte === b.texte) return vue.botte;
  const botte = `${b.titre || ''} ${b.texte || ''}`.toLowerCase();
  BOTTES.set(b, { titre: b.titre, texte: b.texte, botte });
  return botte;
}

/** Rendus visibles pour une recherche (titre ou contenu), tous dossiers confondus. */
export function filtrer(brouillons, texte) {
  const q = String(texte || '').trim().toLowerCase();
  if (!q) return brouillons;
  return brouillons.filter((b) => botteDe(b).includes(q));
}
