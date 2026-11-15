// Vue graphe de l'arbre des savoirs.
//
// Plutôt que d'afficher les 414 nœuds d'un coup — illisible — on montre un
// **voisinage** : le nœud courant, son parent, ses enfants et ses petits-enfants.
// Cliquer sur un nœud le sélectionne, et s'il a des enfants, l'amène au centre.
// La disposition est un arbre « couché » (racine à gauche) : les libellés
// français étant longs, l'horizontal est bien plus lisible qu'un radial.
import { el } from '../ui.js';
import { S, node, masteryAggregate, descendants, exercisesOf, sheet } from '../state.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

const COL = 235;   // écart horizontal entre deux niveaux
const ROW = 38;    // hauteur d'une ligne
const R_FOCUS = 26;
const R_ENFANT = 15;
const R_PETIT = 8;
const LARGEUR_LIBELLE = 250;   // place réservée à droite pour les textes
const ECHELLE_MIN = 0.72;      // en dessous, les libellés deviennent illisibles
const ECHELLE_MAX = 1.7;       // au-dessus, un petit sous-arbre paraît grossi

function svgEl(nom, attrs = {}, ...enfants) {
  const n = document.createElementNS(SVG_NS, nom);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    n.setAttribute(k, String(v));
  }
  for (const e of enfants.flat()) if (e) n.append(e);
  return n;
}

// Couleur d'un nœud d'après sa maîtrise agrégée.
function couleur(score) {
  if (score === null) return 'var(--panel-2)';
  if (score >= 80) return 'var(--accent)';
  if (score >= 60) return 'color-mix(in srgb, var(--accent) 70%, var(--amber))';
  if (score >= 40) return 'var(--amber)';
  if (score >= 20) return 'color-mix(in srgb, var(--amber) 50%, var(--rose))';
  return 'var(--rose)';
}

const tronquer = (texte, max) => (texte.length > max ? `${texte.slice(0, max - 1)}…` : texte);

// Disposition « tidy tree » simplifiée : chaque feuille visible occupe une ligne,
// chaque parent est centré verticalement sur ses enfants.
function disposer(racine, profondeurMax) {
  const places = [];
  let ligne = 0;

  const parcourir = (n, profondeur) => {
    const enfants = profondeur < profondeurMax ? (n.children || []) : [];
    let y;
    if (!enfants.length) {
      y = ligne * ROW;
      ligne += 1;
    } else {
      const ys = enfants.map((c) => parcourir(c, profondeur + 1));
      y = (ys[0] + ys[ys.length - 1]) / 2;
    }
    places.push({ noeud: n, x: profondeur * COL, y, profondeur });
    return y;
  };

  parcourir(racine, 0);
  return places;
}

export function grapheView({ focusId, selectedId, onSelect }) {
  const hote = el('div', { class: 'graphe-wrap' });
  let focus = focusId && node(focusId) ? focusId : (S.content.roots[0]?.id ?? null);
  let vue = null;   // { x, y, w, h } — viewBox courante

  const barre = el('div', { class: 'graphe-barre' });
  const svg = svgEl('svg', { class: 'graphe-svg', preserveAspectRatio: 'xMidYMid meet' });
  const legende = el('div', { class: 'graphe-legende' },
    el('span', {}, el('i', { style: { background: 'var(--rose)' } }), 'fragile'),
    el('span', {}, el('i', { style: { background: 'var(--amber)' } }), 'en cours'),
    el('span', {}, el('i', { style: { background: 'var(--accent)' } }), 'solide'),
    el('span', {}, el('i', { style: { background: 'var(--panel-2)', border: '1px solid var(--border)' } }), 'non évalué'),
    el('span', { class: 'spacer', style: { flex: 1 } }),
    el('span', {}, 'molette : zoom · glisser : déplacer · clic : ouvrir'));

  hote.append(barre, svg, legende);

  // Changer de nœud central relance systématiquement le cadrage : la disposition
  // change entièrement, garder l'ancien viewBox laisserait le contenu hors champ.
  function allerA(id) {
    if (!node(id)) return;
    focus = id;
    vue = null;
    dessiner();
  }

  function dessiner() {
    const centre = node(focus);
    if (!centre) return;

    while (svg.firstChild) svg.removeChild(svg.firstChild);

    // --- Fil d'Ariane et actions
    while (barre.firstChild) barre.removeChild(barre.firstChild);
    const chemin = (centre.path || []).map((id) => node(id)).filter(Boolean);
    chemin.forEach((n, i) => {
      if (i) barre.append(el('span', { class: 'faint' }, '›'));
      barre.append(el('button', {
        class: `pill${n.id === focus ? ' on' : ''}`,
        onClick: () => allerA(n.id),
      }, n.title));
    });
    barre.append(el('span', { style: { flex: 1 } }));
    if (centre.parent) {
      barre.append(el('button', { class: 'btn btn-small', onClick: () => allerA(centre.parent) }, '↑ Remonter'));
    }
    barre.append(el('button', { class: 'btn btn-small', onClick: () => allerA(S.content.roots[0]?.id) }, '⌂ Racine'));
    barre.append(el('button', { class: 'btn btn-small', onClick: () => { vue = null; dessiner(); } }, '⤢ Recadrer'));

    // --- Disposition
    // On n'affiche les petits-enfants que s'ils tiennent : au-delà, la vue
    // devient un nuage de points illisible et il vaut mieux descendre d'un cran.
    const nbPetitsEnfants = (centre.children || []).reduce((s, c) => s + (c.children || []).length, 0);
    const profondeur = nbPetitsEnfants > 0 && nbPetitsEnfants <= 26 ? 2 : 1;
    const places = disposer(centre, profondeur);
    const parent = centre.parent ? node(centre.parent) : null;
    const yFocus = places.find((p) => p.noeud.id === centre.id).y;
    if (parent) places.push({ noeud: parent, x: -COL, y: yFocus, profondeur: -1, estParent: true });

    const parId = new Map(places.map((p) => [p.noeud.id, p]));

    // --- Liens
    const liens = svgEl('g');
    for (const p of places) {
      const pere = p.estParent ? null : (p.noeud.parent ? parId.get(p.noeud.parent) : null);
      if (!pere) continue;
      const rA = pere.profondeur === 0 ? R_FOCUS : (pere.profondeur === -1 ? R_ENFANT : R_ENFANT);
      const x1 = pere.x + rA;
      const x2 = p.x - (p.profondeur === 2 ? R_PETIT : R_ENFANT);
      const milieu = (x1 + x2) / 2;
      liens.append(svgEl('path', {
        class: `g-lien${p.profondeur === 1 ? ' actif' : ''}`,
        d: `M ${x1} ${pere.y} C ${milieu} ${pere.y}, ${milieu} ${p.y}, ${x2} ${p.y}`,
      }));
    }
    // Lien parent → focus
    if (parent) {
      const pp = parId.get(parent.id);
      liens.append(svgEl('path', {
        class: 'g-lien actif',
        d: `M ${pp.x + R_ENFANT} ${pp.y} C ${pp.x + COL / 2} ${pp.y}, ${-COL / 2} ${yFocus}, ${-R_FOCUS} ${yFocus}`,
      }));
    }
    svg.append(liens);

    // --- Nœuds
    for (const p of places) {
      const n = p.noeud;
      const score = masteryAggregate(n.id);
      const rayon = p.profondeur === 0 ? R_FOCUS : (p.profondeur === 2 ? R_PETIT : R_ENFANT);
      const enfants = (n.children || []).length;
      const nbExos = exercisesOf(n.id).length;

      const g = svgEl('g', {
        class: `g-noeud${n.id === focus ? ' focus' : ''}${n.id === selectedId ? ' selection' : ''}`,
        transform: `translate(${p.x} ${p.y})`,
      });

      g.append(svgEl('circle', { class: 'g-disque', r: rayon, fill: couleur(score) }));

      // Le score au centre des gros nœuds.
      if (p.profondeur <= 0 && score !== null) {
        g.append(svgEl('text', {
          class: 'g-texte', 'text-anchor': 'middle', y: 4,
          style: 'fill:#08121a;font-weight:700',
        }, document.createTextNode(`${Math.round(score)}`)));
      }

      const largeurTexte = p.profondeur === 2 ? 26 : 34;
      const label = svgEl('text', {
        class: `g-texte${p.profondeur === 2 ? ' petit' : ''}`,
        x: rayon + 8, y: 4,
      }, document.createTextNode(tronquer(n.title, largeurTexte)));
      g.append(label);

      // Badge : nombre d'enfants ou d'exercices.
      if (p.profondeur <= 1) {
        const info = enfants ? `${enfants} sous-notion${enfants > 1 ? 's' : ''}` : (nbExos ? `${nbExos} exercice${nbExos > 1 ? 's' : ''}` : (sheet(n.id) ? 'fiche' : ''));
        if (info) {
          g.append(svgEl('text', { class: 'g-badge', x: rayon + 8, y: 17 }, document.createTextNode(info)));
        }
      }

      const titre = svgEl('title');
      titre.textContent = `${n.title}\n${score === null ? 'non évalué' : `maîtrise ${Math.round(score)} %`}`
        + `\n${descendants(n.id).length} notions · ${nbExos} exercices`;
      g.append(titre);

      g.addEventListener('click', () => {
        if (onSelect) onSelect(n.id);
        if ((n.children || []).length && n.id !== focus) allerA(n.id);
      });

      svg.append(g);
    }

    // --- Cadrage
    if (!vue) {
      const xs = places.map((p) => p.x);
      const ys = places.map((p) => p.y);
      const bx = Math.min(...xs) - 70;
      const by = Math.min(...ys) - 55;
      const bw = Math.max(...xs) - Math.min(...xs) + 70 + LARGEUR_LIBELLE;
      const bh = Math.max(...ys) - Math.min(...ys) + 110;

      // On ajuste au conteneur sans jamais descendre sous une échelle lisible :
      // si le contenu est plus large que la place disponible, on laisse défiler.
      const rect = svg.getBoundingClientRect();
      const pw = rect.width || 900;
      const ph = rect.height || 560;
      // On autorise l'agrandissement au-delà de 100 % : une notion à trois ou
      // quatre sous-nœuds occupait sinon un dixième du cadre, perdue au milieu
      // d'une grande zone vide. Le plafond évite l'effet loupe sur un nœud seul.
      const echelle = Math.min(pw / bw, ph / bh, ECHELLE_MAX);
      const k = Math.max(echelle, ECHELLE_MIN);
      const w = pw / k;
      const h = ph / k;
      vue = { x: bx - (w - bw) / 2, y: by - (h - bh) / 2, w, h };
    }
    svg.setAttribute('viewBox', `${vue.x} ${vue.y} ${vue.w} ${vue.h}`);
  }

  // --- Zoom et déplacement -----------------------------------------------------

  svg.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (!vue) return;
    const facteur = e.deltaY > 0 ? 1.12 : 1 / 1.12;
    const rect = svg.getBoundingClientRect();
    // On zoome autour du pointeur pour que le contenu visé reste sous le curseur.
    const px = vue.x + ((e.clientX - rect.left) / rect.width) * vue.w;
    const py = vue.y + ((e.clientY - rect.top) / rect.height) * vue.h;
    const w = Math.max(300, Math.min(6000, vue.w * facteur));
    const h = w * (vue.h / vue.w);
    vue = { x: px - (px - vue.x) * (w / vue.w), y: py - (py - vue.y) * (h / vue.h), w, h };
    svg.setAttribute('viewBox', `${vue.x} ${vue.y} ${vue.w} ${vue.h}`);
  }, { passive: false });

  let glisse = null;
  svg.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.g-noeud')) return;
    glisse = { x: e.clientX, y: e.clientY, vue: { ...vue } };
    svg.setPointerCapture(e.pointerId);
  });
  svg.addEventListener('pointermove', (e) => {
    if (!glisse) return;
    const rect = svg.getBoundingClientRect();
    const dx = ((e.clientX - glisse.x) / rect.width) * glisse.vue.w;
    const dy = ((e.clientY - glisse.y) / rect.height) * glisse.vue.h;
    vue = { ...glisse.vue, x: glisse.vue.x - dx, y: glisse.vue.y - dy };
    svg.setAttribute('viewBox', `${vue.x} ${vue.y} ${vue.w} ${vue.h}`);
  });
  const finGlisse = () => { glisse = null; };
  svg.addEventListener('pointerup', finGlisse);
  svg.addEventListener('pointercancel', finGlisse);
  svg.addEventListener('pointerleave', finGlisse);

  dessiner();

  return {
    element: hote,
    focusSur(id) {
      if (!node(id)) return;
      allerA((node(id).children || []).length ? id : (node(id).parent || id));
    },
    rafraichir(nouvelleSelection) {
      selectedId = nouvelleSelection;
      dessiner();
    },
  };
}
