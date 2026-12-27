// Problèmes ouverts : filtres et liens. Le contenu est dans
// `content/problemes/`, un fichier par domaine.
//
// Un problème porte un statut, parce que la frontière bouge vite et que
// « personne ne sait » et « une preuve attend d'être relue » ne se disent pas
// de la même façon :
//   ouvert    aucune solution connue
//   partiel   des cas sont réglés, le reste est ouvert
//   annonce   une solution complète est annoncée, pas encore digérée par la
//             communauté : elle reste listée jusqu'à ce que ce soit tranché
//   tombe     réglé depuis peu, gardé parce qu'on le croit encore ouvert
//
// Tout est pur : aucun accès au DOM ni à l'état.

const plier = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export const STATUTS = {
  ouvert: { libelle: 'Ouvert', pluriel: 'Ouverts', teinte: '' },
  partiel: { libelle: 'En partie résolu', pluriel: 'En partie résolus', teinte: 'blue' },
  annonce: { libelle: 'Solution annoncée', pluriel: 'Solutions annoncées', teinte: 'amber' },
  tombe: { libelle: 'Résolu récemment', pluriel: 'Résolus récemment', teinte: 'accent' },
};

/** Tous les problèmes à la suite, chacun avec le nom de son domaine. */
export const aPlat = (domaines) => (domaines || []).flatMap((d) => (d.problemes || [])
  .map((p) => ({ ...p, domaine: d.id, nomDomaine: d.titre })));

/**
 * `domaine` : identifiant, `connus` (les plus célèbres) ou `tout`.
 * Une recherche porte sur tous les domaines : on cherche un nom, pas un rayon.
 */
export function filtrer(problemes, { domaine = 'tout', statut = 'tous', texte = '' } = {}) {
  const q = plier(texte.trim());
  return problemes.filter((p) => {
    if (statut !== 'tous' && (p.statut || 'ouvert') !== statut) return false;
    if (q) return plier(`${p.nom} ${p.autres || ''} ${p.enonce} ${p.point || ''}`).includes(q);
    if (domaine === 'tout') return true;
    if (domaine === 'connus') return !!p.connu;
    return p.domaine === domaine;
  });
}

/** Adresse et libellé de l'article, ou `null` s'il n'y en a pas. */
export function lienWiki(p) {
  const w = p.wiki;
  if (!w || !w.titre) return null;
  const langue = w.langue === 'fr' ? 'fr' : 'en';
  const url = `https://${langue}.wikipedia.org/wiki/${encodeURIComponent(w.titre.replace(/ /g, '_'))}`;
  const suffixe = langue === 'en' ? ' (en anglais)' : '';
  // Pas d'article à lui : on renvoie à celui du sujet, et on le dit.
  const libelle = w.lie ? `Wikipédia, article lié : ${w.titre}${suffixe}` : `Wikipédia${suffixe}`;
  return { url, libelle, langue, lie: !!w.lie };
}
