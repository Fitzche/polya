// Visualisation : un repère, un plan ou un axe piloté par des commandes.
//
// Une carte du mur contient un canvas et une liste de commandes, une par
// ligne, dans une petite langue proche de GeoGebra :
//
//   f(x) = x^2 - 2          courbe            A = (1, 2)         point
//   y = 2x + 1              courbe            [AB]  (AB)  [AB)   segment, droite, demi-droite
//   x = 1                   droite verticale  vec(A, B)          vecteur
//   cercle(A, 2)            rayon 2           cercle(A, B)       passant par B
//   polygone(A, B, C)       fermé, rempli     M = milieu(A, B)   point construit
//   tangente(f, 1)          tangente en 1     texte(1, 2, "ici") libellé
//   fenetre(-5, 5, -3, 3)   cadrage           grille off         sans quadrillage
//
// Sur un axe : `A = 2.5`, `[1; 3]`, `]-inf; 2]`, `fenetre(-5, 5)`.
//
// L'analyse des commandes et le calcul du cadrage sont purs ; le tracé prend
// un contexte 2D. Les expressions passent par `compiler()` du correcteur — la
// même lecture qu'une réponse d'exercice, LaTeX léger compris.

import { compiler } from '../reponses.js';

export const MODES = { fonction: 'Repère', plan: 'Plan (repère orthonormé)', axe: 'Axe gradué' };
const COULEURS = ['#3ee9a4', '#6cb2ff', '#ffc93f', '#ff8093', '#b79bff', '#ff9f43'];

// --- Analyse ---------------------------------------------------------------------

const NOM_POINT = /^[A-Z][A-Za-z0-9']*$/;

// `A.x` et `A.y` dans une expression : remplacés par leur valeur avant
// compilation — l'évaluateur lirait `Ax` comme le produit A·x.
function substituer(expr, points) {
  return String(expr).replace(/\b([A-Z][A-Za-z0-9']*)\.([xy])\b/g, (m, nom, c) => (points[nom] ? `(${points[nom][c]})` : m));
}

function nombre(expr, points = {}) {
  const f = compiler(substituer(expr, points));
  if (f.variables.length) throw new Error(`inconnu : ${f.variables.join(', ')}`);
  const v = f({});
  if (!Number.isFinite(v)) throw new Error(`« ${expr} » n'a pas de valeur`);
  return v;
}

function separerArguments(interieur) {
  // Découpe sur les virgules de premier niveau (les parenthèses imbriquées
  // restent entières) — `cercle(A, sqrt(2))` a deux arguments, pas trois.
  const args = [];
  let prof = 0;
  let courant = '';
  for (const c of interieur) {
    if (c === '(') prof += 1;
    if (c === ')') prof -= 1;
    if (c === ',' && prof === 0) { args.push(courant.trim()); courant = ''; continue; }
    courant += c;
  }
  if (courant.trim()) args.push(courant.trim());
  return args;
}

/**
 * @returns {{ objets: Array, erreurs: Array<{ligne:number, message:string}>, points: Object,
 *             fenetre: object|null, grille: boolean }}
 */
export function analyserCommandes(texte, mode = 'fonction') {
  const objets = [];
  const erreurs = [];
  const points = {};
  const fonctions = {};
  const listes = {};
  let fenetre = null;
  let grille = true;
  let couleur = 0;
  const prochaine = () => COULEURS[(couleur += 1) % COULEURS.length];

  const lignes = String(texte || '').split('\n');
  lignes.forEach((brute, i) => {
    const ligne = brute.replace(/#.*$/, '').trim();
    if (!ligne) return;
    const n = i + 1;
    try {
      let m;
      if ((m = /^fenetre\s*\(?\s*(.+?)\s*\)?$/i.exec(ligne))) {
        const v = m[1].split(/[\s,;]+/).map((x) => nombre(x, {}));
        if (mode === 'axe') { if (v.length < 2) throw new Error('fenetre(xmin, xmax)'); fenetre = { xmin: v[0], xmax: v[1], ymin: -1, ymax: 1 }; }
        else { if (v.length < 4) throw new Error('fenetre(xmin, xmax, ymin, ymax)'); fenetre = { xmin: v[0], xmax: v[1], ymin: v[2], ymax: v[3] }; }
        if (fenetre.xmin >= fenetre.xmax || fenetre.ymin >= fenetre.ymax) throw new Error('fenêtre vide');
        return;
      }
      if ((m = /^grille\s+(on|off|oui|non)$/i.exec(ligne))) { grille = /on|oui/i.test(m[1]); return; }

      // Série de valeurs : `x = [0, 1, 2]` puis `courbe(x, y)` ou `nuage(x, y)`.
      // C'est ce qui permet de tracer à partir de mesures, sans aucune formule
      // — le pendant numérique de `f(x) = …`.
      if ((m = /^([a-zA-Z][A-Za-z0-9_]*)\s*=\s*\[\s*(.*?)\s*\]$/.exec(ligne))) {
        const valeurs = m[2].trim() ? separerArguments(m[2]).map((v) => nombre(v, points)) : [];
        if (valeurs.some((v) => !Number.isFinite(v))) throw new Error('valeur illisible dans la liste');
        listes[m[1]] = valeurs;
        return;
      }
      if ((m = /^(courbe|nuage)\s*\(\s*(.+)\s*\)$/i.exec(ligne))) {
        const args = separerArguments(m[2]);
        if (args.length !== 2) throw new Error(`${m[1]}(abscisses, ordonnees)`);
        const [xs, ys] = args.map((a) => listes[a.trim()]);
        if (!xs) throw new Error(`liste inconnue : ${args[0].trim()}`);
        if (!ys) throw new Error(`liste inconnue : ${args[1].trim()}`);
        if (xs.length !== ys.length) throw new Error(`les deux listes n'ont pas la même longueur (${xs.length} et ${ys.length})`);
        if (!xs.length) throw new Error('listes vides');
        objets.push({
          type: 'serie',
          relier: /courbe/i.test(m[1]),
          pts: xs.map((x, k) => ({ x, y: ys[k] })),
          couleur: prochaine(),
        });
        return;
      }

      // Axe : point `A = 2.5`, intervalle `[1; 3]`, `]-inf; 2]`.
      if (mode === 'axe') {
        if ((m = /^([\[\]])\s*(.+?)\s*[;,]\s*(.+?)\s*([\[\]])$/.exec(ligne))) {
          const val = (s) => (/^[+-]?inf/i.test(s) ? (s.startsWith('-') ? -Infinity : Infinity) : nombre(s, {}));
          objets.push({ type: 'intervalle', a: val(m[2]), b: val(m[3]), aFerme: m[1] === '[', bFerme: m[4] === ']', couleur: prochaine() });
          return;
        }
        if ((m = /^([A-Za-z][A-Za-z0-9']*)\s*=\s*(.+)$/.exec(ligne))) {
          const x = nombre(m[2], points);
          points[m[1]] = { x, y: 0 };
          objets.push({ type: 'point', nom: m[1], x, y: 0, couleur: prochaine() });
          return;
        }
        const x = nombre(ligne, points);
        objets.push({ type: 'point', nom: '', x, y: 0, couleur: prochaine() });
        return;
      }

      // Point : `A = (1, 2)`, `M = milieu(A, B)`, `P = (A + B)/2` non — on reste simple.
      if ((m = /^([A-Z][A-Za-z0-9']*)\s*=\s*\(\s*(.+)\s*\)$/.exec(ligne)) && NOM_POINT.test(m[1])) {
        const args = separerArguments(m[2]);
        if (args.length !== 2) throw new Error('un point s\'écrit A = (x, y)');
        const p = { x: nombre(args[0], points), y: nombre(args[1], points) };
        points[m[1]] = p;
        objets.push({ type: 'point', nom: m[1], ...p, couleur: prochaine() });
        return;
      }
      if ((m = /^([A-Z][A-Za-z0-9']*)\s*=\s*milieu\s*\(\s*([A-Z][A-Za-z0-9']*)\s*,\s*([A-Z][A-Za-z0-9']*)\s*\)$/.exec(ligne))) {
        const [A, B] = [points[m[2]], points[m[3]]];
        if (!A || !B) throw new Error('point inconnu');
        const p = { x: (A.x + B.x) / 2, y: (A.y + B.y) / 2 };
        points[m[1]] = p;
        objets.push({ type: 'point', nom: m[1], ...p, couleur: prochaine() });
        return;
      }
      // Segment, droite, demi-droite : [AB] (AB) [AB) — deux noms de points.
      if ((m = /^([\[(])\s*([A-Z][A-Za-z0-9']*)\s*([A-Z][A-Za-z0-9']*)\s*([\])])$/.exec(ligne))) {
        const [A, B] = [points[m[2]], points[m[3]]];
        if (!A || !B) throw new Error(`point inconnu : ${!A ? m[2] : m[3]}`);
        const type = m[1] === '[' && m[4] === ']' ? 'segment' : m[1] === '(' && m[4] === ')' ? 'droite' : 'demi-droite';
        objets.push({ type, a: A, b: B, couleur: prochaine() });
        return;
      }
      if ((m = /^vec(?:teur)?\s*\(\s*([A-Z][A-Za-z0-9']*)\s*,\s*([A-Z][A-Za-z0-9']*)\s*\)$/.exec(ligne))) {
        const [A, B] = [points[m[1]], points[m[2]]];
        if (!A || !B) throw new Error('point inconnu');
        objets.push({ type: 'vecteur', a: A, b: B, couleur: prochaine() });
        return;
      }
      if ((m = /^cercle\s*\(\s*(.+)\s*\)$/.exec(ligne))) {
        const args = separerArguments(m[1]);
        if (args.length !== 2) throw new Error('cercle(centre, rayon) ou cercle(centre, point)');
        const C = points[args[0]];
        if (!C) throw new Error(`point inconnu : ${args[0]}`);
        const P = points[args[1]];
        const r = P ? Math.hypot(P.x - C.x, P.y - C.y) : nombre(args[1], points);
        objets.push({ type: 'cercle', c: C, r, couleur: prochaine() });
        return;
      }
      if ((m = /^polygone\s*\(\s*(.+)\s*\)$/.exec(ligne))) {
        const noms = separerArguments(m[1]);
        const sommets = noms.map((nom) => { if (!points[nom]) throw new Error(`point inconnu : ${nom}`); return points[nom]; });
        if (sommets.length < 3) throw new Error('au moins trois sommets');
        objets.push({ type: 'polygone', sommets, couleur: prochaine() });
        return;
      }
      if ((m = /^texte\s*\(\s*(.+?)\s*,\s*(.+?)\s*,\s*"(.*)"\s*\)$/.exec(ligne))) {
        objets.push({ type: 'texte', x: nombre(m[1], points), y: nombre(m[2], points), texte: m[3] });
        return;
      }
      if ((m = /^tangente\s*\(\s*([a-z][a-z0-9]*)\s*,\s*(.+)\s*\)$/.exec(ligne))) {
        const f = fonctions[m[1]];
        if (!f) throw new Error(`fonction inconnue : ${m[1]}`);
        const a = nombre(m[2], points);
        const h = 1e-5;
        const pente = (f({ x: a + h }) - f({ x: a - h })) / (2 * h);
        const y0 = f({ x: a });
        if (!Number.isFinite(pente) || !Number.isFinite(y0)) throw new Error('tangente non définie ici');
        objets.push({ type: 'droite', a: { x: a, y: y0 }, b: { x: a + 1, y: y0 + pente }, couleur: prochaine(), pointille: true });
        objets.push({ type: 'point', nom: '', x: a, y: y0, couleur: COULEURS[couleur % COULEURS.length] });
        return;
      }
      // Courbes : f(x) = …, y = …, ou une expression nue en x.
      if ((m = /^([a-z][a-z0-9]*)\s*\(\s*x\s*\)\s*=\s*(.+)$/.exec(ligne)) || (m = /^(y)\s*=\s*(.+)$/.exec(ligne))) {
        const f = compiler(substituer(m[2], points));
        const autres = f.variables.filter((v) => v !== 'x');
        if (autres.length) throw new Error(`inconnu : ${autres.join(', ')}`);
        const g = (x) => f({ x });
        if (m[1] !== 'y') fonctions[m[1]] = f;
        objets.push({ type: 'courbe', nom: m[1] === 'y' ? '' : m[1], f: g, couleur: prochaine(), source: m[2] });
        return;
      }
      if ((m = /^x\s*=\s*(.+)$/.exec(ligne))) {
        const x = nombre(m[1], points);
        objets.push({ type: 'droite', a: { x, y: 0 }, b: { x, y: 1 }, couleur: prochaine() });
        return;
      }
      // Expression nue : une courbe.
      const f = compiler(ligne);
      const autres = f.variables.filter((v) => v !== 'x');
      if (autres.length) throw new Error(`commande inconnue`);
      objets.push({ type: 'courbe', nom: '', f: (x) => f({ x }), couleur: prochaine(), source: ligne });
    } catch (err) {
      erreurs.push({ ligne: n, message: String(err.message || err) });
    }
  });
  return { objets, erreurs, points, fenetre, grille };
}

// --- Cadrage ----------------------------------------------------------------------

/** Pas de graduation « rond » donnant environ `cible` graduations sur `etendue`. */
export function pasGraduation(etendue, cible = 8) {
  const brut = etendue / cible;
  const puissance = 10 ** Math.floor(Math.log10(brut));
  const reste = brut / puissance;
  const m = reste < 1.5 ? 1 : reste < 3.5 ? 2 : reste < 7.5 ? 5 : 10;
  return m * puissance;
}

/** Fenêtre par défaut, élargie pour contenir tous les points nommés. */
export function fenetreAuto(objets, mode = 'fonction') {
  const base = mode === 'axe' ? { xmin: -5, xmax: 5, ymin: -1, ymax: 1 } : { xmin: -6, xmax: 6, ymin: -4, ymax: 4 };
  const xs = [];
  const ys = [];
  for (const o of objets) {
    if (o.type === 'point') { xs.push(o.x); ys.push(o.y); }
    if (o.type === 'intervalle') { if (Number.isFinite(o.a)) xs.push(o.a); if (Number.isFinite(o.b)) xs.push(o.b); }
    if (o.type === 'cercle') { xs.push(o.c.x - o.r, o.c.x + o.r); ys.push(o.c.y - o.r, o.c.y + o.r); }
    if (o.type === 'polygone') for (const s of o.sommets) { xs.push(s.x); ys.push(s.y); }
    if (['segment', 'vecteur'].includes(o.type)) { xs.push(o.a.x, o.b.x); ys.push(o.a.y, o.b.y); }
    if (o.type === 'serie') for (const p of o.pts) { xs.push(p.x); ys.push(p.y); }
  }
  if (!xs.length) return base;

  // Une série de valeurs doit **cadrer sur ses données**, et non sur le repère
  // par défaut : des mesures entre 0 et 0,5 seraient invisibles dans [-6 ; 6],
  // et des mesures entre 0 et 1000 écraseraient tout le reste. On ne garde donc
  // le repère de base que s'il n'y a pas de série.
  if (objets.some((o) => o.type === 'serie')) {
    const etendre = (lo, hi) => {
      const d = hi - lo;
      const m = d > 0 ? d * 0.1 : Math.max(1, Math.abs(hi) * 0.1);
      return [lo - m, hi + m];
    };
    const [xmin, xmax] = etendre(Math.min(...xs), Math.max(...xs));
    const [ymin, ymax] = etendre(Math.min(...ys), Math.max(...ys));
    return { xmin, xmax, ymin, ymax };
  }

  const marge = (a, b) => Math.max(1, (b - a) * 0.25);
  const xmin = Math.min(base.xmin, ...xs);
  const xmax = Math.max(base.xmax, ...xs);
  const ymin = ys.length ? Math.min(base.ymin, ...ys) : base.ymin;
  const ymax = ys.length ? Math.max(base.ymax, ...ys) : base.ymax;
  return {
    xmin: xmin - (xmin < base.xmin ? marge(xmin, xmax) : 0), xmax: xmax + (xmax > base.xmax ? marge(xmin, xmax) : 0),
    ymin: ymin - (ymin < base.ymin ? marge(ymin, ymax) : 0), ymax: ymax + (ymax > base.ymax ? marge(ymin, ymax) : 0),
  };
}

/** Élargit la fenêtre pour que les unités soient égales sur les deux axes. */
export function orthonormer(fenetre, largeur, hauteur) {
  const ux = largeur / (fenetre.xmax - fenetre.xmin);
  const uy = hauteur / (fenetre.ymax - fenetre.ymin);
  const f = { ...fenetre };
  if (ux > uy) {
    const cx = (f.xmin + f.xmax) / 2;
    const demi = (largeur / uy) / 2;
    f.xmin = cx - demi; f.xmax = cx + demi;
  } else {
    const cy = (f.ymin + f.ymax) / 2;
    const demi = (hauteur / ux) / 2;
    f.ymin = cy - demi; f.ymax = cy + demi;
  }
  return f;
}

// --- Tracé ----------------------------------------------------------------------------

const formaterNombre = (v) => {
  const r = Math.round(v * 1e6) / 1e6;
  return String(Number.isInteger(r) ? r : r.toFixed(2).replace(/\.?0+$/, ''));
};

/**
 * @param {CanvasRenderingContext2D} ctx
 * @param {{ objets, grille }} analyse
 * @param {object} fenetre
 * @param {{ largeur, hauteur, theme: 'sombre'|'clair', mode }} o
 */
export function tracer(ctx, analyse, fenetre, { largeur, hauteur, theme = 'sombre', mode = 'fonction' }) {
  const sombre = theme === 'sombre';
  const encre = sombre ? '#e6eef6' : '#1c2a3a';
  const faible = sombre ? 'rgba(180,200,220,.18)' : 'rgba(40,60,90,.14)';
  const fond = sombre ? '#0d131a' : '#ffffff';
  const X = (x) => ((x - fenetre.xmin) / (fenetre.xmax - fenetre.xmin)) * largeur;
  const Y = (y) => hauteur - ((y - fenetre.ymin) / (fenetre.ymax - fenetre.ymin)) * hauteur;

  ctx.save();
  ctx.fillStyle = fond;
  ctx.fillRect(0, 0, largeur, hauteur);
  ctx.font = '11px "Segoe UI", system-ui, sans-serif';
  ctx.lineJoin = 'round';

  if (mode === 'axe') {
    tracerAxe(ctx, analyse, fenetre, { largeur, hauteur, encre, faible, X });
    ctx.restore();
    return;
  }

  // Grille et graduations.
  const pasX = pasGraduation(fenetre.xmax - fenetre.xmin);
  const pasY = pasGraduation(fenetre.ymax - fenetre.ymin);
  if (analyse.grille) {
    ctx.strokeStyle = faible;
    ctx.lineWidth = 1;
    for (let x = Math.ceil(fenetre.xmin / pasX) * pasX; x <= fenetre.xmax; x += pasX) {
      ctx.beginPath(); ctx.moveTo(X(x), 0); ctx.lineTo(X(x), hauteur); ctx.stroke();
    }
    for (let y = Math.ceil(fenetre.ymin / pasY) * pasY; y <= fenetre.ymax; y += pasY) {
      ctx.beginPath(); ctx.moveTo(0, Y(y)); ctx.lineTo(largeur, Y(y)); ctx.stroke();
    }
  }
  // Axes, s'ils sont dans la fenêtre — sinon on les colle au bord.
  const y0 = Math.min(Math.max(Y(0), 12), hauteur - 12);
  const x0 = Math.min(Math.max(X(0), 12), largeur - 12);
  ctx.strokeStyle = encre;
  ctx.fillStyle = encre;
  ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.moveTo(0, y0); ctx.lineTo(largeur, y0); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(x0, hauteur); ctx.lineTo(x0, 0); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(largeur, y0); ctx.lineTo(largeur - 8, y0 - 4); ctx.lineTo(largeur - 8, y0 + 4); ctx.fill();
  ctx.beginPath(); ctx.moveTo(x0, 0); ctx.lineTo(x0 - 4, 8); ctx.lineTo(x0 + 4, 8); ctx.fill();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  for (let x = Math.ceil(fenetre.xmin / pasX) * pasX; x <= fenetre.xmax; x += pasX) {
    if (Math.abs(x) < pasX / 2) continue;
    ctx.beginPath(); ctx.moveTo(X(x), y0 - 3); ctx.lineTo(X(x), y0 + 3); ctx.stroke();
    ctx.fillText(formaterNombre(x), X(x), y0 + 5);
  }
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  for (let y = Math.ceil(fenetre.ymin / pasY) * pasY; y <= fenetre.ymax; y += pasY) {
    if (Math.abs(y) < pasY / 2) continue;
    ctx.beginPath(); ctx.moveTo(x0 - 3, Y(y)); ctx.lineTo(x0 + 3, Y(y)); ctx.stroke();
    ctx.fillText(formaterNombre(y), x0 - 5, Y(y));
  }
  ctx.textAlign = 'left';
  ctx.fillText('O', x0 + 4, y0 + 10);

  ctx.beginPath(); ctx.rect(0, 0, largeur, hauteur); ctx.clip();
  const etendueY = fenetre.ymax - fenetre.ymin;

  for (const o of analyse.objets) {
    ctx.strokeStyle = o.couleur || encre;
    ctx.fillStyle = o.couleur || encre;
    ctx.lineWidth = 2;
    ctx.setLineDash(o.pointille ? [6, 4] : []);
    if (o.type === 'courbe') {
      ctx.beginPath();
      let precedent = null;
      for (let px = 0; px <= largeur; px += 1) {
        const x = fenetre.xmin + (px / largeur) * (fenetre.xmax - fenetre.xmin);
        let y;
        try { y = o.f(x); } catch { y = NaN; }
        const ok = Number.isFinite(y);
        // On coupe le trait sur un saut trop grand : une asymptote ne doit pas
        // devenir une barre verticale.
        if (!ok || (precedent !== null && Math.abs(y - precedent) > etendueY * 3)) { precedent = ok ? y : null; if (ok) ctx.moveTo(px, Y(y)); continue; }
        if (precedent === null) ctx.moveTo(px, Y(y)); else ctx.lineTo(px, Y(y));
        precedent = y;
      }
      ctx.stroke();
      if (o.nom) {
        // Étiquette près du bord droit, sur la courbe si elle y est visible.
        for (let px = largeur - 16; px > largeur / 2; px -= 8) {
          const x = fenetre.xmin + (px / largeur) * (fenetre.xmax - fenetre.xmin);
          let y; try { y = o.f(x); } catch { y = NaN; }
          if (Number.isFinite(y) && Y(y) > 10 && Y(y) < hauteur - 10) { ctx.fillText(o.nom, px - 8, Y(y) - 8); break; }
        }
      }
    } else if (o.type === 'point') {
      ctx.beginPath(); ctx.arc(X(o.x), Y(o.y), 4, 0, Math.PI * 2); ctx.fill();
      if (o.nom) ctx.fillText(o.nom, X(o.x) + 6, Y(o.y) - 6);
    } else if (o.type === 'serie') {
      // Les points sont toujours marqués : c'est la donnée. La ligne, quand on
      // la demande, ne fait que les relier dans l'ordre donné — elle n'interpole
      // rien et ne prétend pas à une courbe.
      if (o.relier && o.pts.length > 1) {
        ctx.beginPath();
        o.pts.forEach((p, i) => (i ? ctx.lineTo(X(p.x), Y(p.y)) : ctx.moveTo(X(p.x), Y(p.y))));
        ctx.stroke();
      }
      for (const p of o.pts) { ctx.beginPath(); ctx.arc(X(p.x), Y(p.y), 3.5, 0, Math.PI * 2); ctx.fill(); }
    } else if (o.type === 'segment' || o.type === 'vecteur') {
      ctx.beginPath(); ctx.moveTo(X(o.a.x), Y(o.a.y)); ctx.lineTo(X(o.b.x), Y(o.b.y)); ctx.stroke();
      if (o.type === 'vecteur') fleche(ctx, X(o.a.x), Y(o.a.y), X(o.b.x), Y(o.b.y));
    } else if (o.type === 'droite' || o.type === 'demi-droite') {
      const dx = X(o.b.x) - X(o.a.x);
      const dy = Y(o.b.y) - Y(o.a.y);
      const n = Math.hypot(dx, dy) || 1;
      const L = (largeur + hauteur) * 4;
      const ax = X(o.a.x); const ay = Y(o.a.y);
      ctx.beginPath();
      ctx.moveTo(o.type === 'droite' ? ax - (dx / n) * L : ax, o.type === 'droite' ? ay - (dy / n) * L : ay);
      ctx.lineTo(ax + (dx / n) * L, ay + (dy / n) * L);
      ctx.stroke();
    } else if (o.type === 'cercle') {
      const rx = o.r * largeur / (fenetre.xmax - fenetre.xmin);
      const ry = o.r * hauteur / (fenetre.ymax - fenetre.ymin);
      ctx.beginPath(); ctx.ellipse(X(o.c.x), Y(o.c.y), rx, ry, 0, 0, Math.PI * 2); ctx.stroke();
    } else if (o.type === 'polygone') {
      ctx.beginPath();
      o.sommets.forEach((s, i) => (i ? ctx.lineTo(X(s.x), Y(s.y)) : ctx.moveTo(X(s.x), Y(s.y))));
      ctx.closePath();
      ctx.globalAlpha = 0.15; ctx.fill(); ctx.globalAlpha = 1; ctx.stroke();
    } else if (o.type === 'texte') {
      ctx.fillStyle = encre;
      ctx.fillText(o.texte, X(o.x) + 4, Y(o.y) - 4);
    }
  }
  ctx.restore();
}

function fleche(ctx, x1, y1, x2, y2) {
  const a = Math.atan2(y2 - y1, x2 - x1);
  ctx.beginPath();
  ctx.moveTo(x2, y2);
  ctx.lineTo(x2 - 10 * Math.cos(a - 0.4), y2 - 10 * Math.sin(a - 0.4));
  ctx.lineTo(x2 - 10 * Math.cos(a + 0.4), y2 - 10 * Math.sin(a + 0.4));
  ctx.closePath();
  ctx.fill();
}

function tracerAxe(ctx, analyse, fenetre, { largeur, hauteur, encre, faible, X }) {
  const y0 = hauteur / 2;
  const pas = pasGraduation(fenetre.xmax - fenetre.xmin);
  ctx.strokeStyle = encre;
  ctx.fillStyle = encre;
  ctx.lineWidth = 1.4;
  ctx.beginPath(); ctx.moveTo(0, y0); ctx.lineTo(largeur, y0); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(largeur, y0); ctx.lineTo(largeur - 8, y0 - 4); ctx.lineTo(largeur - 8, y0 + 4); ctx.fill();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  for (let x = Math.ceil(fenetre.xmin / pas) * pas; x <= fenetre.xmax; x += pas) {
    ctx.beginPath(); ctx.moveTo(X(x), y0 - 5); ctx.lineTo(X(x), y0 + 5); ctx.stroke();
    ctx.fillText(formaterNombre(x), X(x), y0 + 8);
  }
  if (analyse.grille) {
    ctx.strokeStyle = faible;
    const petit = pas / 5;
    for (let x = Math.ceil(fenetre.xmin / petit) * petit; x <= fenetre.xmax; x += petit) {
      ctx.beginPath(); ctx.moveTo(X(x), y0 - 2); ctx.lineTo(X(x), y0 + 2); ctx.stroke();
    }
  }
  let etage = 0;
  for (const o of analyse.objets) {
    ctx.strokeStyle = o.couleur || encre;
    ctx.fillStyle = o.couleur || encre;
    if (o.type === 'point') {
      ctx.beginPath(); ctx.arc(X(o.x), y0, 4.5, 0, Math.PI * 2); ctx.fill();
      ctx.textBaseline = 'bottom';
      if (o.nom) ctx.fillText(o.nom, X(o.x), y0 - 8);
      else ctx.fillText(formaterNombre(o.x), X(o.x), y0 - 8);
    } else if (o.type === 'intervalle') {
      // Chaque intervalle sur sa propre ligne au-dessus de l'axe, pour ne pas
      // se recouvrir ; crochets tournés selon qu'ils sont fermés ou ouverts.
      etage += 1;
      const y = y0 - 22 - etage * 14;
      const a = Number.isFinite(o.a) ? X(o.a) : -10;
      const b = Number.isFinite(o.b) ? X(o.b) : largeur + 10;
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(a, y); ctx.lineTo(b, y); ctx.stroke();
      ctx.lineWidth = 2;
      const crochet = (x, ferme, gauche) => {
        const d = (ferme === gauche) ? 5 : -5;
        ctx.beginPath(); ctx.moveTo(x + d, y - 7); ctx.lineTo(x, y - 7); ctx.lineTo(x, y + 7); ctx.lineTo(x + d, y + 7); ctx.stroke();
      };
      if (Number.isFinite(o.a)) crochet(a, o.aFerme, true);
      if (Number.isFinite(o.b)) crochet(b, o.bFerme, false);
      // Rappel des bornes sur l'axe, en pointillé.
      ctx.setLineDash([2, 3]); ctx.lineWidth = 1;
      if (Number.isFinite(o.a)) { ctx.beginPath(); ctx.moveTo(a, y); ctx.lineTo(a, y0); ctx.stroke(); }
      if (Number.isFinite(o.b)) { ctx.beginPath(); ctx.moveTo(b, y); ctx.lineTo(b, y0); ctx.stroke(); }
      ctx.setLineDash([]);
    }
  }
}

/** Déplacement (dx, dy en pixels) et zoom (facteur, autour d'un pixel) d'une fenêtre. */
export function deplacerFenetre(fenetre, dxPx, dyPx, largeur, hauteur) {
  const sx = (fenetre.xmax - fenetre.xmin) / largeur;
  const sy = (fenetre.ymax - fenetre.ymin) / hauteur;
  return { xmin: fenetre.xmin - dxPx * sx, xmax: fenetre.xmax - dxPx * sx, ymin: fenetre.ymin + dyPx * sy, ymax: fenetre.ymax + dyPx * sy };
}
export function zoomerFenetre(fenetre, facteur, pxX, pxY, largeur, hauteur) {
  const x = fenetre.xmin + (pxX / largeur) * (fenetre.xmax - fenetre.xmin);
  const y = fenetre.ymax - (pxY / hauteur) * (fenetre.ymax - fenetre.ymin);
  return {
    xmin: x - (x - fenetre.xmin) * facteur, xmax: x + (fenetre.xmax - x) * facteur,
    ymin: y - (y - fenetre.ymin) * facteur, ymax: y + (fenetre.ymax - y) * facteur,
  };
}
