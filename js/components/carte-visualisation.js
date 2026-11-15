// Corps d'une carte « visualisation » du mur : un canvas piloté par des
// commandes, avec zoom à la molette, déplacement à la souris et double-clic
// pour revenir au cadrage automatique. La molette et le glisser sont arrêtés
// ici : sinon le mur, derrière, se mettrait lui aussi à bouger.

import { el, modal } from '../ui.js';
import {
  analyserCommandes, fenetreAuto, orthonormer, tracer, deplacerFenetre, zoomerFenetre, MODES,
} from './visualisation.js';

const EXEMPLES = {
  fonction: 'f(x) = x^2 - 2\ng(x) = 2x + 1\ntangente(f, 1)',
  plan: 'A = (0, 0)\nB = (4, 0)\nC = (1, 3)\npolygone(A, B, C)\nM = milieu(A, B)\ncercle(M, 2)',
  axe: 'A = 2.5\n[-1; 3]\n]3; +inf[',
};

export function aideVisualisation() {
  const ligne = (c, d) => el('div', { class: 'row critere' }, el('code', { class: 'mono' }, c), el('span', { class: 'grow' }, d));
  modal('Commandes de visualisation', el('div', {},
    el('p', { class: 'muted' }, 'Une commande par ligne. Les expressions acceptent le LaTeX léger (\\frac, \\sqrt, ^, pi, e) et les fonctions usuelles (sin, cos, exp, ln, abs…).'),
    el('div', { class: 'faint', style: { margin: '10px 0 6px' } }, 'Repère et plan'),
    ligne('f(x) = x^2 - 2', 'courbe nommée f'), ligne('y = 2x + 1', 'courbe anonyme'), ligne('x = 1', 'droite verticale'),
    ligne('A = (1, 2)', 'point nommé (A.x et A.y utilisables ensuite)'), ligne('M = milieu(A, B)', 'point construit'),
    ligne('[AB]  (AB)  [AB)', 'segment, droite, demi-droite'), ligne('vec(A, B)', 'vecteur'),
    ligne('cercle(A, 2)  cercle(A, B)', 'rayon donné, ou passant par B'), ligne('polygone(A, B, C)', 'polygone fermé'),
    ligne('tangente(f, 1)', 'tangente à f en x = 1'), ligne('texte(1, 2, "ici")', 'libellé'),
    ligne('fenetre(-5, 5, -3, 3)', 'cadrage xmin xmax ymin ymax'), ligne('grille off', 'sans quadrillage'),
    el('div', { class: 'faint', style: { margin: '10px 0 6px' } }, 'Axe gradué'),
    ligne('A = 2.5', 'point'), ligne('[1; 3]  ]-inf; 2]', 'intervalles (crochets tournés)'), ligne('fenetre(-5, 5)', 'cadrage'),
    el('p', { class: 'faint', style: { marginTop: '10px' } }, 'Molette : zoom · glisser : déplacer · double-clic : cadrage automatique. Le plan garde des unités égales sur les deux axes.')),
  { actions: [{ label: 'Fermer' }], width: '620px' });
}

/**
 * @param {object} spec   { mode, commandes, fenetre }  — mutée en place
 * @param {object} o      { onChange() }
 */
export function carteVisualisation(spec, { onChange = () => {} } = {}) {
  if (!spec.mode) spec.mode = 'fonction';
  if (spec.commandes == null) spec.commandes = EXEMPLES[spec.mode];

  const canvas = el('canvas', { class: 'vis-canvas' });
  const erreurs = el('div', { class: 'vis-erreurs', hidden: true });
  const commandes = el('textarea', { class: 'vis-commandes mono', spellcheck: 'false', rows: '4', placeholder: 'f(x) = x^2\nA = (1, 2)' });
  commandes.value = spec.commandes;
  const choixMode = el('select', { class: 'vis-mode', title: 'Type de visualisation' },
    Object.entries(MODES).map(([k, v]) => el('option', { value: k, selected: k === spec.mode || null }, v)));
  const outils = el('div', { class: 'vis-outils' },
    choixMode,
    el('span', { class: 'spacer' }),
    el('button', { class: 'btn btn-small', title: 'Cadrage automatique', onClick: () => { spec.fenetre = null; onChange(); peindre(); } }, '⌂'),
    el('button', { class: 'btn btn-small', title: 'Aide sur les commandes', onClick: aideVisualisation }, '?'));
  const zoneCommandes = el('div', { class: 'vis-saisie' }, outils, commandes, erreurs);
  const corps = el('div', { class: 'vis' }, canvas, zoneCommandes);

  let analyse = null;
  let fenetreCourante = null;
  let taille = { l: 300, h: 200 };

  const theme = () => (document.documentElement.dataset.theme === 'clair' ? 'clair' : 'sombre');

  const recalculer = () => {
    analyse = analyserCommandes(commandes.value, spec.mode);
    erreurs.hidden = !analyse.erreurs.length;
    erreurs.textContent = analyse.erreurs.map((e) => `ligne ${e.ligne} : ${e.message}`).join(' · ');
  };

  const peindre = () => {
    if (!analyse) recalculer();
    const { l, h } = taille;
    if (l < 10 || h < 10) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(l * dpr);
    canvas.height = Math.round(h * dpr);
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    let f = spec.fenetre || analyse.fenetre || fenetreAuto(analyse.objets, spec.mode);
    if (spec.mode === 'plan') f = orthonormer(f, l, h);
    fenetreCourante = f;
    tracer(ctx, analyse, f, { largeur: l, hauteur: h, theme: theme(), mode: spec.mode });
  };

  // La taille du canvas suit celle de la carte. On mesure aussi tout de suite :
  // un ResizeObserver ne se déclenche pas tant que la fenêtre est masquée ou
  // réduite, et la figure resterait vide jusqu'au premier retour au premier plan.
  const mesurer = () => {
    const r = canvas.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) { taille = { l: r.width, h: r.height }; peindre(); return true; }
    return false;
  };
  const observateur = new ResizeObserver((entrees) => {
    for (const e of entrees) {
      const r = e.contentRect;
      if (r.width > 0 && r.height > 0) { taille = { l: r.width, h: r.height }; peindre(); }
    }
  });
  observateur.observe(canvas);
  if (!mesurer()) setTimeout(mesurer, 0);

  let minuteur = null;
  commandes.addEventListener('input', () => {
    spec.commandes = commandes.value;
    recalculer();
    peindre();
    clearTimeout(minuteur);
    minuteur = setTimeout(onChange, 500);
  });
  commandes.addEventListener('keydown', (e) => e.stopPropagation());
  choixMode.addEventListener('change', () => {
    spec.mode = choixMode.value;
    spec.fenetre = null;
    if (!commandes.value.trim()) { commandes.value = EXEMPLES[spec.mode]; spec.commandes = commandes.value; }
    recalculer();
    peindre();
    onChange();
  });

  // Molette : zoom autour du pointeur. Glisser : déplacement. Double-clic : auto.
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    e.stopPropagation();
    const r = canvas.getBoundingClientRect();
    const facteur = e.deltaY > 0 ? 1.15 : 1 / 1.15;
    spec.fenetre = zoomerFenetre(fenetreCourante, facteur, e.clientX - r.left, e.clientY - r.top, taille.l, taille.h);
    peindre();
    clearTimeout(minuteur);
    minuteur = setTimeout(onChange, 500);
  }, { passive: false });
  let glisse = null;
  canvas.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    glisse = { x: e.clientX, y: e.clientY, fenetre: fenetreCourante };
  });
  window.addEventListener('mousemove', (e) => {
    if (!glisse) return;
    spec.fenetre = deplacerFenetre(glisse.fenetre, e.clientX - glisse.x, e.clientY - glisse.y, taille.l, taille.h);
    peindre();
  });
  window.addEventListener('mouseup', () => { if (glisse) { glisse = null; onChange(); } });
  canvas.addEventListener('dblclick', (e) => { e.stopPropagation(); spec.fenetre = null; peindre(); onChange(); });

  recalculer();
  return { element: corps, peindre, basculerCommandes: () => { zoneCommandes.hidden = !zoneCommandes.hidden; peindre(); } };
}
