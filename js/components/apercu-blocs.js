// Découpage de l'aperçu en blocs.
//
// Reconstruire l'aperçu entier à chaque frappe coûte l'analyse et la mise en
// page de toutes les formules du rendu : sur une rédaction de vingt mille
// caractères, des centaines de millisecondes par caractère tapé. On découpe
// donc le texte aux lignes vides, et l'éditeur ne repose que les blocs dont le
// texte a changé.
//
// Tout l'intérêt tient à une condition : un bloc doit pouvoir être lu **seul**
// et donner exactement le HTML qu'il a dans le document entier. Deux choses
// l'en empêchent, et une coupe est donc refusée :
//
//   - au milieu d'une formule — un `$$…$$` qui contient une ligne vide, ou un
//     `$` jamais refermé, qui avale tout ce qui suit ;
//   - tant qu'une balise BBCode est ouverte — `[b]` posé deux paragraphes plus
//     haut met en gras jusqu'à sa fermeture, y compris par-dessus les lignes
//     vides, et c'est ce que fait le site.
//
// Là où l'on ne peut pas couper, le bloc s'allonge : il n'y a donc jamais de
// perte de fidélité, seulement moins de blocs à recoller. Dans le pire des cas
// — une balise ouverte dès le début et jamais fermée — il n'en reste qu'un, et
// l'on retrouve exactement l'ancien comportement.

import { segmentsDe } from './mathraining-texte.js';

// Les mêmes balises que `bbcode`, dans la même écriture.
const BALISE = /\[(\/?)(b|i|u|url|hide)(?:=[^\]\n]*)?\]/gi;
// Une ligne vide, avec les blancs et les lignes vides qui la suivent : la coupe
// se place après, pour que les blocs mis bout à bout rendent la source entière.
const LIGNE_VIDE = /\n[ \t]*\n[ \t\n]*/g;

/**
 * Bornes des blocs : `[{ debut, fin }]`, contiguës et couvrant toute la source.
 * Il y a toujours au moins un bloc, même pour une source vide.
 */
export function decouperEnBlocs(source) {
  const s = String(source || '');
  const segments = segmentsDe(s);
  const maths = segments.filter((seg) => seg.type === 'math');

  // Les balises ouvertes au fil du texte. On ne regarde que les segments de
  // texte : un `[b]` dans une formule est du LaTeX, pas une balise.
  const ouvertes = new Map();
  let nonFermees = 0;
  const evenements = [];
  for (const seg of segments) {
    if (seg.type !== 'texte') continue;
    const zone = s.slice(seg.debut, seg.fin);
    for (const m of zone.matchAll(BALISE)) {
      evenements.push({ pos: seg.debut + m.index, fermante: m[1] === '/', nom: m[2].toLowerCase() });
    }
  }

  const coupes = [0];
  let iEvenement = 0;
  let iMath = 0;
  for (const m of s.matchAll(LIGNE_VIDE)) {
    const p = m.index + m[0].length;
    if (p >= s.length) continue;
    // Les balises rencontrées avant cette coupe.
    while (iEvenement < evenements.length && evenements[iEvenement].pos < p) {
      const e = evenements[iEvenement];
      iEvenement += 1;
      const avant = ouvertes.get(e.nom) || 0;
      const apres = avant + (e.fermante ? -1 : 1);
      ouvertes.set(e.nom, apres);
      if (avant === 0 && apres !== 0) nonFermees += 1;
      else if (avant !== 0 && apres === 0) nonFermees -= 1;
    }
    if (nonFermees) continue;
    // Les formules qui s'arrêtent avant la coupe ne la concernent plus.
    while (iMath < maths.length && maths[iMath].fin <= p) iMath += 1;
    if (iMath < maths.length && maths[iMath].debut < p) continue;
    coupes.push(p);
  }

  return coupes.map((debut, i) => ({ debut, fin: i + 1 < coupes.length ? coupes[i + 1] : s.length }));
}
