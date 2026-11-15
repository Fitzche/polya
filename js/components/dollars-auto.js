// Dollars automatiques : repérer, dans la prose, ce qui est manifestement une
// formule et l'entourer de `$…$` au fil de la frappe.
//
// Pas de modèle appris ici, et c'est un choix : décider qu'un bout de texte
// est une formule relève de règles — commande LaTeX, exposant ou indice,
// application `f(x)`, ou enchaînement « opérande opérateur opérande » comme
// `2x + 1 = 0`. Des règles sont exactes, instantanées, sans données à réunir,
// et quand elles se trompent on sait pourquoi. Le détecteur ne regarde que ce
// qui est **hors** des formules existantes, découpage partagé avec l'aperçu.
//
// Deux usages : au vol (après un espace ou une ponctuation, le mot qui
// précède est entouré s'il est mathématique) et en une fois sur tout le texte.
// Chaque écriture passe par `remplacerSelection`, donc Ctrl+Z la défait.

import { segmentsDe } from './mathraining-texte.js';
import { remplacerSelection } from './latex.js';

// --- Reconnaissance d'un jeton --------------------------------------------------

const OPERATEURS = new Set(['=', '+', '-', '−', '*', '×', '·', '/', '<', '>', '≤', '≥', '≠', '≈', '≡', '∈', '⊂', '→']);
const PONCTUATION = /[.,;:!?»"']+$/;

// Ponctuation finale à écarter d'un jeton. Une parenthèse fermante n'en fait
// partie que si elle est excédentaire : « f(x) » la garde, « (voir) » aussi,
// « x) » la perd.
export function sansPonctuation(jeton) {
  let j = String(jeton).replace(PONCTUATION, '');
  const compte = (t, c) => t.split(c).length - 1;
  while (j.endsWith(')') && compte(j, ')') > compte(j, '(')) j = j.slice(0, -1).replace(PONCTUATION, '');
  return j;
}

/** Le jeton, débarrassé de la ponctuation finale, est-il un opérande mathématique ? */
export function estOperande(jeton) {
  const j = sansPonctuation(jeton);
  if (!j) return false;
  if (/\\[a-zA-Z]+/.test(j)) return true;                          // \frac, \alpha
  if (/[\^_]/.test(j) && /^[A-Za-z0-9\\{}()^_+\-*/,.']+$/.test(j)) return true;   // x^2, u_n, u_{n+1}
  if (/^[A-Za-z]\([A-Za-z0-9,+\-*/ ]*\)$/.test(j)) return true;     // f(x), u(n+1)
  if (/^[+-]?\d+([.,]\d+)?$/.test(j)) return true;                   // 2, 3.5
  if (/^[+-]?\d+[A-Za-z]$/.test(j)) return true;                     // 2x, 3n
  if (estLettreSeule(j)) return true;                                // x, n — pas « a », « à », « y » (mots)
  if (PARENTHESE.test(j)) return true;                                // (x+1), (a-b)
  return false;
}

// Une lettre seule est une variable, sauf celles qui sont des mots français.
const estLettreSeule = (j) => /^[A-Za-z]$/.test(j) && !/^[aàyAÀ]$/.test(j);
// Un groupe parenthésé n'est mathématique que s'il contient un opérateur :
// « (x+1) » oui, « (rappel) » non.
const PARENTHESE = /^\([A-Za-z0-9 ]*[+\-*/^=][A-Za-z0-9+\-*/^_=,. ]*\)$/;

/** Un jeton qui est à lui seul une formule, sans avoir besoin d'opérateur. */
export function estFormuleSeule(jeton) {
  const j = sansPonctuation(jeton);
  return /\\[a-zA-Z]+/.test(j)
    || (/[\^_]/.test(j) && /^[A-Za-z0-9\\{}()^_+\-*/,.']+$/.test(j))
    || /^[A-Za-z]\([A-Za-z0-9,+\-*/ ]*\)$/.test(j)
    || /^[A-Za-z0-9]+[=<>≤≥][A-Za-z0-9]+$/.test(j)                    // n=0, x<1 collés
    || estLettreSeule(j)
    || PARENTHESE.test(j);
}

const estOperateur = (jeton) => OPERATEURS.has(jeton);

// --- Candidats dans un texte ------------------------------------------------------

/**
 * Plages `{ debut, fin }` du texte qui ressemblent à des formules hors de
 * toute formule existante. Une plage est soit un jeton formule à lui seul,
 * soit un groupe « opérande (opérateur opérande)+ ». La ponctuation finale
 * reste dehors : « pour tout n. » donne `$n$.`, pas `$n.$`.
 */
export function candidatsMaths(texte) {
  const s = String(texte || '');
  const plages = [];
  for (const seg of segmentsDe(s)) {
    if (seg.type !== 'texte') continue;
    const zone = s.slice(seg.debut, seg.fin);
    // Jetons avec position, ligne par ligne : une formule ne traverse pas un retour.
    const jetons = [];
    for (const m of zone.matchAll(/[^\s]+/g)) {
      jetons.push({ texte: m[0], debut: seg.debut + m.index, fin: seg.debut + m.index + m[0].length });
    }
    const ligneDe = (p) => s.lastIndexOf('\n', p - 1);
    let i = 0;
    while (i < jetons.length) {
      const j = jetons[i];
      if (!estOperande(j.texte) && !estFormuleSeule(j.texte)) { i += 1; continue; }
      // Tenter un groupe : opérande (opérateur opérande)+, sur la même ligne.
      let k = i;
      let operateurs = 0;
      while (k + 2 < jetons.length && estOperateur(jetons[k + 1].texte) && estOperande(jetons[k + 2].texte)
        && ligneDe(jetons[k + 2].debut) === ligneDe(j.debut)
        && sansPonctuation(jetons[k].texte) === jetons[k].texte) {
        k += 2;
        operateurs += 1;
      }
      if (operateurs > 0) {
        const dernier = jetons[k];
        plages.push({ debut: j.debut, fin: dernier.debut + sansPonctuation(dernier.texte).length });
        i = k + 1;
        continue;
      }
      if (estFormuleSeule(j.texte)) {
        plages.push({ debut: j.debut, fin: j.debut + sansPonctuation(j.texte).length });
      }
      i += 1;
    }
  }
  return plages;
}

/** Texte avec toutes les plages candidates entourées de `$`. */
export function entourerTout(texte) {
  const plages = candidatsMaths(texte);
  if (!plages.length) return { texte, nombre: 0 };
  let out = '';
  let pos = 0;
  for (const p of plages) {
    out += `${texte.slice(pos, p.debut)}$${texte.slice(p.debut, p.fin)}$`;
    pos = p.fin;
  }
  return { texte: out + texte.slice(pos), nombre: plages.length };
}

/**
 * Au vol : le séparateur vient d'être tapé en `pos` (le caractère avant le
 * curseur). Si la plage candidate qui se termine juste avant lui existe,
 * renvoie `{ debut, fin }` à entourer, sinon `null`.
 */
export function candidatAvant(texte, pos) {
  const avant = texte.slice(0, pos);
  const sep = avant[avant.length - 1];
  if (!sep || !/[\s.,;:!?)]/.test(sep)) return null;
  // Le jeton qui précède le séparateur, ponctuation excédentaire retirée.
  let debutJeton = avant.length - 1;
  while (debutJeton > 0 && !/\s/.test(avant[debutJeton - 1])) debutJeton -= 1;
  const jeton = avant.slice(debutJeton, avant.length - 1);
  const propre = sansPonctuation(jeton);
  const fin = debutJeton + propre.length;
  if (fin <= debutJeton) return null;

  // Fusion : « $f(x)$ = 2x » — l'opérande qu'on vient de taper prolonge la
  // formule fermée juste avant, au lieu d'en ouvrir une seconde. Au vol, on
  // ne peut pas deviner qu'un groupe arrive ; on le recolle après coup.
  if (estOperande(propre)) {
    const m = /\$([^$\n]+)\$(\s*[=+\-−*×·/<>≤≥≠≈≡∈⊂→]\s*)$/.exec(texte.slice(0, debutJeton));
    if (m && !texte.slice(0, m.index).endsWith('$')) {
      return { debut: m.index, fin, texte: `$${m[1]}${m[2]}${propre}$` };
    }
  }
  const plages = candidatsMaths(texte.slice(0, fin));
  const p = plages[plages.length - 1];
  if (!p || p.fin !== fin) return null;
  return { debut: p.debut, fin: p.fin, texte: `$${texte.slice(p.debut, p.fin)}$` };
}

// --- Branchement -----------------------------------------------------------------------

/**
 * @param {HTMLTextAreaElement} champ
 * @param {() => boolean} actif   lit le réglage à chaque frappe
 */
export function dollarsAuto(champ, actif = () => true) {
  let occupe = false;
  const onInput = (e) => {
    if (occupe || !actif()) return;
    if (e.inputType && e.inputType !== 'insertText' && e.inputType !== 'insertLineBreak') return;
    const pos = champ.selectionStart;
    if (pos !== champ.selectionEnd) return;
    const p = candidatAvant(champ.value, pos);
    if (!p) return;
    // Différé d'un tour : quand la frappe vient elle-même d'un execCommand
    // (touche du clavier de symboles, test), Chromium refuse un second
    // execCommand imbriqué et l'écriture perdrait son annulation.
    occupe = true;
    setTimeout(() => {
      try {
        // Le curseur a bougé entre-temps (frappe rapide, clic) : on renonce
        // plutôt que d'écrire au mauvais endroit.
        if (champ.selectionStart !== pos) return;
        remplacerSelection(champ, p.debut, p.fin, p.texte);
        const suite = pos + (p.texte.length - (p.fin - p.debut));
        champ.setSelectionRange(suite, suite);
      } finally { occupe = false; }
    }, 0);
  };
  champ.addEventListener('input', onInput);
  return () => champ.removeEventListener('input', onInput);
}
