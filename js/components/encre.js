// Encre : traits manuscrits vectoriels, avec pression, gomme et lasso.
//
// Un trait est { points: [[x, y, pression], …], couleur, epaisseur, outil }.
// On stocke des vecteurs, pas des pixels : quelques kilo-octets par croquis,
// un rendu net à tout zoom, et l'annulation trait par trait.
//
// La partie pure — géométrie, sélection, déplacement — est testée sous Node ;
// `carteCroquis` est la seule fonction qui touche au DOM. Les évènements de
// pointeur distinguent stylo, souris et doigt : stylo et souris dessinent, le
// doigt est laissé au mur pour se déplacer.

import { el, confirmDialog } from '../ui.js';

export const COULEURS = ['#f2f7fb', '#3ee9a4', '#6cb2ff', '#ffc93f', '#ff8093'];
export const COULEURS_CLAIR = ['#12202f', '#0a8a5c', '#1f5fb8', '#a85f00', '#c8304d'];
export const EPAISSEURS = [2, 4, 8];

// --- Géométrie pure ------------------------------------------------------------------

/** Épaisseur d'un segment selon la pression (0,5 par défaut pour une souris). */
export const epaisseurPour = (base, pression) => base * (0.45 + 1.1 * (Number.isFinite(pression) ? pression : 0.5));

/** Écarte les points trop proches : moins de stockage, pas de perte visible. */
export function simplifier(points, tolerance = 0.8) {
  if (points.length < 3) return points;
  const out = [points[0]];
  for (let i = 1; i < points.length - 1; i += 1) {
    const [x, y] = points[i];
    const [px, py] = out[out.length - 1];
    if (Math.hypot(x - px, y - py) >= tolerance) out.push(points[i]);
  }
  out.push(points[points.length - 1]);
  return out;
}

export function distancePointSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const l2 = dx * dx + dy * dy;
  if (l2 === 0) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/** Le trait passe-t-il à moins de `rayon` du point ? (gomme) */
export function traitTouche(trait, x, y, rayon) {
  const pts = trait.points;
  if (pts.length === 1) return Math.hypot(pts[0][0] - x, pts[0][1] - y) <= rayon + trait.epaisseur;
  for (let i = 1; i < pts.length; i += 1) {
    if (distancePointSegment(x, y, pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]) <= rayon + trait.epaisseur / 2) return true;
  }
  return false;
}

export function pointDansPolygone(x, y, poly) {
  let dedans = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i, i += 1) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) dedans = !dedans;
  }
  return dedans;
}

/** Indices des traits dont la majorité des points est dans le lasso. */
export function traitsDansLasso(traits, polygone) {
  if (polygone.length < 3) return [];
  const out = [];
  traits.forEach((t, i) => {
    const dedans = t.points.filter(([x, y]) => pointDansPolygone(x, y, polygone)).length;
    if (dedans * 2 >= t.points.length) out.push(i);
  });
  return out;
}

export function boiteDe(traits) {
  let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
  for (const t of traits) for (const [x, y] of t.points) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  return Number.isFinite(x0) ? { x0, y0, x1, y1 } : null;
}

export function deplacerTraits(traits, dx, dy) {
  return traits.map((t) => ({ ...t, points: t.points.map(([x, y, p]) => [x + dx, y + dy, p]) }));
}

// --- Rendu -------------------------------------------------------------------------------

function tracerTrait(ctx, t) {
  const pts = t.points;
  ctx.strokeStyle = t.couleur;
  ctx.fillStyle = t.couleur;
  ctx.globalAlpha = t.outil === 'surligneur' ? 0.35 : 1;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (pts.length === 1) {
    ctx.beginPath();
    ctx.arc(pts[0][0], pts[0][1], epaisseurPour(t.epaisseur, pts[0][2]) / 2, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  // Un segment par paire de points, chacun à son épaisseur : les bouts ronds
  // masquent les raccords, et la pression se voit le long du trait.
  for (let i = 1; i < pts.length; i += 1) {
    ctx.lineWidth = t.outil === 'surligneur' ? t.epaisseur * 3 : epaisseurPour(t.epaisseur, (pts[i - 1][2] + pts[i][2]) / 2);
    ctx.beginPath();
    ctx.moveTo(pts[i - 1][0], pts[i - 1][1]);
    ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

export function rendre(ctx, traits, { largeur, hauteur, selection = new Set(), lasso = null, fond = null } = {}) {
  ctx.clearRect(0, 0, largeur, hauteur);
  if (fond) { ctx.fillStyle = fond; ctx.fillRect(0, 0, largeur, hauteur); }
  traits.forEach((t, i) => {
    tracerTrait(ctx, t);
    if (selection.has(i)) {
      const b = boiteDe([t]);
      ctx.save();
      ctx.strokeStyle = '#3ee9a4';
      ctx.setLineDash([4, 3]);
      ctx.lineWidth = 1;
      ctx.strokeRect(b.x0 - 4, b.y0 - 4, b.x1 - b.x0 + 8, b.y1 - b.y0 + 8);
      ctx.restore();
    }
  });
  if (lasso && lasso.length > 1) {
    ctx.save();
    ctx.strokeStyle = '#3ee9a4';
    ctx.setLineDash([5, 4]);
    ctx.lineWidth = 1;
    ctx.beginPath();
    lasso.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.stroke();
    ctx.restore();
  }
}

// --- La carte ------------------------------------------------------------------------------

/**
 * @param {object} spec  { traits, outil, couleur, epaisseur }  — mutée en place
 * @param {object} o
 * @param {() => void} o.onChange
 * @param {() => number} o.echelle        zoom courant du mur
 * @param {(e: PointerEvent) => void} [o.panDepuis]  un doigt sur le croquis déplace le mur
 * @param {(blob: Blob) => void} [o.onLire]          lire une formule dans l'encre
 */
export function carteCroquis(spec, { onChange = () => {}, echelle = () => 1, panDepuis = null, onLire = null } = {}) {
  spec.traits = spec.traits || [];
  spec.outil = spec.outil || 'stylo';
  spec.couleur = spec.couleur ?? 0;
  spec.epaisseur = spec.epaisseur ?? 1;

  const canvas = el('canvas', { class: 'encre-canvas', tabindex: '0' });
  const ctx = canvas.getContext('2d', { desynchronized: true });
  const palette = el('div', { class: 'encre-palette' });
  const corps = el('div', { class: 'encre' }, palette, canvas);

  let taille = { l: 300, h: 200 };
  let selection = new Set();
  let lasso = null;
  let enCours = null;       // trait en cours de tracé
  let deplacement = null;   // déplacement d'une sélection
  const annules = [];       // pile de rétablissement

  const theme = () => (document.documentElement.dataset.theme === 'clair' ? 'clair' : 'sombre');
  const couleurs = () => (theme() === 'clair' ? COULEURS_CLAIR : COULEURS);
  const couleurCourante = () => couleurs()[spec.couleur % couleurs().length];

  // Coordonnées locales, en pixels non zoomés : le canvas est dans une toile
  // transformée, son rectangle à l'écran est donc déjà multiplié par le zoom.
  const local = (e) => {
    const r = canvas.getBoundingClientRect();
    const z = echelle() || 1;
    return [(e.clientX - r.left) / z, (e.clientY - r.top) / z, e.pointerType === 'pen' ? e.pressure : 0.5];
  };

  const repeindre = () => {
    const dpr = (window.devicePixelRatio || 1) * Math.min(3, Math.max(1, echelle() || 1));
    if (canvas.width !== Math.round(taille.l * dpr) || canvas.height !== Math.round(taille.h * dpr)) {
      canvas.width = Math.round(taille.l * dpr);
      canvas.height = Math.round(taille.h * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    rendre(ctx, spec.traits, { largeur: taille.l, hauteur: taille.h, selection, lasso });
  };

  const observateur = new ResizeObserver((entrees) => {
    for (const e of entrees) if (e.contentRect.width > 0) { taille = { l: e.contentRect.width, h: e.contentRect.height }; repeindre(); }
  });
  observateur.observe(canvas);
  // Mesure immédiate : l'observateur reste muet tant que la fenêtre est masquée.
  const mesurer = () => {
    const r = canvas.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) { taille = { l: r.width, h: r.height }; repeindre(); return true; }
    return false;
  };
  if (!mesurer()) setTimeout(mesurer, 0);

  const changer = () => { onChange(); };

  // --- Outils
  const outils = [
    ['stylo', '✎', 'Stylo'], ['surligneur', '▬', 'Surligneur'], ['gomme', '◌', 'Gomme (ou le dos du stylo)'], ['lasso', '⌒', 'Lasso (ou le bouton du stylo) : sélectionner, déplacer, supprimer'],
  ];
  const peindrePalette = () => {
    palette.textContent = '';
    for (const [id, icone, titre] of outils) {
      palette.append(el('button', { class: `encre-outil${spec.outil === id ? ' on' : ''}`, title: titre, onPointerdown: (e) => e.stopPropagation(), onClick: () => { spec.outil = id; peindrePalette(); } }, icone));
    }
    palette.append(el('span', { class: 'encre-sep' }));
    couleurs().forEach((c, i) => palette.append(el('button', {
      class: `encre-couleur${spec.couleur === i ? ' on' : ''}`, style: { background: c }, title: 'Couleur',
      onPointerdown: (e) => e.stopPropagation(), onClick: () => { spec.couleur = i; if (spec.outil === 'gomme' || spec.outil === 'lasso') spec.outil = 'stylo'; peindrePalette(); },
    })));
    palette.append(el('span', { class: 'encre-sep' }));
    EPAISSEURS.forEach((ep, i) => palette.append(el('button', {
      class: `encre-epaisseur${spec.epaisseur === i ? ' on' : ''}`, title: 'Épaisseur',
      onPointerdown: (e) => e.stopPropagation(), onClick: () => { spec.epaisseur = i; peindrePalette(); },
    }, el('span', { style: { width: `${ep * 2 + 2}px`, height: `${ep * 2 + 2}px` } }))));
    palette.append(el('span', { class: 'spacer' }));
    palette.append(
      el('button', { class: 'encre-outil', title: 'Annuler le dernier trait (Ctrl+Z)', onPointerdown: (e) => e.stopPropagation(), onClick: annuler }, '↶'),
      el('button', { class: 'encre-outil', title: 'Rétablir (Ctrl+Y)', onPointerdown: (e) => e.stopPropagation(), onClick: retablir }, '↷'),
      onLire ? el('button', { class: 'encre-outil', title: 'Lire une formule dans ce croquis (modèle local)', onPointerdown: (e) => e.stopPropagation(), onClick: lire }, '📷') : null,
      el('button', {
        class: 'encre-outil', title: 'Tout effacer', onPointerdown: (e) => e.stopPropagation(),
        onClick: async () => {
          if (!spec.traits.length || !await confirmDialog('Effacer le croquis ?', `${spec.traits.length} trait(s)`, { danger: true })) return;
          memoriser();
          spec.traits = [];
          selection = new Set();
          repeindre(); changer();
        },
      }, '🗑'));
  };

  // Historique par instantanés : chaque geste qui modifie l'encre — trait,
  // coup de gomme, déplacement, suppression, effacement — mémorise l'état
  // d'avant. Les traits sont de petits vecteurs, la copie coûte moins qu'un
  // journal d'opérations à inverser une par une.
  const historique = [];
  const memoriser = () => {
    historique.push(JSON.stringify(spec.traits));
    if (historique.length > 100) historique.shift();
    annules.length = 0;
  };
  function annuler() {
    if (selection.size) { selection = new Set(); repeindre(); return; }
    const avant = historique.pop();
    if (avant === undefined) return;
    annules.push(JSON.stringify(spec.traits));
    spec.traits = JSON.parse(avant);
    repeindre(); changer();
  }
  function retablir() {
    const apres = annules.pop();
    if (apres === undefined) return;
    historique.push(JSON.stringify(spec.traits));
    spec.traits = JSON.parse(apres);
    repeindre(); changer();
  }
  function lire() {
    const c = document.createElement('canvas');
    c.width = Math.round(taille.l * 2);
    c.height = Math.round(taille.h * 2);
    const g = c.getContext('2d');
    g.setTransform(2, 0, 0, 2, 0, 0);
    // Fond blanc et encre noire : c'est ce que le modèle a vu à l'entraînement.
    rendre(g, spec.traits.map((t) => ({ ...t, couleur: '#000' })), { largeur: taille.l, hauteur: taille.h, fond: '#fff' });
    c.toBlob((blob) => { if (blob) onLire(blob); }, 'image/png');
  }

  const supprimerSelection = () => {
    if (!selection.size) return;
    memoriser();
    spec.traits = spec.traits.filter((_, i) => !selection.has(i));
    selection = new Set();
    repeindre(); changer();
  };

  // --- Pointeur
  const outilEffectif = (e) => {
    if (e.pointerType === 'pen' && (e.buttons & 32)) return 'gomme';      // dos du stylo
    if ((e.pointerType === 'pen' && (e.buttons & 2)) || (e.pointerType === 'mouse' && e.button === 2)) return 'lasso';
    return spec.outil;
  };

  const dansSelection = (x, y) => {
    if (!selection.size) return false;
    const b = boiteDe(spec.traits.filter((_, i) => selection.has(i)));
    return b && x >= b.x0 - 6 && x <= b.x1 + 6 && y >= b.y0 - 6 && y <= b.y1 + 6;
  };

  const gommer = (x, y) => {
    const rayon = 6;
    const avant = spec.traits.length;
    spec.traits = spec.traits.filter((t) => !traitTouche(t, x, y, rayon));
    if (spec.traits.length !== avant) { selection = new Set(); repeindre(); return true; }
    return false;
  };

  function commencer(e) {
    if (e.pointerType === 'touch') { if (panDepuis) panDepuis(e); return; }
    e.preventDefault();
    e.stopPropagation();
    canvas.focus({ preventScroll: true });
    try { canvas.setPointerCapture(e.pointerId); } catch { /* pointeur déjà parti */ }
    const [x, y, p] = local(e);
    const outil = outilEffectif(e);
    if (outil !== 'lasso' && dansSelection(x, y)) {
      memoriser();
      deplacement = { x, y, origine: spec.traits.map((t) => t) };
      return;
    }
    if (selection.size) { selection = new Set(); repeindre(); }
    if (outil === 'gomme') { memoriser(); enCours = { gomme: true, modifie: gommer(x, y) }; return; }
    if (outil === 'lasso') { lasso = [[x, y]]; enCours = { lasso: true }; return; }
    memoriser();
    enCours = {
      trait: { points: [[x, y, p]], couleur: couleurCourante(), epaisseur: EPAISSEURS[spec.epaisseur], outil: spec.outil === 'surligneur' ? 'surligneur' : 'stylo' },
    };
    spec.traits.push(enCours.trait);
    tracerTrait(ctx, enCours.trait);
  }

  function bouger(e) {
    if (!enCours && !deplacement) return;
    e.preventDefault();
    // Les évènements coalescés portent tous les points entre deux images :
    // c'est ce qui rend un trait rapide lisse au lieu d'anguleux.
    const evenements = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
    if (!evenements.length) evenements.push(e);
    if (deplacement) {
      const [x, y] = local(e);
      const dx = x - deplacement.x; const dy = y - deplacement.y;
      const indices = [...selection];
      spec.traits = spec.traits.map((t, i) => (selection.has(i) ? deplacerTraits([deplacement.origine[i]], dx, dy)[0] : t));
      selection = new Set(indices);
      repeindre();
      return;
    }
    if (enCours.gomme) { for (const ev of evenements) { const [x, y] = local(ev); if (gommer(x, y)) enCours.modifie = true; } return; }
    if (enCours.lasso) { for (const ev of evenements) { const [x, y] = local(ev); lasso.push([x, y]); } repeindre(); return; }
    const t = enCours.trait;
    for (const ev of evenements) {
      const pt = local(ev);
      const dernier = t.points[t.points.length - 1];
      if (Math.hypot(pt[0] - dernier[0], pt[1] - dernier[1]) < 0.5) continue;
      t.points.push(pt);
      // Tracé incrémental : seulement le nouveau segment, sans tout repeindre.
      ctx.strokeStyle = t.couleur; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.globalAlpha = t.outil === 'surligneur' ? 0.35 : 1;
      ctx.lineWidth = t.outil === 'surligneur' ? t.epaisseur * 3 : epaisseurPour(t.epaisseur, (dernier[2] + pt[2]) / 2);
      ctx.beginPath(); ctx.moveTo(dernier[0], dernier[1]); ctx.lineTo(pt[0], pt[1]); ctx.stroke();
      ctx.globalAlpha = 1;
    }
  }

  function finir(e) {
    if (deplacement) { deplacement = null; changer(); return; }
    if (!enCours) return;
    try { canvas.releasePointerCapture(e.pointerId); } catch { /* déjà relâché */ }
    if (enCours.gomme) { if (enCours.modifie) changer(); else historique.pop(); enCours = null; return; }
    if (enCours.lasso) {
      selection = new Set(traitsDansLasso(spec.traits, lasso));
      lasso = null;
      enCours = null;
      repeindre();
      return;
    }
    enCours.trait.points = simplifier(enCours.trait.points);
    enCours = null;
    repeindre();
    changer();
  }

  canvas.addEventListener('pointerdown', commencer);
  canvas.addEventListener('pointermove', bouger);
  canvas.addEventListener('pointerup', finir);
  canvas.addEventListener('pointercancel', finir);
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('keydown', (e) => {
    if (e.key === 'Delete' || e.key === 'Backspace') { if (selection.size) { e.preventDefault(); e.stopPropagation(); supprimerSelection(); } }
    else if (e.key === 'Escape' && selection.size) { selection = new Set(); repeindre(); }
    else if (e.ctrlKey && e.key.toLowerCase() === 'z') { e.preventDefault(); e.stopPropagation(); annuler(); }
    else if (e.ctrlKey && e.key.toLowerCase() === 'y') { e.preventDefault(); e.stopPropagation(); retablir(); }
  });

  peindrePalette();
  return {
    element: corps,
    repeindre,
    /** Démarre un trait depuis un évènement reçu ailleurs (création au geste). */
    commencerDepuis: (e) => commencer(e),
  };
}
