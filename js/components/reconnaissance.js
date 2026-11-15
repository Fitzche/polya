// Reconnaissance d'une formule mathématique sur une image, **en local**.
//
// Modèle : Pix2Text-MFR (breezedeus, licence MIT), architecture TrOCR — un
// encodeur d'image (ViT, 384×384) et un décodeur autorégressif qui produit du
// LaTeX jeton par jeton. Il tourne dans la fenêtre avec onnxruntime-web (WASM),
// donc sans réseau ni coût, ~118 Mo de modèles livrés à côté de l'application.
// Testé sur l'image d'exemple du projet : sortie exacte (106 jetons, ~16 s
// sans cache de décodeur — le coût est quadratique en longueur, une formule
// courante tient en 3 à 8 s).
//
// Les parties pures (table du BPE, décodage, nettoyage, normalisation des
// pixels) sont testées sous Node ; `Reconnaisseur` est le seul objet qui touche
// à ORT et au canvas.

// --- BPE « byte level » (GPT-2) --------------------------------------------------
//
// Le vocabulaire n'est pas en caractères mais en octets déguisés : chaque
// octet est représenté par un caractère imprimable, et un jeton est une suite
// de ces caractères. Décoder = retrouver les octets, puis lire de l'UTF-8.

export function tableOctets() {
  const octets = [];
  for (let b = 33; b <= 126; b += 1) octets.push(b);
  for (let b = 161; b <= 172; b += 1) octets.push(b);
  for (let b = 174; b <= 255; b += 1) octets.push(b);
  const cars = octets.slice();
  let n = 0;
  for (let b = 0; b < 256; b += 1) {
    if (!octets.includes(b)) { octets.push(b); cars.push(256 + n); n += 1; }
  }
  const table = new Map();
  octets.forEach((b, i) => table.set(String.fromCharCode(cars[i]), b));
  return table;
}

/** Vocabulaire inversé (id → jeton) à partir de tokenizer.json. */
export function vocabulaire(tokenizer) {
  const inv = [];
  for (const [jeton, id] of Object.entries(tokenizer.model.vocab)) inv[id] = jeton;
  for (const a of tokenizer.added_tokens || []) inv[a.id] = a.content;
  return inv;
}

const SPECIAUX = new Set([0, 1, 2, 3, 4]);   // <pad> <s> </s> <unk> <mask>

export function decoderJetons(ids, inv, table = tableOctets()) {
  const octets = [];
  for (const id of ids) {
    if (SPECIAUX.has(id) || !inv[id]) continue;
    for (const ch of inv[id]) octets.push(table.get(ch) ?? 63);
  }
  return new TextDecoder().decode(Uint8Array.from(octets));
}

// --- Nettoyage du LaTeX produit --------------------------------------------------
//
// Le modèle écrit un espace entre chaque jeton : `{ \cal L } _ { e y e l i d }`.
// On retire ceux qui ne changent rien au sens, en gardant l'espace qui sépare
// une commande d'une lettre (`\cal L`, pas `\calL`). `\cal` devient `\mathcal`,
// que KaTeX comme MathJax comprennent.

export function nettoyerLatex(brut) {
  let s = String(brut || '').trim();
  s = s.replace(/\{\s*\\cal\s+([A-Za-z])\s*\}/g, '\\mathcal{$1}').replace(/\\cal\b/g, '\\mathcal');
  s = s.replace(/\\,\s*\}/g, '}');
  let out = '';
  for (let i = 0; i < s.length; i += 1) {
    const c = s[i];
    if (c !== ' ') { out += c; continue; }
    const avant = out.match(/\\[A-Za-z]+$/);
    const apres = s[i + 1];
    // Après une commande alphabétique, l'espace tient les lettres à distance.
    if (avant && /[A-Za-z]/.test(apres || '')) out += ' ';
  }
  return out.replace(/\s+/g, ' ').trim();
}

// --- Pixels ---------------------------------------------------------------------------

export const TAILLE = 384;

/**
 * RGBA (canvas 384×384) → tenseur [3, 384, 384] normalisé comme le processeur
 * TrOCR : x/255, puis (x - 0,5) / 0,5. Plans de couleur séparés (CHW).
 */
export function normaliserPixels(rgba, taille = TAILLE) {
  const n = taille * taille;
  const px = new Float32Array(3 * n);
  for (let i = 0; i < n; i += 1) {
    for (let c = 0; c < 3; c += 1) px[c * n + i] = (rgba[i * 4 + c] / 255 - 0.5) / 0.5;
  }
  return px;
}

// --- Exécution -------------------------------------------------------------------------

export class Reconnaisseur {
  constructor({ ort, api }) {
    this.ort = ort;
    this.api = api;
    this.pret = null;
  }

  /** Charge WASM, modèles et vocabulaire, une seule fois. */
  charger(onProgres = () => {}) {
    if (this.pret) return this.pret;
    this.pret = (async () => {
      const { ort, api } = this;
      onProgres('Moteur…');
      const [wasm, mjs] = await Promise.all([api.mfr.fichier('wasm'), api.mfr.fichier('mjs')]);
      // La page est en file:// : `fetch` n'y lit rien, on livre donc les
      // fichiers du moteur sous forme d'URL blob. Un seul fil : pas de
      // Worker, donc pas d'isolation d'origine à négocier.
      ort.env.wasm.numThreads = 1;
      ort.env.wasm.wasmPaths = {
        wasm: URL.createObjectURL(new Blob([wasm], { type: 'application/wasm' })),
        mjs: URL.createObjectURL(new Blob([mjs], { type: 'text/javascript' })),
      };
      onProgres('Encodeur (87 Mo)…');
      const encodeur = await ort.InferenceSession.create(new Uint8Array(await api.mfr.fichier('encodeur')));
      onProgres('Décodeur (30 Mo)…');
      const decodeur = await ort.InferenceSession.create(new Uint8Array(await api.mfr.fichier('decodeur')));
      const tokenizer = JSON.parse(new TextDecoder().decode(await api.mfr.fichier('tokenizer')));
      this.inv = vocabulaire(tokenizer);
      this.table = tableOctets();
      this.encodeur = encodeur;
      this.decodeur = decodeur;
    })();
    this.pret.catch(() => { this.pret = null; });
    return this.pret;
  }

  /**
   * @param {CanvasImageSource} image  image ou canvas, déjà recadrée
   * @returns {Promise<{ latex: string, brut: string, jetons: number, ms: number }>}
   */
  async reconnaitre(image, { maxJetons = 384, onProgres = () => {} } = {}) {
    await this.charger(onProgres);
    const { ort } = this;
    const t0 = performance.now();
    const canvas = document.createElement('canvas');
    canvas.width = TAILLE;
    canvas.height = TAILLE;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, TAILLE, TAILLE);
    // Le processeur du modèle étire à 384×384 sans garder les proportions :
    // on fait pareil, c'est ainsi qu'il a été entraîné.
    ctx.drawImage(image, 0, 0, TAILLE, TAILLE);
    const px = normaliserPixels(ctx.getImageData(0, 0, TAILLE, TAILLE).data);

    onProgres('Lecture de l\'image…');
    const sortie = await this.encodeur.run({ pixel_values: new ort.Tensor('float32', px, [1, 3, TAILLE, TAILLE]) });
    const cache = sortie.last_hidden_state;

    const ids = [2];   // jeton de départ du décodeur (= fin de séquence, convention TrOCR)
    for (let k = 0; k < maxJetons; k += 1) {
      const feeds = {
        input_ids: new ort.Tensor('int64', BigInt64Array.from(ids.map(BigInt)), [1, ids.length]),
        encoder_hidden_states: cache,
      };
      const { logits } = await this.decodeur.run(feeds);
      const V = logits.dims[2];
      const base = (ids.length - 1) * V;
      let meilleur = 0;
      for (let i = 1; i < V; i += 1) if (logits.data[base + i] > logits.data[base + meilleur]) meilleur = i;
      ids.push(meilleur);
      if (meilleur === 2) break;
      if (k % 4 === 0) onProgres(`Transcription… ${k + 1} jeton(s)`);
    }
    const brut = decoderJetons(ids, this.inv, this.table);
    return { brut, latex: nettoyerLatex(brut), jetons: ids.length, ms: Math.round(performance.now() - t0) };
  }
}
