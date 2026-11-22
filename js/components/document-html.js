// Le HTML d'un document de l'éditeur visuel.
//
// Un document est enregistré en HTML, mais pas en n'importe quel HTML : un jeu
// de balises court, sans style ni script, que ce module impose dans les deux
// sens — à l'écriture (ce qui sort de la page d'édition) comme à la lecture
// (ce qui vient du disque, d'un autre appareil ou du presse-papiers).
//
// Deux raisons. La première est la sécurité : un texte collé depuis une page
// web arrive avec ses balises, et ce qui est synchronisé d'un appareil à
// l'autre est relu tel quel. La politique de sécurité de la page interdit déjà
// tout script en ligne ; le nettoyage est la seconde barrière, et il ne coûte
// rien. La seconde est la tenue : un collage depuis Word amène des centaines
// de `<span style="mso-…">` qui rendent le document impossible à reprendre.
//
// L'analyse est confiée au navigateur (`DOMParser`) : un document ainsi lu est
// inerte — ni script exécuté, ni image chargée — et c'est le seul analyseur
// qui lise le HTML exactement comme il sera affiché. Un nettoyage par
// expressions régulières se contourne ; celui-ci parcourt l'arbre réel.

import { renderTeX } from '../ui.js';
import { segmentsDe } from './mathraining-texte.js';

// Balises conservées telles quelles.
const GARDEES = new Set([
  'P', 'BR', 'H1', 'H2', 'H3', 'STRONG', 'B', 'EM', 'I', 'U', 'S', 'STRIKE',
  'UL', 'OL', 'LI', 'BLOCKQUOTE', 'A', 'IMG', 'HR', 'PRE', 'CODE', 'SUB', 'SUP',
  'TABLE', 'THEAD', 'TBODY', 'TR', 'TH', 'TD', 'SPAN',
]);
// Balises supprimées avec tout ce qu'elles contiennent.
const RETIREES = new Set([
  'SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'LINK', 'META', 'TITLE', 'HEAD',
  'SVG', 'MATH', 'FORM', 'INPUT', 'BUTTON', 'TEXTAREA', 'SELECT', 'OPTION',
  'VIDEO', 'AUDIO', 'CANVAS', 'NOSCRIPT', 'TEMPLATE', 'FRAME', 'FRAMESET', 'APPLET',
]);
// Tout le reste (FONT, SECTION, ARTICLE…) est défait : la balise part, son
// contenu reste. Les titres profonds sont ramenés au dernier niveau proposé.
const RENOMMEES = { H4: 'H3', H5: 'H3', H6: 'H3' };
const BLOCS = new Set(['P', 'H1', 'H2', 'H3', 'LI', 'BLOCKQUOTE', 'TD', 'TH', 'PRE']);
const ALIGNEMENTS = new Set(['left', 'center', 'right', 'justify']);

const IMAGE_SURE = /^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/=]+$/;
const LIEN_SUR = /^(https?:\/\/|mailto:)/i;

function attributs(element) {
  const nom = element.tagName;
  const garder = {};
  if (nom === 'A') {
    const href = element.getAttribute('href') || '';
    if (LIEN_SUR.test(href)) Object.assign(garder, { href, target: '_blank', rel: 'noreferrer' });
  } else if (nom === 'IMG') {
    const src = element.getAttribute('src') || '';
    if (IMAGE_SURE.test(src)) {
      garder.src = src;
      garder.alt = element.getAttribute('alt') || '';
      const largeur = parseInt(element.getAttribute('width'), 10);
      if (largeur > 0 && largeur < 4000) garder.width = String(largeur);
    }
  } else if (nom === 'TD' || nom === 'TH') {
    for (const a of ['colspan', 'rowspan']) {
      const n = parseInt(element.getAttribute(a), 10);
      if (n > 1 && n < 50) garder[a] = String(n);
    }
  } else if (nom === 'SPAN') {
    // Le seul <span> admis est celui d'une formule ; son contenu (le rendu
    // KaTeX) n'est jamais enregistré, il est refait à partir de `data-tex`.
    garder.class = 'doc-formule';
    garder['data-tex'] = element.getAttribute('data-tex') || '';
    if (element.hasAttribute('data-bloc')) garder['data-bloc'] = '';
    garder.contenteditable = 'false';
  }
  if (BLOCS.has(nom)) {
    const alignement = String(element.style?.textAlign || '').toLowerCase();
    if (ALIGNEMENTS.has(alignement) && alignement !== 'left') garder.style = `text-align: ${alignement}`;
  }
  for (const a of [...element.attributes]) element.removeAttribute(a.name);
  for (const [a, v] of Object.entries(garder)) element.setAttribute(a, v);
}

function nettoyerNoeud(noeud, doc) {
  for (const enfant of [...noeud.childNodes]) {
    if (enfant.nodeType === 3) continue; // texte
    if (enfant.nodeType !== 1) { enfant.remove(); continue; } // commentaires, etc.
    let element = enfant;
    const nom = element.tagName;

    if (RETIREES.has(nom)) { element.remove(); continue; }

    if (RENOMMEES[nom]) {
      const remplacant = doc.createElement(RENOMMEES[nom]);
      while (element.firstChild) remplacant.append(element.firstChild);
      element.replaceWith(remplacant);
      element = remplacant;
    }

    const formule = element.tagName === 'SPAN' && element.classList.contains('doc-formule');
    const image = element.tagName === 'IMG';
    const lien = element.tagName === 'A';

    if (!GARDEES.has(element.tagName) || (element.tagName === 'SPAN' && !formule)) {
      // Un <div> sans bloc à l'intérieur est un paragraphe qui s'ignore — c'est
      // ce que produisent la plupart des collages. Sinon on défait la balise.
      const enBloc = element.tagName === 'DIV'
        && !element.querySelector('p, h1, h2, h3, h4, h5, h6, li, blockquote, pre, ul, ol, table, div, hr, section, article');
      if (enBloc && element.textContent.trim()) {
        const p = doc.createElement('p');
        while (element.firstChild) p.append(element.firstChild);
        element.replaceWith(p);
        nettoyerNoeud(p, doc);
      } else {
        nettoyerNoeud(element, doc);
        element.replaceWith(...element.childNodes);
      }
      continue;
    }

    attributs(element);
    if (formule) { element.textContent = ''; continue; }
    // Une image dont la source n'est pas admise, un lien sans adresse sûre :
    // l'image disparaît, le lien redevient du texte.
    if (image && !element.hasAttribute('src')) { element.remove(); continue; }
    nettoyerNoeud(element, doc);
    if (lien && !element.hasAttribute('href')) element.replaceWith(...element.childNodes);
  }
}

/**
 * Le HTML reçu, réduit au jeu de balises d'un document. Les formules en
 * ressortent vides : c'est `hydrater` qui les rend, à l'affichage.
 */
export function nettoyer(html) {
  // Les attributs `on…=` sont neutralisés avant l'analyse. Ce n'est pas la
  // barrière — le parcours de l'arbre retire tout attribut non admis, celui-là
  // comme les autres — mais le navigateur consigne une violation de la politique
  // de sécurité dès qu'il *lit* un tel attribut, même dans un document inerte.
  // Sans ce passage, coller une page web remplirait la console d'erreurs.
  const source = String(html || '').replace(/(<[^>]*?s)on[a-z]+(s*=)/gi, '$1data-retire$2');
  const doc = new DOMParser().parseFromString(`<!doctype html><body>${source}`, 'text/html');
  nettoyerNoeud(doc.body, doc);
  return doc.body.innerHTML;
}

/** Ce qu'on enregistre : le contenu de la page d'édition, nettoyé. */
export const serialiser = (page) => nettoyer(page.innerHTML);

/**
 * Rend les formules d'une page (ou d'un fragment) à partir de leur `data-tex`.
 * Celle qu'on est en train d'écrire (`.doc-edition`) est laissée telle quelle :
 * la rendre effacerait le champ de saisie sous les doigts.
 */
export function hydrater(racine) {
  for (const formule of racine.querySelectorAll('span.doc-formule:not(.doc-edition)')) {
    formule.setAttribute('contenteditable', 'false');
    formule.innerHTML = renderTeX(formule.dataset.tex || '', formule.hasAttribute('data-bloc'));
  }
}

const echapperAttribut = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/** Le HTML d'une formule, prêt à insérer. */
export const htmlFormule = (tex, bloc = false) => (
  `<span class="doc-formule" data-tex="${echapperAttribut(tex)}"${bloc ? ' data-bloc=""' : ''} contenteditable="false"></span>`
);

/** Un tableau vide de `lignes` × `colonnes`, première ligne en en-tête. */
export function htmlTableau(lignes = 3, colonnes = 3) {
  const rangee = (balise) => `<tr>${`<${balise}><br></${balise}>`.repeat(colonnes)}</tr>`;
  return `<table><tbody>${rangee('th')}${rangee('td').repeat(Math.max(0, lignes - 1))}</tbody></table><p><br></p>`;
}

// --- Écrire du LaTeX au fil du texte -------------------------------------------------
//
// Dans la page, taper `$` ouvre une formule (voir `formule-edition.js`). Mais un
// clavier de téléphone ne signale pas toujours la touche : le `$` arrive alors
// comme du texte ordinaire. Ces deux fonctions rattrapent ce cas, et le collage
// d'un texte écrit dans l'éditeur LaTeX. Pures, elles se testent sous Node.

const espaceOuDollar = /[\s$]/;

/**
 * La formule qui vient d'être **refermée** à la fin de `avant` — le texte situé
 * avant le curseur —, ou `null`. `$…$` donne une formule dans le texte, `$$…$$`
 * une formule centrée. Comme sur Mathraining, `\$` est un dollar et n'ouvre rien.
 * Une formule ne commence ni ne finit par une espace : « 5 $ et 10 $ » reste du
 * texte.
 */
export function formuleTapee(avant) {
  const s = String(avant || '');
  if (!s.endsWith('$') || s.endsWith('\\$')) return null;

  if (s.endsWith('$$')) {
    const ouvre = s.lastIndexOf('$$', s.length - 3);
    if (ouvre < 0 || s[ouvre - 1] === '\\' || s[ouvre - 1] === '$') return null;
    const tex = s.slice(ouvre + 2, -2);
    if (!tex.trim() || tex.includes('$')) return null;
    return { debut: ouvre, tex: tex.trim(), bloc: true };
  }

  const ouvre = s.lastIndexOf('$', s.length - 2);
  if (ouvre < 0 || s[ouvre - 1] === '\\' || s[ouvre - 1] === '$' || s[ouvre + 1] === '$') return null;
  const tex = s.slice(ouvre + 1, -1);
  if (!tex || tex.includes('\n') || espaceOuDollar.test(tex[0]) || espaceOuDollar.test(tex[tex.length - 1])) return null;
  return { debut: ouvre, tex, bloc: false };
}

const echapperTexte = (t) => t.replace(/\\\$/g, '$').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

/**
 * Le HTML d'un texte collé qui contient des formules — `$…$`, `$$…$$`, `\(…\)`
 * ou `\[…\]`, lues comme dans l'éditeur LaTeX. Les lignes vides séparent les
 * paragraphes, un retour simple devient un saut de ligne. `null` s'il n'y a
 * aucune formule refermée : le collage ordinaire du navigateur fait alors
 * aussi bien.
 */
export function htmlDepuisTexte(texte) {
  const s = String(texte || '').replace(/\r\n?/g, '\n');
  const segments = segmentsDe(s);
  if (!segments.some((seg) => seg.type === 'math' && !seg.ouvert)) return null;
  let html = '';
  for (const seg of segments) {
    const brut = s.slice(seg.debut, seg.fin);
    if (seg.type === 'math' && !seg.ouvert) {
      const tex = brut.slice(seg.ouvre.length, brut.length - seg.ferme.length).trim();
      if (tex) html += htmlFormule(tex, seg.affiche);
    } else {
      html += echapperTexte(brut).replace(/\n/g, '<br>');
    }
  }
  return html.split(/(?:\s*<br>\s*){2,}/)
    .map((p) => p.replace(/^(?:<br>)+|(?:<br>)+$/g, '').trim())
    .filter(Boolean)
    .map((p) => `<p>${p}</p>`)
    .join('');
}

/** Texte brut d'un document, pour la recherche et les comptes. */
export function texteDe(html) {
  const doc = new DOMParser().parseFromString(`<!doctype html><body>${String(html || '')}`, 'text/html');
  for (const f of doc.body.querySelectorAll('span.doc-formule')) f.textContent = ` ${f.getAttribute('data-tex') || ''} `;
  return doc.body.textContent.replace(/\s+/g, ' ').trim();
}

/**
 * Réduit une image à une largeur raisonnable et la rend en data: URI. Les
 * documents sont synchronisés entre appareils : une photo de 6 Mo collée telle
 * quelle alourdirait chaque échange, pour un détail qu'aucune page n'affiche.
 */
export function reduireImage(fichier, largeurMax = 1400) {
  return new Promise((resoudre, rejeter) => {
    const url = URL.createObjectURL(fichier);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      const echelle = Math.min(1, largeurMax / image.naturalWidth);
      const toile = document.createElement('canvas');
      toile.width = Math.round(image.naturalWidth * echelle);
      toile.height = Math.round(image.naturalHeight * echelle);
      const dessin = toile.getContext('2d');
      // Fond blanc : un PNG transparent rendu en JPEG sortirait sur fond noir.
      dessin.fillStyle = '#fff';
      dessin.fillRect(0, 0, toile.width, toile.height);
      dessin.drawImage(image, 0, 0, toile.width, toile.height);
      // Un petit PNG (schéma, capture) reste net ; au-delà, le JPEG l'emporte.
      const png = fichier.type === 'image/png' && fichier.size < 350_000 && echelle === 1;
      resoudre({
        src: png ? toile.toDataURL('image/png') : toile.toDataURL('image/jpeg', 0.86),
        largeur: toile.width,
      });
    };
    image.onerror = () => { URL.revokeObjectURL(url); rejeter(new Error('image illisible')); };
    image.src = url;
  });
}
