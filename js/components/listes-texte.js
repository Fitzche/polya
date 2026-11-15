// Listes : lire et écrire des paires « terme / définition » en texte.
//
// Une liste se constitue rarement carte par carte : on la colle. Depuis un
// export Quizlet (terme, tabulation, définition, une carte par ligne), depuis
// un tableur, depuis un cours tapé avec des tirets ou des deux-points. Ce
// module lit ces formes-là, et écrit la plus simple pour l'export. Pur, donc
// testé sous Node.

// Séparateurs entre terme et définition, du plus sûr au plus ambigu. L'ordre
// compte pour la détection : à égalité de lignes bien coupées, le premier gagne
// — une tabulation ne se rencontre pas par hasard dans une phrase, une virgule si.
export const SEPARATEURS = [
  { id: 'tab', libelle: 'Tabulation (Quizlet, tableur)', motif: '\t' },
  { id: 'fleche', libelle: 'Flèche  →  ou  ->', motif: /\s*(?:→|->|=>)\s*/ },
  { id: 'tiret', libelle: 'Tiret entouré d\'espaces', motif: /\s+[-–—]\s+/ },
  { id: 'deux-points', libelle: 'Deux-points', motif: /\s*:\s+/ },
  { id: 'egal', libelle: 'Signe égal', motif: /\s*=\s*/ },
  { id: 'point-virgule', libelle: 'Point-virgule', motif: /\s*;\s*/ },
  { id: 'virgule', libelle: 'Virgule', motif: /\s*,\s*/ },
];

// Coupe une ligne à la **première** occurrence du séparateur : la définition
// peut très bien contenir une virgule ou un tiret à son tour.
function couper(ligne, motif) {
  if (typeof motif === 'string') {
    const i = ligne.indexOf(motif);
    return i < 0 ? null : [ligne.slice(0, i), ligne.slice(i + motif.length)];
  }
  const m = motif.exec(ligne);
  return m ? [ligne.slice(0, m.index), ligne.slice(m.index + m[0].length)] : null;
}

const lignesUtiles = (texte) => String(texte || '').replace(/\r\n?/g, '\n').split('\n')
  .map((l) => l.trim()).filter(Boolean);

/**
 * Le séparateur qui coupe proprement le plus de lignes — c'est-à-dire en deux
 * moitiés non vides. `null` si aucun n'en coupe la moitié : mieux vaut demander
 * que deviner de travers.
 */
export function detecterSeparateur(texte) {
  const lignes = lignesUtiles(texte);
  if (!lignes.length) return null;
  let meilleur = null;
  let score = 0;
  for (const sep of SEPARATEURS) {
    const coupees = lignes.filter((l) => {
      const c = couper(l, sep.motif);
      return c && c[0].trim() && c[1].trim();
    }).length;
    if (coupees > score) { score = coupees; meilleur = sep.id; }
  }
  return score * 2 >= lignes.length ? meilleur : null;
}

/**
 * Lit un texte en paires. `separateur` : un identifiant de `SEPARATEURS`,
 * `'auto'`, ou une chaîne quelconque prise telle quelle.
 * Renvoie `{ paires, ignorees, separateur }` — `ignorees` liste les lignes qui
 * n'ont pas pu être coupées, pour qu'on voie ce qui n'entrera pas.
 */
export function analyser(texte, separateur = 'auto') {
  const lignes = lignesUtiles(texte);
  const id = separateur === 'auto' ? detecterSeparateur(texte) : separateur;
  const connu = SEPARATEURS.find((s) => s.id === id);
  const motif = connu ? connu.motif : (id || null);
  const paires = [];
  const ignorees = [];
  if (!motif) return { paires, ignorees: lignes, separateur: null };
  for (const ligne of lignes) {
    const c = couper(ligne, motif);
    const terme = c ? c[0].trim() : '';
    const definition = c ? c[1].trim() : '';
    if (terme && definition) paires.push({ terme, definition });
    else ignorees.push(ligne);
  }
  return { paires, ignorees, separateur: connu ? connu.id : id };
}

/** Une liste en texte : terme, tabulation, définition — la forme que tout relit. */
export function exporterTexte(cartes) {
  const aplatir = (t) => String(t || '').replace(/\s*\n\s*/g, ' ').replace(/\t/g, ' ').trim();
  return cartes
    .filter((c) => (c.type || 'classique') === 'classique' || c.type === 'formule')
    .map((c) => `${aplatir(c.recto)}\t${aplatir(c.verso)}`)
    .join('\n');
}

/** Paires → cartes du modèle des paquets. */
export const versCartes = (paires, id) => paires.map((p) => ({
  id: id(), type: 'classique', recto: p.terme, verso: p.definition, reponse: '', parametres: '',
}));

/**
 * Les mêmes cartes, étudiées dans l'autre sens : on montre la définition, on
 * retrouve le terme. Les identifiants sont conservés — c'est la même carte, et
 * sa répétition espacée continue. Seules les cartes simples se retournent : un
 * texte à trous ou une manipulation n'ont pas d'envers.
 */
export const inverser = (cartes) => cartes.map((c) => (
  (c.type || 'classique') === 'classique' ? { ...c, recto: c.verso, verso: c.recto } : c
));

/** Les paquets dont une carte au moins contient `texte` — recherche dans les listes. */
export function filtrerListes(paquets, texte) {
  const q = String(texte || '').trim().toLowerCase();
  if (!q) return paquets;
  return paquets.filter((p) => `${p.nom} ${p.description || ''}`.toLowerCase().includes(q)
    || p.cartes.some((c) => `${c.recto} ${c.verso}`.toLowerCase().includes(q)));
}
