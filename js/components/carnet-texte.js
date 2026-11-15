// Carnet : la partie pure du bloc-notes.
//
// Le carnet est un éditeur de texte brut à onglets, dans l'esprit de
// Notepad++ : on y note sans mise en forme, sans aperçu, sans rien entre soi et
// le texte. Ce module porte ce qui se calcule — position du curseur, comptes,
// indentation, duplication de ligne, gestion des onglets et de leur corbeille —
// et se teste sous Node. L'écran (`views/carnet.js`) n'en est que l'habillage.
//
// Les opérations d'édition renvoient toutes la même forme que `deplacerLignes`
// de l'éditeur LaTeX : `{ debut, fin, texte, selection }` — l'intervalle à
// réécrire, son nouveau contenu, et la sélection à rétablir. L'écran les
// applique par `execCommand('insertText')`, seule écriture qu'un Ctrl+Z défait.

/** Position `{ ligne, colonne }` du curseur, comptées à partir de 1. */
export function ligneColonne(valeur, pos) {
  const avant = valeur.slice(0, pos);
  const dernier = avant.lastIndexOf('\n');
  let ligne = 1;
  for (let i = 0; i < avant.length; i += 1) if (avant.charCodeAt(i) === 10) ligne += 1;
  return { ligne, colonne: pos - dernier };
}

/** Nombre de lignes, de mots et de caractères. Un texte vide compte une ligne. */
export function compter(valeur) {
  let lignes = 1;
  for (let i = 0; i < valeur.length; i += 1) if (valeur.charCodeAt(i) === 10) lignes += 1;
  const mots = valeur.trim() ? valeur.trim().split(/\s+/).length : 0;
  return { lignes, mots, caracteres: valeur.length };
}

// Bornes du bloc de lignes entières couvert par la sélection [debut, fin). Une
// sélection qui se termine juste après un retour à la ligne ne couvre pas la
// ligne suivante — c'est le comportement de tous les éditeurs.
function blocDeLignes(valeur, debut, fin) {
  const ligneDebut = valeur.lastIndexOf('\n', debut - 1) + 1;
  const finUtile = fin > debut && valeur[fin - 1] === '\n' ? fin - 1 : fin;
  let ligneFin = valeur.indexOf('\n', finUtile);
  if (ligneFin < 0) ligneFin = valeur.length;
  return { ligneDebut, ligneFin };
}

/** Tab sur une sélection : chaque ligne touchée gagne une tabulation. */
export function indenter(valeur, debut, fin) {
  const { ligneDebut, ligneFin } = blocDeLignes(valeur, debut, fin);
  const lignes = valeur.slice(ligneDebut, ligneFin).split('\n');
  const texte = lignes.map((l) => `\t${l}`).join('\n');
  return { debut: ligneDebut, fin: ligneFin, texte, selection: [debut + 1, fin + lignes.length] };
}

/**
 * Maj+Tab : chaque ligne touchée perd une tabulation, ou jusqu'à quatre
 * espaces. `null` s'il n'y a rien à retirer — la touche ne doit alors rien
 * faire, surtout pas quitter le champ.
 */
export function desindenter(valeur, debut, fin) {
  const { ligneDebut, ligneFin } = blocDeLignes(valeur, debut, fin);
  const lignes = valeur.slice(ligneDebut, ligneFin).split('\n');
  const retires = lignes.map((l) => (l.startsWith('\t') ? 1 : /^ {1,4}/.exec(l)?.[0].length || 0));
  const total = retires.reduce((a, b) => a + b, 0);
  if (!total) return null;
  const texte = lignes.map((l, i) => l.slice(retires[i])).join('\n');
  // Chaque borne de la sélection recule de ce qui a été retiré **devant elle**,
  // et de rien d'autre : un curseur posé au milieu d'une indentation ne doit
  // pas passer sur la ligne précédente.
  let pos = ligneDebut;
  let avantDebut = 0;
  let avantFin = 0;
  lignes.forEach((l, i) => {
    avantDebut += Math.max(0, Math.min(retires[i], debut - pos));
    avantFin += Math.max(0, Math.min(retires[i], fin - pos));
    pos += l.length + 1;
  });
  return { debut: ligneDebut, fin: ligneFin, texte, selection: [debut - avantDebut, fin - avantFin] };
}

/** Ctrl+D : recopie sous elles la ou les lignes de la sélection, qui suit la copie. */
export function dupliquerLignes(valeur, debut, fin) {
  const { ligneDebut, ligneFin } = blocDeLignes(valeur, debut, fin);
  const bloc = valeur.slice(ligneDebut, ligneFin);
  const decalage = bloc.length + 1;
  return { debut: ligneFin, fin: ligneFin, texte: `\n${bloc}`, selection: [debut + decalage, fin + decalage] };
}

// --- Onglets ----------------------------------------------------------------------

const TITRE_MAX = 28;
const CORBEILLE_MAX = 12;

/** Titre affiché : celui qu'on a donné, sinon la première ligne non vide, sinon un repli. */
export function titreDe(onglet, repli = 'Sans titre') {
  if (onglet.titre && onglet.titre.trim()) return onglet.titre.trim();
  const premiere = String(onglet.texte || '').split('\n').find((l) => l.trim());
  if (!premiere) return repli;
  const t = premiere.trim();
  return t.length > TITRE_MAX ? `${t.slice(0, TITRE_MAX - 1)}…` : t;
}

/**
 * Remet un carnet dans une forme sûre, quoi qu'on ait lu sur le disque ou reçu
 * d'un autre appareil : toujours au moins un onglet, toujours un onglet actif
 * qui existe. Ne modifie pas l'objet reçu.
 */
export function normaliser(carnet, { id = () => `on-${Date.now().toString(36)}`, maintenant = () => new Date().toISOString() } = {}) {
  const source = carnet && typeof carnet === 'object' ? carnet : {};
  const propres = (liste) => (Array.isArray(liste) ? liste : [])
    .filter((o) => o && typeof o === 'object' && o.id)
    .map((o) => ({ id: String(o.id), titre: String(o.titre || ''), texte: String(o.texte || ''), maj: o.maj || null }));
  let onglets = propres(source.onglets);
  if (!onglets.length) onglets = [{ id: id(), titre: '', texte: '', maj: maintenant() }];
  const actif = onglets.some((o) => o.id === source.actif) ? source.actif : onglets[0].id;
  return {
    onglets,
    actif,
    fermes: propres(source.fermes).slice(0, CORBEILLE_MAX),
    reglages: { retour: source.reglages?.retour ?? null, taille: Number(source.reglages?.taille) || 14 },
  };
}

/**
 * Ferme un onglet. Il n'est pas détruit : il passe en tête de la corbeille, d'où
 * on peut le rouvrir — fermer par mégarde ne doit pas coûter une note. Un
 * onglet vide, lui, n'a rien à sauver et disparaît. Le carnet garde toujours un
 * onglet ; l'actif devient le voisin de droite, sinon celui de gauche.
 */
export function fermer(carnet, idOnglet, options = {}) {
  const i = carnet.onglets.findIndex((o) => o.id === idOnglet);
  if (i < 0) return carnet;
  const ferme = carnet.onglets[i];
  const onglets = carnet.onglets.filter((o) => o.id !== idOnglet);
  const fermes = ferme.texte.trim() ? [ferme, ...(carnet.fermes || [])].slice(0, CORBEILLE_MAX) : (carnet.fermes || []);
  let actif = carnet.actif;
  if (actif === idOnglet) actif = (onglets[i] || onglets[i - 1] || {}).id || null;
  return normaliser({ ...carnet, onglets, fermes, actif }, options);
}

/** Rouvre l'onglet fermé le plus récemment (ou celui désigné), à droite, et l'active. */
export function rouvrir(carnet, idOnglet = null) {
  const fermes = carnet.fermes || [];
  const cible = idOnglet ? fermes.find((o) => o.id === idOnglet) : fermes[0];
  if (!cible) return carnet;
  return {
    ...carnet,
    onglets: [...carnet.onglets, cible],
    fermes: fermes.filter((o) => o.id !== cible.id),
    actif: cible.id,
  };
}

/** L'onglet voisin dans l'ordre d'affichage, en bouclant (Ctrl+Tab, Ctrl+Maj+Tab). */
export function voisin(carnet, sens = 1) {
  const n = carnet.onglets.length;
  const i = carnet.onglets.findIndex((o) => o.id === carnet.actif);
  return carnet.onglets[(i + sens + n) % n].id;
}
