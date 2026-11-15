// Le mur : un plan de travail infini où l'on pose des cartes — notes, images,
// liens, problèmes, visualisations — qu'on déplace, redimensionne et relie.
//
// Modèle : `S.data.mur = { elements, liens, vue }`. Chaque carte a une
// position et une taille dans les coordonnées de la toile ; la vue (décalage
// et zoom) est appliquée par une transformation CSS sur la toile entière, ce
// qui rend le déplacement et le zoom gratuits — aucune carte n'est repeinte.
// Les liens sont un calque SVG sous les cartes, recalculé quand une carte bouge.

import { el, clear, prose, modal, confirmDialog, toast, uid, contains } from '../ui.js';
import { S, save, api, node } from '../state.js';
import { enveloppesLatex } from '../components/latex.js';
import { carteVisualisation, aideVisualisation } from '../components/carte-visualisation.js';
import { carteCroquis } from '../components/encre.js';
import { ouvrirReconnaissance, imageDe } from '../components/image-formule.js';

const TAILLES = { note: [260, 180], image: [320, 240], lien: [260, 110], probleme: [320, 220], visualisation: [360, 300], croquis: [400, 280] };
const ICONES = { note: '✎', image: '▣', lien: '🔗', probleme: '∫', visualisation: '◱', croquis: '✍' };
const ZOOM_MIN = 0.25;
const ZOOM_MAX = 3;

export default function mur({ host, navigate, setCrumbs }) {
  setCrumbs([{ label: 'Mur' }]);
  host.classList.add('no-pad');

  const M = S.data.mur = S.data.mur || { elements: [], liens: [], vue: { x: 0, y: 0, zoom: 1 } };
  M.elements = M.elements || [];
  M.liens = M.liens || [];
  M.vue = M.vue || { x: 0, y: 0, zoom: 1 };

  let minuteur = null;
  const enregistrer = () => { clearTimeout(minuteur); minuteur = setTimeout(() => save('mur'), 400); };

  // --- Squelette
  const toile = el('div', { class: 'mur-toile' });
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'mur-liens');
  const defs = document.createElementNS('http://www.w3.org/2000/svg', 'defs');
  defs.innerHTML = '<marker id="mur-fleche" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="var(--text-faint)"/></marker>';
  svg.append(defs);
  toile.append(svg);
  const zone = el('div', { class: 'mur' }, toile);
  const barre = el('div', { class: 'mur-barre' });
  const etat = el('div', { class: 'mur-etat faint' });
  host.append(barre, zone, etat);

  const cartes = new Map();   // id → { element, spec }
  let selection = null;
  let modeRelier = null;      // null | { depuis: id|null }

  const appliquerVue = () => {
    toile.style.transform = `translate(${M.vue.x}px, ${M.vue.y}px) scale(${M.vue.zoom})`;
    etat.textContent = `${M.elements.length} carte(s) · ${M.liens.length} lien(s) · zoom ${Math.round(M.vue.zoom * 100)} %`;
  };

  // Coordonnées de toile du centre de la zone visible : là où naissent les cartes.
  const centreVisible = () => {
    const r = zone.getBoundingClientRect();
    return { x: (r.width / 2 - M.vue.x) / M.vue.zoom, y: (r.height / 2 - M.vue.y) / M.vue.zoom };
  };

  // --- Liens
  const peindreLiens = () => {
    for (const n of [...svg.children]) if (n !== defs) n.remove();
    for (const lien of M.liens) {
      const a = M.elements.find((e) => e.id === lien.de);
      const b = M.elements.find((e) => e.id === lien.a);
      if (!a || !b) continue;
      const ca = { x: a.x + a.w / 2, y: a.y + a.h / 2 };
      const cb = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
      // Le trait part du bord de chaque carte, pas de son centre : on recule
      // le long de la direction jusqu'à sortir du rectangle.
      const bord = (c, r, vers) => {
        const dx = vers.x - c.x; const dy = vers.y - c.y;
        const tx = dx ? (r.w / 2) / Math.abs(dx) : Infinity;
        const ty = dy ? (r.h / 2) / Math.abs(dy) : Infinity;
        const t = Math.min(tx, ty);
        return { x: c.x + dx * t, y: c.y + dy * t };
      };
      const p = bord(ca, a, cb);
      const q = bord(cb, b, ca);
      const trait = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      trait.setAttribute('x1', p.x); trait.setAttribute('y1', p.y);
      trait.setAttribute('x2', q.x); trait.setAttribute('y2', q.y);
      trait.setAttribute('class', 'mur-lien');
      trait.setAttribute('marker-end', 'url(#mur-fleche)');
      svg.append(trait);
      const mx = (p.x + q.x) / 2; const my = (p.y + q.y) / 2;
      const groupe = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      groupe.setAttribute('class', 'mur-lien-libelle');
      groupe.setAttribute('transform', `translate(${mx}, ${my})`);
      const texte = document.createElementNS('http://www.w3.org/2000/svg', 'text');
      texte.textContent = lien.libelle || '•';
      texte.setAttribute('text-anchor', 'middle');
      texte.setAttribute('dy', '4');
      const largeur = Math.max(18, (lien.libelle || '').length * 6.5 + 12);
      const fond = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
      fond.setAttribute('x', -largeur / 2); fond.setAttribute('y', -10);
      fond.setAttribute('width', largeur); fond.setAttribute('height', 20); fond.setAttribute('rx', 10);
      groupe.append(fond, texte);
      groupe.addEventListener('click', (e) => { e.stopPropagation(); editerLien(lien); });
      svg.append(groupe);
    }
  };

  const editerLien = (lien) => {
    const champ = el('input', { type: 'text', value: lien.libelle || '', placeholder: 'implique, contre-exemple, voir aussi…' });
    modal('Lien', el('div', {}, el('label', { class: 'field' }, el('span', {}, 'Libellé'), champ)), {
      actions: [
        { label: 'Supprimer le lien', class: 'btn-danger', onClick: () => { M.liens = M.liens.filter((l) => l !== lien); peindreLiens(); enregistrer(); appliquerVue(); } },
        { label: 'Enregistrer', class: 'btn-primary', onClick: () => { lien.libelle = champ.value.trim(); peindreLiens(); enregistrer(); } },
      ],
    });
  };

  const relier = (de, a) => {
    if (de === a) return;
    if (M.liens.some((l) => (l.de === de && l.a === a) || (l.de === a && l.a === de))) { toast('Ces deux cartes sont déjà reliées.'); return; }
    M.liens.push({ id: uid('ln'), de, a, libelle: '' });
    peindreLiens();
    enregistrer();
    appliquerVue();
  };

  const quitterRelier = () => {
    modeRelier = null;
    zone.classList.remove('mode-relier');
    for (const { element } of cartes.values()) element.classList.remove('origine');
    barre.querySelector('.btn-relier')?.classList.remove('on');
  };

  // --- Cartes
  const selectionner = (id) => {
    selection = id;
    for (const [k, { element }] of cartes) element.classList.toggle('selectionnee', k === id);
  };

  const supprimerCarte = async (spec) => {
    if (!await confirmDialog('Supprimer cette carte ?', spec.titre || spec.type, { danger: true })) return;
    M.elements = M.elements.filter((e) => e !== spec);
    M.liens = M.liens.filter((l) => l.de !== spec.id && l.a !== spec.id);
    if (spec.type === 'image' && spec.fichier) api.mur.supprimerImage(spec.fichier);
    cartes.get(spec.id)?.element.remove();
    cartes.delete(spec.id);
    peindreLiens();
    enregistrer();
    appliquerVue();
  };

  const devant = (spec) => {
    spec.z = (Math.max(0, ...M.elements.map((e) => e.z || 0)) || 0) + 1;
    const c = cartes.get(spec.id);
    if (c) c.element.style.zIndex = String(spec.z);
  };

  function construireCarte(spec) {
    const element = el('div', { class: `carte carte-${spec.type} teinte-${spec.teinte || 0}`, dataset: { id: spec.id } });
    element.style.left = `${spec.x}px`;
    element.style.top = `${spec.y}px`;
    element.style.width = `${spec.w}px`;
    element.style.height = `${spec.h}px`;
    element.style.zIndex = String(spec.z || 0);

    const titre = el('input', { type: 'text', class: 'carte-titre', value: spec.titre || '', placeholder: spec.type === 'visualisation' ? 'Visualisation' : 'Titre' });
    titre.addEventListener('input', () => { spec.titre = titre.value; enregistrer(); });
    titre.addEventListener('pointerdown', (e) => e.stopPropagation());
    titre.addEventListener('keydown', (e) => e.stopPropagation());

    const boutons = el('div', { class: 'carte-boutons' });
    const tete = el('div', { class: 'carte-tete' }, el('span', { class: 'carte-icone' }, ICONES[spec.type]), titre, boutons);
    const corps = el('div', { class: 'carte-corps' });
    const coin = el('div', { class: 'carte-coin', title: 'Redimensionner' });
    element.append(tete, corps, coin);

    const bouton = (libelle, titreB, action) => el('button', {
      class: 'carte-bouton', title: titreB,
      onMousedown: (e) => e.stopPropagation(),
      onClick: (e) => { e.stopPropagation(); action(); },
    }, libelle);

    boutons.append(
      bouton('◐', 'Changer la couleur', () => {
        spec.teinte = ((spec.teinte || 0) + 1) % 5;
        element.className = `carte carte-${spec.type} teinte-${spec.teinte}${selection === spec.id ? ' selectionnee' : ''}`;
        enregistrer();
      }),
      bouton('⟶', 'Relier à une autre carte', () => { entrerRelier(spec.id); }));

    // Corps selon le type.
    let visu = null;
    let croquis = null;
    const peindreCorps = () => {
      clear(corps);
      if (spec.type === 'note' || (spec.type === 'probleme' && !spec.exercice)) {
        const vue = el('div', { class: 'carte-texte' });
        const rendre = () => { clear(vue); vue.append(spec.texte ? prose(spec.texte) : el('div', { class: 'faint' }, 'Double-clique pour écrire.')); };
        rendre();
        vue.addEventListener('dblclick', (e) => {
          e.stopPropagation();
          const zoneTexte = el('textarea', { class: 'carte-edition mono', spellcheck: 'false' });
          zoneTexte.value = spec.texte || '';
          enveloppesLatex(zoneTexte);
          zoneTexte.addEventListener('pointerdown', (ev) => ev.stopPropagation());
          zoneTexte.addEventListener('keydown', (ev) => { ev.stopPropagation(); if (ev.key === 'Escape') zoneTexte.blur(); });
          zoneTexte.addEventListener('blur', () => { spec.texte = zoneTexte.value; enregistrer(); peindreCorps(); });
          clear(corps);
          corps.append(zoneTexte);
          zoneTexte.focus();
        });
        corps.append(vue);
      } else if (spec.type === 'probleme') {
        const ex = S.content.exercises.find((e) => e.id === spec.exercice);
        if (!ex) { corps.append(el('div', { class: 'faint' }, 'Exercice introuvable dans la banque.')); return; }
        const notion = node(ex.node);
        corps.append(
          el('div', { class: 'faint', style: { marginBottom: '6px' } }, `${notion?.title || ex.node} · difficulté ${ex.difficulty || 3}`),
          el('div', { class: 'carte-texte' }, prose(ex.enonce || '')),
          el('div', { class: 'row', style: { marginTop: '8px' } },
            el('button', { class: 'btn btn-small', onMousedown: (e) => e.stopPropagation(), onClick: () => navigate('arbre', ex.node) }, 'Ouvrir la notion')));
      } else if (spec.type === 'image') {
        const img = el('img', { class: 'carte-image', alt: spec.titre || 'image', draggable: 'false' });
        api.mur.lireImage(spec.fichier).then((octets) => {
          img.src = URL.createObjectURL(new Blob([octets]));
        }).catch(() => { img.alt = 'image introuvable'; });
        corps.append(img,
          el('div', { class: 'carte-actions' },
            el('button', {
              class: 'btn btn-small', title: 'Lire une formule sur cette image (modèle local)',
              onMousedown: (e) => e.stopPropagation(),
              onClick: async () => {
                const octets = await api.mur.lireImage(spec.fichier);
                ouvrirReconnaissance({
                  image: new Blob([octets]),
                  onInserer: (latex, affiche) => {
                    const d = affiche ? '$$' : '$';
                    const note = ajouterCarte('note', { texte: `${d}${latex}${d}`, x: spec.x + spec.w + 30, y: spec.y });
                    relier(spec.id, note.id);
                  },
                });
              },
            }, '📷 Image → LaTeX')));
      } else if (spec.type === 'lien') {
        let hote = spec.url || '';
        try { hote = new URL(spec.url).hostname; } catch { /* adresse incomplète */ }
        corps.append(
          el('a', { class: 'carte-lien', href: '#', onMousedown: (e) => e.stopPropagation(), onClick: (e) => { e.preventDefault(); api.app.openExternal(spec.url); } },
            el('div', { class: 'title' }, spec.titre || spec.url), el('div', { class: 'faint' }, hote)),
          el('button', { class: 'btn btn-small', style: { marginTop: '6px' }, onMousedown: (e) => e.stopPropagation(), onClick: () => editerLienExterne(spec, peindreCorps) }, 'Modifier'));
      } else if (spec.type === 'visualisation') {
        visu = carteVisualisation(spec, { onChange: enregistrer });
        corps.append(visu.element);
      } else if (spec.type === 'croquis') {
        croquis = carteCroquis(spec, {
          onChange: enregistrer,
          echelle: () => M.vue.zoom,
          panDepuis,
          onLire: (blob) => ouvrirReconnaissance({
            image: blob,
            onInserer: (latex, affiche) => {
              const d = affiche ? '$$' : '$';
              const note = ajouterCarte('note', { texte: d + latex + d, x: spec.x + spec.w + 30, y: spec.y });
              relier(spec.id, note.id);
            },
          }),
        });
        corps.append(croquis.element);
      }
    };
    peindreCorps();
    if (spec.type === 'visualisation') {
      boutons.prepend(bouton('⌨', 'Afficher / masquer les commandes', () => visu?.basculerCommandes()));
    }
    boutons.append(bouton('✕', 'Supprimer', () => supprimerCarte(spec)));

    // Sélection, mode « relier », premier plan.
    element.addEventListener('pointerdown', (e) => {
      if (modeRelier) {
        e.stopPropagation();
        if (modeRelier.depuis === null) { modeRelier.depuis = spec.id; element.classList.add('origine'); etat.textContent = 'Clique maintenant sur la carte d\'arrivée.'; return; }
        relier(modeRelier.depuis, spec.id);
        quitterRelier();
        return;
      }
      selectionner(spec.id);
      devant(spec);
    });

    // Déplacement par l'en-tête et redimensionnement par le coin — souris,
    // doigt ou stylo indifféremment. La capture du pointeur garde le suivi
    // même quand la main sort de la carte.
    glisserAvec(tete, (ev, depart) => {
      spec.x = Math.round(depart.cx + (ev.clientX - depart.x) / M.vue.zoom);
      spec.y = Math.round(depart.cy + (ev.clientY - depart.y) / M.vue.zoom);
      element.style.left = `${spec.x}px`;
      element.style.top = `${spec.y}px`;
      peindreLiens();
    }, () => ({ cx: spec.x, cy: spec.y }), () => enregistrer());
    glisserAvec(coin, (ev, depart) => {
      spec.w = Math.max(140, Math.round(depart.w + (ev.clientX - depart.x) / M.vue.zoom));
      spec.h = Math.max(90, Math.round(depart.h + (ev.clientY - depart.y) / M.vue.zoom));
      element.style.width = `${spec.w}px`;
      element.style.height = `${spec.h}px`;
      peindreLiens();
    }, () => ({ w: spec.w, h: spec.h }), () => { enregistrer(); visu?.peindre(); croquis?.repeindre(); }, { arreter: true });

    cartes.set(spec.id, { element, spec, croquis });
    toile.append(element);
    return element;
  }

  function ajouterCarte(type, extra = {}) {
    const c = centreVisible();
    const [w, h] = TAILLES[type];
    const decal = (M.elements.length % 6) * 36;
    const spec = { id: uid('c'), type, x: Math.round(c.x - w / 2 + decal), y: Math.round(c.y - h / 2 + decal), w, h, teinte: 0, ...extra };
    M.elements.push(spec);
    devant(spec);
    construireCarte(spec);
    selectionner(spec.id);
    enregistrer();
    appliquerVue();
    return spec;
  }

  function entrerRelier(depuis = null) {
    modeRelier = { depuis };
    zone.classList.add('mode-relier');
    barre.querySelector('.btn-relier')?.classList.add('on');
    if (depuis) cartes.get(depuis)?.element.classList.add('origine');
    etat.textContent = depuis ? 'Clique sur la carte d\'arrivée (Échap pour annuler).' : 'Clique sur la carte de départ, puis sur celle d\'arrivée (Échap pour annuler).';
  }

  // --- Fenêtres de création
  const editerLienExterne = (spec, apres) => {
    const url = el('input', { type: 'text', value: spec.url || '', placeholder: 'https://…' });
    const titre = el('input', { type: 'text', value: spec.titre || '', placeholder: 'Titre (facultatif)' });
    modal(spec.url ? 'Modifier le lien' : 'Nouveau lien', el('div', {},
      el('label', { class: 'field' }, el('span', {}, 'Adresse'), url),
      el('label', { class: 'field' }, el('span', {}, 'Titre'), titre)), {
      actions: [{ label: 'Annuler' }, {
        label: 'Enregistrer', class: 'btn-primary',
        onClick: () => {
          const u = url.value.trim();
          if (!/^https?:\/\//.test(u)) { toast('L\'adresse doit commencer par http:// ou https://', 'warn'); return true; }
          spec.url = u; spec.titre = titre.value.trim();
          enregistrer();
          apres();
        },
      }],
    });
  };

  const choisirProbleme = () => {
    const champ = el('input', { type: 'text', placeholder: 'Mot-clé dans le titre, l\'énoncé, la notion…' });
    const liste = el('div', { class: 'mur-choix' });
    const peindre = () => {
      clear(liste);
      const q = champ.value.trim();
      const trouves = S.content.exercises.filter((ex) => !q || contains(`${ex.title} ${ex.enonce} ${node(ex.node)?.title || ''}`, q)).slice(0, 30);
      for (const ex of trouves) {
        liste.append(el('div', { class: 'list-item', style: { cursor: 'pointer' }, onClick: () => { ajouterCarte('probleme', { exercice: ex.id, titre: ex.title }); fermer(); } },
          el('div', { class: 'grow' }, el('div', { class: 'title' }, ex.title), el('div', { class: 'faint' }, node(ex.node)?.title || ex.node)),
          el('span', { class: 'tag' }, `d${ex.difficulty || 3}`)));
      }
      if (!trouves.length) liste.append(el('div', { class: 'empty' }, 'Aucun exercice ne correspond.'));
    };
    champ.addEventListener('input', peindre);
    const { close } = modal('Poser un problème', el('div', {}, champ, liste,
      el('div', { class: 'row', style: { marginTop: '10px' } },
        el('span', { class: 'faint grow' }, 'Ou un énoncé que tu écris toi-même :'),
        el('button', { class: 'btn btn-small', onClick: () => { ajouterCarte('probleme', { texte: '', titre: 'Problème' }); fermer(); } }, '+ Énoncé libre'))),
    { actions: [{ label: 'Fermer' }], width: '640px' });
    const fermer = close;
    peindre();
    setTimeout(() => champ.focus(), 40);
  };

  async function ajouterImage(fichier) {
    const octets = new Uint8Array(await fichier.arrayBuffer());
    const nom = await api.mur.ecrireImage(fichier.name || 'image.png', octets);
    ajouterCarte('image', { fichier: nom, titre: (fichier.name || '').replace(/\.[^.]+$/, '') });
  }

  const choisirImage = () => {
    const entree = el('input', { type: 'file', accept: 'image/*', hidden: true });
    entree.addEventListener('change', () => { if (entree.files[0]) ajouterImage(entree.files[0]); entree.remove(); });
    host.append(entree);
    entree.click();
  };

  // --- Barre d'outils
  const menuVisualisation = () => modal('Nouvelle visualisation', el('div', { class: 'pill-row' },
    el('button', { class: 'pill', onClick: () => { ajouterCarte('visualisation', { mode: 'fonction', commandes: null, titre: '' }); fermerMenu(); } }, 'Repère (fonctions)'),
    el('button', { class: 'pill', onClick: () => { ajouterCarte('visualisation', { mode: 'plan', commandes: null, titre: '' }); fermerMenu(); } }, 'Plan (géométrie)'),
    el('button', { class: 'pill', onClick: () => { ajouterCarte('visualisation', { mode: 'axe', commandes: null, titre: '' }); fermerMenu(); } }, 'Axe gradué')),
  { actions: [{ label: 'Annuler' }] });
  let fermerMenu = () => {};
  const menuVisu = () => { const { close } = menuVisualisation(); fermerMenu = close; };

  barre.append(
    el('button', { class: 'btn btn-small', onClick: () => ajouterCarte('note', { texte: '' }) }, '+ Note'),
    el('button', { class: 'btn btn-small', onClick: choisirImage }, '+ Image'),
    el('button', { class: 'btn btn-small', onClick: () => { const spec = { url: '', titre: '' }; editerLienExterne(spec, () => ajouterCarte('lien', spec)); } }, '+ Lien'),
    el('button', { class: 'btn btn-small', onClick: choisirProbleme }, '+ Problème'),
    el('button', { class: 'btn btn-small', onClick: menuVisu }, '+ Visualisation'),
    el('button', { class: 'btn btn-small', title: 'Écrire à la main — au stylo, un croquis naît aussi en posant la pointe sur le vide', onClick: () => ajouterCarte('croquis', { traits: [] }) }, '+ Croquis'),
    el('span', { class: 'sep' }),
    el('button', { class: 'btn btn-small btn-relier', title: 'Relier deux cartes', onClick: () => (modeRelier ? quitterRelier() : entrerRelier()) }, '⟶ Relier'),
    el('span', { class: 'spacer' }),
    el('button', { class: 'btn btn-small', title: 'Zoom arrière', onClick: () => zoomer(1 / 1.2) }, '−'),
    el('button', { class: 'btn btn-small', title: 'Zoom avant', onClick: () => zoomer(1.2) }, '+'),
    el('button', { class: 'btn btn-small', title: 'Tout voir', onClick: recentrer }, '⌂ Tout voir'),
    el('button', { class: 'btn btn-small', title: 'Aide', onClick: aide }, '?'));

  function zoomer(facteur, px = null, py = null) {
    const r = zone.getBoundingClientRect();
    const ax = px ?? r.width / 2;
    const ay = py ?? r.height / 2;
    const z = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, M.vue.zoom * facteur));
    const k = z / M.vue.zoom;
    M.vue.x = ax - (ax - M.vue.x) * k;
    M.vue.y = ay - (ay - M.vue.y) * k;
    M.vue.zoom = z;
    appliquerVue();
    enregistrer();
  }

  function recentrer() {
    if (!M.elements.length) { M.vue = { x: 0, y: 0, zoom: 1 }; appliquerVue(); return; }
    const r = zone.getBoundingClientRect();
    const xs = M.elements.map((e) => e.x); const ys = M.elements.map((e) => e.y);
    const xe = M.elements.map((e) => e.x + e.w); const ye = M.elements.map((e) => e.y + e.h);
    const minX = Math.min(...xs) - 40; const minY = Math.min(...ys) - 40;
    const maxX = Math.max(...xe) + 40; const maxY = Math.max(...ye) + 40;
    const z = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.min(r.width / (maxX - minX), r.height / (maxY - minY), 1.5)));
    M.vue = { zoom: z, x: (r.width - (maxX - minX) * z) / 2 - minX * z, y: (r.height - (maxY - minY) * z) / 2 - minY * z };
    appliquerVue();
    enregistrer();
  }

  function aide() {
    const ligne = (t, l) => el('div', { class: 'row critere' }, el('kbd', {}, t), el('span', { class: 'grow' }, l));
    modal('Le mur', el('div', {},
      el('p', { class: 'muted' }, 'Un espace libre pour poser côte à côte ce qui va ensemble : un problème, une figure, une piste, un lien vers une page, une photo de brouillon. Les cartes se déplacent par leur en-tête, se redimensionnent par le coin, et se relient par ⟶.'),
      ligne('Glisser le fond', 'déplacer la vue'), ligne('Molette', 'zoom autour du pointeur'),
      ligne('Ctrl + V', 'coller une image du presse-papiers en carte'),
      ligne('Double-clic', 'modifier une note (Markdown et LaTeX $…$ acceptés)'),
      ligne('Suppr', 'supprimer la carte sélectionnée'), ligne('Échap', 'quitter le mode « relier »'),
      el('p', { class: 'faint', style: { marginTop: '10px' } }, 'Sur une image, « Image → LaTeX » lit la formule avec le modèle local et pose une note reliée. Une visualisation se pilote par des commandes — voir son bouton « ? ».'),
      el('div', { class: 'row', style: { marginTop: '8px' } }, el('button', { class: 'btn btn-small', onClick: aideVisualisation }, 'Commandes de visualisation'))),
    { actions: [{ label: 'Fermer' }], width: '560px' });
  }

  // --- Vue : déplacement au glisser sur le fond, zoom à la molette ou au pincement.
  //
  // Trois pointeurs, trois rôles : la souris déplace la vue ; le doigt la
  // déplace aussi, et deux doigts zooment ; le stylo, lui, ne déplace jamais
  // rien — posé sur le vide, il ouvre un croquis à cet endroit et y écrit.
  const doigts = new Map();   // pointerId → { x, y }
  let pincement = null;       // { distance, zoom, mx, my }

  function panDepuis(e) {
    if (e.pointerType === 'touch') {
      doigts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      try { zone.setPointerCapture(e.pointerId); } catch { /* pointeur parti */ }
      if (doigts.size === 2) {
        const [a, b] = [...doigts.values()];
        const r = zone.getBoundingClientRect();
        pincement = { distance: Math.hypot(a.x - b.x, a.y - b.y), zoom: M.vue.zoom, mx: (a.x + b.x) / 2 - r.left, my: (a.y + b.y) / 2 - r.top, vx: M.vue.x, vy: M.vue.y };
      }
      return;
    }
    const depart = { x: e.clientX, y: e.clientY, vx: M.vue.x, vy: M.vue.y, id: e.pointerId };
    zone.classList.add('glisse');
    try { zone.setPointerCapture(e.pointerId); } catch { /* pointeur parti */ }
    const bouger = (ev) => { if (ev.pointerId !== depart.id) return; M.vue.x = depart.vx + ev.clientX - depart.x; M.vue.y = depart.vy + ev.clientY - depart.y; appliquerVue(); };
    const lacher = (ev) => {
      if (ev.pointerId !== depart.id) return;
      zone.removeEventListener('pointermove', bouger); zone.removeEventListener('pointerup', lacher); zone.removeEventListener('pointercancel', lacher);
      zone.classList.remove('glisse'); enregistrer();
    };
    zone.addEventListener('pointermove', bouger);
    zone.addEventListener('pointerup', lacher);
    zone.addEventListener('pointercancel', lacher);
  }

  zone.addEventListener('pointerdown', (e) => {
    if (e.target !== zone && e.target !== toile && e.target !== svg) return;
    if (modeRelier) { quitterRelier(); appliquerVue(); return; }
    selectionner(null);
    if (e.pointerType === 'pen') {
      // Création au geste : le croquis naît sous la pointe, et le trait commence.
      e.preventDefault();
      const r = zone.getBoundingClientRect();
      const x = (e.clientX - r.left - M.vue.x) / M.vue.zoom;
      const y = (e.clientY - r.top - M.vue.y) / M.vue.zoom;
      const spec = ajouterCarte('croquis', { x: Math.round(x - 24), y: Math.round(y - 52) });
      cartes.get(spec.id)?.croquis?.commencerDepuis(e);
      return;
    }
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    panDepuis(e);
  });
  zone.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'touch' || !doigts.has(e.pointerId)) return;
    const avant = doigts.get(e.pointerId);
    doigts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (doigts.size === 2 && pincement) {
      const [a, b] = [...doigts.values()];
      const r = zone.getBoundingClientRect();
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const z = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, pincement.zoom * (d / pincement.distance)));
      const mx = (a.x + b.x) / 2 - r.left; const my = (a.y + b.y) / 2 - r.top;
      // Le point sous les doigts reste sous les doigts : zoom autour du milieu,
      // plus le déplacement du milieu lui-même.
      const k = z / pincement.zoom;
      M.vue.x = mx - (pincement.mx - pincement.vx) * k;
      M.vue.y = my - (pincement.my - pincement.vy) * k;
      M.vue.zoom = z;
      appliquerVue();
      return;
    }
    if (doigts.size === 1) { M.vue.x += e.clientX - avant.x; M.vue.y += e.clientY - avant.y; appliquerVue(); }
  });
  const finDoigt = (e) => {
    if (!doigts.has(e.pointerId)) return;
    doigts.delete(e.pointerId);
    if (doigts.size < 2) pincement = null;
    if (!doigts.size) enregistrer();
  };
  zone.addEventListener('pointerup', finDoigt);
  zone.addEventListener('pointercancel', finDoigt);

  // Glisser générique (en-tête, coin) avec capture du pointeur.
  function glisserAvec(cible, bouger, lire, fin, { arreter = false } = {}) {
    cible.addEventListener('pointerdown', (e) => {
      if ((e.pointerType !== 'touch' && e.button !== 0) || modeRelier) return;
      e.preventDefault();
      if (arreter) e.stopPropagation();
      const depart = { x: e.clientX, y: e.clientY, id: e.pointerId, ...lire() };
      try { cible.setPointerCapture(e.pointerId); } catch { /* pointeur parti */ }
      const surMove = (ev) => { if (ev.pointerId === depart.id) bouger(ev, depart); };
      const surFin = (ev) => {
        if (ev.pointerId !== depart.id) return;
        cible.removeEventListener('pointermove', surMove); cible.removeEventListener('pointerup', surFin); cible.removeEventListener('pointercancel', surFin);
        fin();
      };
      cible.addEventListener('pointermove', surMove);
      cible.addEventListener('pointerup', surFin);
      cible.addEventListener('pointercancel', surFin);
    });
  }
  zone.addEventListener('wheel', (e) => {
    e.preventDefault();
    const r = zone.getBoundingClientRect();
    zoomer(e.deltaY > 0 ? 1 / 1.12 : 1.12, e.clientX - r.left, e.clientY - r.top);
  }, { passive: false });

  // Coller / déposer une image sur le mur.
  const onColler = (e) => {
    if (document.getElementById('modal-root')?.hidden === false) return;
    if (['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;
    const f = imageDe(e.clipboardData);
    if (f) { e.preventDefault(); ajouterImage(f); }
  };
  document.addEventListener('paste', onColler);
  zone.addEventListener('dragover', (e) => e.preventDefault());
  zone.addEventListener('drop', (e) => { e.preventDefault(); const f = imageDe(e.dataTransfer); if (f) ajouterImage(f); });

  const onTouche = (e) => {
    if (!host.isConnected) { document.removeEventListener('keydown', onTouche); document.removeEventListener('paste', onColler); return; }
    if (['INPUT', 'TEXTAREA', 'SELECT', 'CANVAS'].includes(e.target.tagName) || e.target.isContentEditable) return;
    if (document.getElementById('modal-root')?.hidden === false) return;
    if (e.key === 'Escape' && modeRelier) { quitterRelier(); appliquerVue(); }
    if (e.key === 'Delete' && selection) { const spec = M.elements.find((x) => x.id === selection); if (spec) supprimerCarte(spec); }
  };
  document.addEventListener('keydown', onTouche);

  // --- Peinture initiale
  for (const spec of M.elements) construireCarte(spec);
  peindreLiens();
  appliquerVue();
  if (!M.elements.length) {
    toile.append(el('div', { class: 'mur-vide' },
      el('div', { class: 'big' }, '❖'),
      el('h2', {}, 'Le mur est vide'),
      el('p', {}, 'Pose une note, une image, un problème ou une visualisation avec les boutons ci-dessus — ou colle une image directement.')));
    const vide = toile.querySelector('.mur-vide');
    const retirer = () => { if (M.elements.length) { vide.remove(); document.removeEventListener('click', retirer, true); } };
    document.addEventListener('click', retirer, true);
  }
}
