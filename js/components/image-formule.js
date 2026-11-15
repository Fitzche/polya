// Fenêtre « Image → LaTeX » : choisir ou coller une image, recadrer la
// formule à la souris, lancer la reconnaissance locale, relire le résultat
// et l'insérer. Le recadrage n'est pas un luxe : le modèle lit **une**
// formule, pas une page — sur une photo de brouillon il faut lui montrer
// laquelle.

import { el, clear, modal, toast, renderTeX } from '../ui.js';
import { api } from '../state.js';
import { Reconnaisseur } from './reconnaissance.js';
import { MACROS_MATHRAINING } from './mathraining-texte.js';

let moteur = null;

// onnxruntime-web n'est chargé qu'au premier usage : 370 Ko de script et un
// moteur WASM ne servent à rien à qui n'ouvre jamais cette fenêtre.
function chargerOrt() {
  if (window.ort) return Promise.resolve(window.ort);
  return new Promise((resoudre, rejeter) => {
    const script = el('script', { src: 'vendor/ort/ort.min.js' });
    script.addEventListener('load', () => resoudre(window.ort));
    script.addEventListener('error', () => rejeter(new Error('onnxruntime-web introuvable')));
    document.head.append(script);
  });
}

async function obtenirMoteur() {
  if (moteur) return moteur;
  if (!await api.mfr.disponible()) throw new Error('modèle de reconnaissance absent (dossier modeles/mfr)');
  moteur = new Reconnaisseur({ ort: await chargerOrt(), api });
  return moteur;
}

/** Image (Blob/File) → HTMLImageElement chargée. */
function lireImage(blob) {
  return new Promise((resoudre, rejeter) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resoudre(img); };
    img.onerror = () => { URL.revokeObjectURL(url); rejeter(new Error('image illisible')); };
    img.src = url;
  });
}

/** Le premier fichier image d'un presse-papiers ou d'un dépôt, sinon null. */
export function imageDe(dataTransfer) {
  for (const item of dataTransfer?.items || []) {
    if (item.kind === 'file' && item.type.startsWith('image/')) return item.getAsFile();
  }
  for (const f of dataTransfer?.files || []) if (f.type.startsWith('image/')) return f;
  return null;
}

/**
 * @param {object} o
 * @param {Blob} [o.image]                image déjà connue (collée, déposée)
 * @param {(latex: string, affiche: boolean) => void} o.onInserer
 */
export function ouvrirReconnaissance({ image = null, onInserer }) {
  const corps = el('div', { class: 'rf' });
  const zone = el('div', { class: 'rf-zone' });
  const resultat = el('div', { class: 'rf-resultat', hidden: true });
  const etat = el('div', { class: 'faint rf-etat' });
  corps.append(zone, etat, resultat);

  let img = null;
  let cadre = null;   // { x, y, w, h } dans les pixels de l'image d'origine

  const montrerChoix = () => {
    clear(zone);
    const entree = el('input', { type: 'file', accept: 'image/*', hidden: true });
    entree.addEventListener('change', () => { if (entree.files[0]) charger(entree.files[0]); });
    zone.append(el('div', { class: 'rf-depot' },
      el('div', { class: 'big' }, '📷'),
      el('p', {}, 'Dépose une image ici, colle-la (Ctrl+V), ou'),
      el('button', { class: 'btn btn-primary', onClick: () => entree.click() }, 'Choisir une image…'),
      entree,
      el('p', { class: 'faint', style: { marginTop: '10px' } },
        'Une formule à la fois : tu pourras recadrer avant de lancer la lecture. '
        + 'Tout se passe sur cet ordinateur — rien n\'est envoyé.')));
  };

  const montrerImage = () => {
    clear(zone);
    const maxL = 720;
    const maxH = 380;
    const echelle = Math.min(1, maxL / img.naturalWidth, maxH / img.naturalHeight);
    const canvas = el('canvas', { class: 'rf-canvas', width: Math.round(img.naturalWidth * echelle), height: Math.round(img.naturalHeight * echelle) });
    const ctx = canvas.getContext('2d');
    cadre = { x: 0, y: 0, w: img.naturalWidth, h: img.naturalHeight };

    const peindre = () => {
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      if (cadre.w < img.naturalWidth || cadre.h < img.naturalHeight) {
        ctx.fillStyle = 'rgba(0,0,0,.45)';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, cadre.x, cadre.y, cadre.w, cadre.h,
          cadre.x * echelle, cadre.y * echelle, cadre.w * echelle, cadre.h * echelle);
        ctx.strokeStyle = '#3ee9a4';
        ctx.lineWidth = 2;
        ctx.strokeRect(cadre.x * echelle, cadre.y * echelle, cadre.w * echelle, cadre.h * echelle);
      }
    };

    // Recadrage à la souris : un glisser dessine le rectangle.
    let depart = null;
    const position = (e) => {
      const r = canvas.getBoundingClientRect();
      return { x: Math.max(0, Math.min(canvas.width, e.clientX - r.left)), y: Math.max(0, Math.min(canvas.height, e.clientY - r.top)) };
    };
    canvas.addEventListener('mousedown', (e) => { depart = position(e); });
    canvas.addEventListener('mousemove', (e) => {
      if (!depart) return;
      const p = position(e);
      const x0 = Math.min(depart.x, p.x) / echelle;
      const y0 = Math.min(depart.y, p.y) / echelle;
      cadre = { x: Math.round(x0), y: Math.round(y0), w: Math.round(Math.abs(p.x - depart.x) / echelle), h: Math.round(Math.abs(p.y - depart.y) / echelle) };
      peindre();
    });
    const finir = () => {
      if (!depart) return;
      depart = null;
      if (cadre.w < 8 || cadre.h < 8) { cadre = { x: 0, y: 0, w: img.naturalWidth, h: img.naturalHeight }; peindre(); }
    };
    canvas.addEventListener('mouseup', finir);
    canvas.addEventListener('mouseleave', finir);
    peindre();

    zone.append(canvas,
      el('div', { class: 'row', style: { marginTop: '8px', gap: '8px' } },
        el('span', { class: 'faint grow' }, 'Glisse sur l\'image pour ne garder que la formule.'),
        el('button', { class: 'btn btn-small', onClick: montrerChoix }, 'Autre image'),
        el('button', { class: 'btn btn-small btn-primary rf-lancer', onClick: lancer }, '⌕ Reconnaître')));
  };

  async function charger(blob) {
    try {
      img = await lireImage(blob);
      resultat.hidden = true;
      etat.textContent = '';
      montrerImage();
    } catch (err) { toast(String(err.message || err), 'warn'); }
  }

  async function lancer() {
    const bouton = corps.querySelector('.rf-lancer');
    if (bouton) bouton.disabled = true;
    try {
      const m = await obtenirMoteur();
      const decoupe = document.createElement('canvas');
      decoupe.width = cadre.w;
      decoupe.height = cadre.h;
      decoupe.getContext('2d').drawImage(img, cadre.x, cadre.y, cadre.w, cadre.h, 0, 0, cadre.w, cadre.h);
      const r = await m.reconnaitre(decoupe, { onProgres: (t) => { etat.textContent = t; } });
      etat.textContent = `${r.jetons} jeton(s) en ${(r.ms / 1000).toFixed(1)} s — relis avant d'insérer : le modèle se trompe parfois de symbole.`;
      montrerResultat(r.latex);
    } catch (err) {
      etat.textContent = '';
      toast(`Reconnaissance impossible : ${err.message || err}`, 'warn', 6000);
    } finally { if (bouton) bouton.disabled = false; }
  }

  function montrerResultat(latex) {
    clear(resultat);
    resultat.hidden = false;
    const champ = el('textarea', { class: 'rf-latex mono', rows: '3', spellcheck: 'false' });
    champ.value = latex;
    const apercu = el('div', { class: 'rf-apercu' });
    const rendre = () => { apercu.innerHTML = renderTeX(champ.value, true, MACROS_MATHRAINING); };
    champ.addEventListener('input', rendre);
    rendre();
    resultat.append(
      el('div', { class: 'ed-col-titre' }, 'LaTeX reconnu — modifiable'),
      champ, apercu,
      el('div', { class: 'row', style: { gap: '8px', marginTop: '8px' } },
        el('button', { class: 'btn btn-small', onClick: async () => { await navigator.clipboard.writeText(champ.value); toast('LaTeX copié.'); } }, '⧉ Copier'),
        el('span', { class: 'spacer' }),
        el('button', { class: 'btn btn-small', onClick: () => { onInserer(champ.value, false); fermer(); } }, 'Insérer en ligne $…$'),
        el('button', { class: 'btn btn-small btn-primary', onClick: () => { onInserer(champ.value, true); fermer(); } }, 'Insérer hors ligne $$…$$')));
  }

  // Coller ou déposer directement dans la fenêtre.
  const onColler = (e) => { const f = imageDe(e.clipboardData); if (f) { e.preventDefault(); charger(f); } };
  corps.addEventListener('dragover', (e) => e.preventDefault());
  corps.addEventListener('drop', (e) => { e.preventDefault(); const f = imageDe(e.dataTransfer); if (f) charger(f); });
  document.addEventListener('paste', onColler);

  const { close } = modal('Image → LaTeX', corps, {
    width: '800px',
    actions: [{ label: 'Fermer' }],
    onClose: () => document.removeEventListener('paste', onColler),
  });
  const fermer = close;

  if (image) charger(image);
  else montrerChoix();
}
