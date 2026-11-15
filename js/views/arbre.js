import { el, clear, prose, toast, formatDate, progressBar, uid, confirmDialog, contains } from '../ui.js';
import {
  S, api, node, sheet, exercisesOf, masteryAggregate, masteryOf, setMastery,
  descendants, ancestors, save, ensureCard, logActivity, feedGoals, mathrainingDe,
} from '../state.js';
import { ficheView } from '../components/fiche.js';
import { grapheView } from '../components/graphe.js';
import { exerciseCard, LEVEL_LABEL } from '../components/exercice.js';
import { ouvrirPleinEcran } from '../components/plein-ecran.js';

const expanded = new Set();
let selected = null;
let filter = '';

function meterColor(score) {
  if (score === null) return 'var(--border)';
  if (score >= 75) return 'var(--accent)';
  if (score >= 45) return 'var(--amber)';
  return 'var(--rose)';
}

function matches(n, needle) {
  if (!needle) return true;
  const hay = `${n.title} ${(n.tags || []).join(' ')} ${n.summary || ''}`;
  if (contains(hay, needle)) return true;
  return (n.children || []).some((c) => matches(c, needle));
}

function renderTree(host, onSelect) {
  clear(host);
  const needle = filter.trim().toLowerCase();

  const build = (n, depth) => {
    if (!matches(n, needle)) return null;
    const hasChildren = (n.children || []).length > 0;
    const isOpen = expanded.has(n.id) || (needle && depth < 4);
    const score = masteryAggregate(n.id);

    const row = el('div', { class: `tnode-row${selected === n.id ? ' selected' : ''}` },
      el('span', { class: 'tnode-caret' }, hasChildren ? (isOpen ? '▾' : '▸') : '·'),
      el('span', { class: 'tnode-title', title: n.title }, n.title),
      n.badge ? el('span', { class: 'tag' }, n.badge) : null,
      // Repère Mathraining : un simple triangle, pour ne pas alourdir une ligne
      // d'arbre déjà dense. Le nœud qui porte la correspondance est plein, ses
      // descendants qui en héritent sont estompés.
      (() => {
        const mr = mathrainingDe(n.id);
        if (!mr) return null;
        const propre = mr.noeud.id === n.id;
        return el('span', {
          class: `mr-puce${propre ? ' propre' : ''}`,
          title: propre
            ? `Mathraining — chapitre${mr.chapitres.length > 1 ? 's' : ''} ${mr.chapitres.join(', ')}`
            : `Couvert par Mathraining via « ${mr.noeud.title} »`,
        }, '▲');
      })(),
      el('span', { class: 'tnode-meter' }, el('i', { style: { width: `${score ?? 0}%`, background: meterColor(score) } })));

    row.addEventListener('click', (e) => {
      if (hasChildren && (e.offsetX < 18 || selected === n.id)) {
        if (expanded.has(n.id)) expanded.delete(n.id); else expanded.add(n.id);
      } else if (hasChildren) {
        expanded.add(n.id);
      }
      onSelect(n.id);
    });

    const wrap = el('div', { class: 'tnode', dataset: { kind: n.kind || 'notion' } }, row);
    if (hasChildren && isOpen) {
      const kids = el('div', { class: 'tnode-children' });
      for (const child of n.children) {
        const built = build(child, depth + 1);
        if (built) kids.append(built);
      }
      wrap.append(kids);
    }
    return wrap;
  };

  for (const root of S.content.roots) {
    const built = build(root, 0);
    if (built) host.append(built);
  }
  if (!host.childNodes.length) host.append(el('div', { class: 'empty' }, 'Aucune notion ne correspond.'));
}

// --- Panneau de détail --------------------------------------------------------

function masteryControl(n, onChange) {
  const own = masteryOf(n.id);
  const agg = masteryAggregate(n.id);
  const value = own ?? (agg === null ? 0 : Math.round(agg));

  const output = el('span', { class: 'mono' }, own === null ? '—' : `${value}%`);
  const slider = el('input', { type: 'range', min: '0', max: '100', step: '5', value: String(value), style: { width: '200px' } });
  slider.addEventListener('input', () => { output.textContent = `${slider.value}%`; });
  slider.addEventListener('change', () => {
    setMastery(n.id, Number(slider.value), { source: 'manuel', confidence: 1 });
    onChange();
  });

  return el('div', { class: 'row' },
    el('span', { class: 'faint' }, 'Maîtrise'),
    slider,
    output,
    own === null && agg !== null ? el('span', { class: 'tag' }, `hérité : ${Math.round(agg)}%`) : null,
    el('span', { class: 'spacer' }),
    ...[['Jamais vu', 0], ['Fragile', 30], ['Ça vient', 60], ['Solide', 85], ['Maîtrisé', 100]].map(([label, v]) =>
      el('button', {
        class: 'pill' + (own !== null && Math.abs(own - v) < 8 ? ' on' : ''),
        onClick: () => { setMastery(n.id, v, { source: 'manuel' }); onChange(); },
      }, label)));
}

function tabs(defs) {
  const bar = el('div', { class: 'pill-row', style: { marginBottom: '14px' } });
  const body = el('div', {});
  let active = defs[0]?.key;
  const paint = () => {
    clear(body);
    for (const btn of bar.children) btn.classList.toggle('on', btn.dataset.key === active);
    const def = defs.find((d) => d.key === active);
    if (def) body.append(def.render());
  };
  for (const def of defs) {
    const btn = el('button', { class: 'pill', dataset: { key: def.key }, onClick: () => { active = def.key; paint(); } },
      def.label, def.count ? el('span', { class: 'faint' }, ` ${def.count}`) : null);
    bar.append(btn);
  }
  paint();
  return { bar, body, actif: () => active };
}

async function resourcesPanel(nodeId) {
  const host = el('div', {});
  const list = el('div', {});

  const refresh = async () => {
    clear(list);
    const items = await api.resources.list(nodeId);
    if (!items.length) {
      list.append(el('div', { class: 'empty' },
        el('div', { class: 'big' }, '▤'),
        el('div', {}, 'Aucune ressource. Glisse des fichiers ici, ou utilise le bouton ci-dessus.')));
      return;
    }
    for (const r of items) {
      list.append(el('div', { class: 'list-item' },
        el('span', { class: 'tag' }, r.kind),
        el('div', { class: 'grow' },
          el('div', { class: 'title', style: { cursor: 'pointer' }, onClick: () => api.resources.open(r.file) }, r.name),
          el('div', { class: 'faint' }, `${r.mode === 'copie' ? 'copié' : 'lié'} · ${(r.size / 1024).toFixed(0)} Ko · ${formatDate(r.addedAt)}${r.exists ? '' : ' · FICHIER INTROUVABLE'}`)),
        el('button', { class: 'btn btn-small', onClick: () => api.resources.open(r.file) }, 'Ouvrir'),
        el('button', { class: 'btn btn-small', onClick: () => api.resources.reveal(r.file) }, 'Dossier'),
        el('button', { class: 'btn btn-small btn-danger', onClick: async () => {
          if (await confirmDialog('Retirer la ressource', `Retirer « ${r.name} » ? Le fichier copié part à la corbeille.`, { danger: true })) {
            await api.resources.remove(r.id, { deleteFile: true });
            refresh();
          }
        } }, '×')));
    }
  };

  const drop = el('div', {
    class: 'card',
    style: { borderStyle: 'dashed', textAlign: 'center', color: 'var(--text-faint)', marginBottom: '12px' },
  }, 'Glisse des fichiers ici pour les rattacher à cette notion');

  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.style.borderColor = 'var(--accent)'; });
  drop.addEventListener('dragleave', () => { drop.style.borderColor = ''; });
  drop.addEventListener('drop', async (e) => {
    e.preventDefault();
    drop.style.borderColor = '';
    const files = [...e.dataTransfer.files].map((f) => api.resources.pathForFile(f)).filter(Boolean);
    if (!files.length) return toast('Impossible de lire le chemin de ces fichiers.', 'error');
    await api.resources.add(nodeId, files, { mode: 'copie' });
    toast(`${files.length} ressource(s) ajoutée(s).`);
    refresh();
  });

  host.append(el('div', { class: 'row', style: { marginBottom: '12px' } },
    el('button', { class: 'btn btn-primary', onClick: async () => {
      const files = await api.resources.pick(nodeId);
      if (!files.length) return;
      await api.resources.add(nodeId, files, { mode: 'copie' });
      toast(`${files.length} ressource(s) copiée(s).`);
      refresh();
    } }, '+ Ajouter des fichiers'),
    el('button', { class: 'btn', onClick: async () => {
      const files = await api.resources.pick(nodeId);
      if (!files.length) return;
      await api.resources.add(nodeId, files, { mode: 'lien' });
      refresh();
    } }, 'Lier sans copier'),
    el('span', { class: 'spacer' }),
    el('button', { class: 'btn btn-small', onClick: () => api.resources.openFolder(nodeId) }, 'Ouvrir le dossier')),
    drop, list);

  await refresh();
  return host;
}

function notesPanel(nodeId) {
  const area = el('textarea', { style: { minHeight: '320px' }, placeholder: 'Tes notes : démonstrations refaites, erreurs récurrentes, idées de problèmes… Le Markdown et le LaTeX ($x^2$) sont acceptés.' });
  area.value = S.data.notes[nodeId] || '';
  const preview = el('div', { class: 'card' });
  const paint = () => { clear(preview); preview.append(prose(area.value || '*Aperçu de tes notes.*')); };
  area.addEventListener('input', () => { S.data.notes[nodeId] = area.value; save('notes'); });
  area.addEventListener('blur', paint);
  paint();
  return el('div', { class: 'grid grid-2' }, area, preview);
}

function mathrainingPanel(n) {
  const chapters = S.data.mathraining?.chapters || [];
  const linked = (n.mathraining || []).map((id) => chapters.find((c) => c.id === id) || { id, title: `Chapitre ${id}`, state: 'inconnu' });
  const host = el('div', {});
  if (!linked.length) {
    host.append(el('div', { class: 'empty' }, 'Aucun chapitre Mathraining associé à cette notion.'));
    return host;
  }
  for (const c of linked) {
    host.append(el('div', { class: 'list-item' },
      el('div', { class: 'grow' },
        el('div', { class: 'title' }, c.title),
        el('div', { class: 'faint' }, c.questionCount ? `${c.solvedCount}/${c.questionCount} exercices résolus` : 'non synchronisé')),
      el('span', { class: `tag ${c.state === 'termine' ? 'accent' : c.state === 'verrouille' ? '' : 'amber'}` }, c.state),
      el('button', { class: 'btn btn-small', onClick: () => api.mathraining.openChapter(c.id) }, 'Ouvrir sur le site')));
  }
  return host;
}

// Onglets de la lecture en plein écran.
//
// Le panneau latéral rattache les exercices au nœud qui les porte ; or ils sont
// attachés aux feuilles, si bien qu'un chapitre ouvert en plein écran n'affichait
// que son cours et la liste de ses sous-notions. Pour travailler, il fallait
// sortir, ouvrir chaque sous-notion, et recommencer. On rassemble donc ici les
// exercices de toute la descendance, groupés par notion.
function ongletsPleinEcran(n, fiche, refreshTree) {
  const onglets = [];
  // Pas de plan ici : le sommaire latéral du plein écran le double exactement.
  if (fiche) onglets.push({ key: 'cours', label: 'Cours', render: () => ficheView(fiche, { sommaire: false }) });

  const groupes = [];
  const ajouter = (noeud) => {
    const liste = exercisesOf(noeud.id);
    if (liste.length) groupes.push({ noeud, liste });
  };
  ajouter(n);
  for (const d of descendants(n.id)) ajouter(d);

  const total = groupes.reduce((s, g) => s + g.liste.length, 0);
  if (total) {
    onglets.push({
      key: 'exercices',
      label: 'Exercices',
      count: total,
      render: () => {
        const zone = el('div', {});
        // Sur une matière entière la descendance dépasse 250 exercices : même
        // avec un corps de carte construit à la demande, tout afficher gonflait
        // l'écran de l'arbre à plus de 6 000 nœuds. On dévoile par paquets.
        const PAQUET = 25;
        let limite = PAQUET;

        const peindre = () => {
          clear(zone);
          let reste = limite;
          let premier = true;
          for (const g of groupes) {
            if (reste <= 0) break;
            const part = g.liste.slice(0, reste);
            if (g.noeud.id !== n.id || groupes.length > 1) {
              zone.append(el('h3', { class: 'pe-groupe' }, g.noeud.title,
                el('span', { class: 'faint' }, ` — ${g.liste.length} exercice${g.liste.length > 1 ? 's' : ''}`)));
            }
            for (const ex of part) {
              zone.append(exerciseCard(ex, { open: premier, onChange: refreshTree }));
              premier = false;
            }
            reste -= part.length;
          }
          if (limite < total) {
            zone.append(el('button', {
              class: 'btn btn-block', style: { marginTop: '12px' },
              onClick: () => { limite += PAQUET * 2; peindre(); },
            }, `Afficher plus (${total - limite} restants)`));
          }
        };

        peindre();
        return zone;
      },
    });
  }
  return onglets;
}

function detailPanel(host, id, navigate, refreshTree) {
  const n = node(id);
  clear(host);
  if (!n) {
    host.append(el('div', { class: 'empty' }, 'Sélectionne une notion dans l\'arbre.'));
    return;
  }

  const trail = ancestors(id);
  host.append(el('div', { class: 'faint', style: { marginBottom: '4px' } },
    trail.map((a, i) => [
      i ? el('span', {}, ' › ') : null,
      el('a', { onClick: () => { selected = a.id; expanded.add(a.id); refreshTree(); detailPanel(host, a.id, navigate, refreshTree); } }, a.title),
    ])));

  host.append(el('div', { class: 'row' },
    el('h1', { style: { margin: 0 } }, n.title),
    el('span', { class: 'spacer' }),
    n.levels?.map((l) => el('span', { class: 'tag blue' }, LEVEL_LABEL[l] || l)),
    n.kind ? el('span', { class: 'tag' }, n.kind) : null));

  if (n.summary) host.append(el('p', { class: 'muted', style: { marginTop: '6px' } }, n.summary));

  host.append(el('div', { class: 'card', style: { margin: '14px 0' } },
    masteryControl(n, () => { refreshTree(); detailPanel(host, id, navigate, refreshTree); })));

  if (n.prereqs?.length) {
    host.append(el('div', { class: 'row tight', style: { marginBottom: '12px' } },
      el('span', { class: 'faint' }, 'Prérequis :'),
      ...n.prereqs.map((p) => {
        const target = node(p);
        const score = masteryAggregate(p);
        return el('button', {
          class: `pill${score !== null && score >= 55 ? ' on' : ''}`,
          onClick: () => { selected = p; expanded.add(p); refreshTree(); detailPanel(host, p, navigate, refreshTree); },
        }, target ? target.title : p, score !== null ? ` ${Math.round(score)}%` : '');
      })));
  }

  const fiche = sheet(id);
  const kids = n.children || [];

  const defs = [];
  if (fiche) defs.push({ key: 'cours', label: 'Cours', render: () => ficheView(fiche) });
  // Même agrégation qu'en plein écran : sur un chapitre, les exercices sont
  // portés par les feuilles, et n'afficher que les siens revenait à prétendre
  // qu'un chapitre entier n'en a aucun.
  const exos = ongletsPleinEcran(n, null, refreshTree);

  const sousOnglet = kids.length ? {
      key: 'sous',
      label: 'Sous-notions',
      count: kids.length,
      render: () => el('div', {}, kids.map((c) => {
        const score = masteryAggregate(c.id);
        return el('div', { class: 'list-item', style: { cursor: 'pointer' }, onClick: () => { selected = c.id; expanded.add(c.id); refreshTree(); detailPanel(host, c.id, navigate, refreshTree); } },
          el('div', { class: 'grow' },
            el('div', { class: 'title' }, c.title),
            c.summary ? el('div', { class: 'faint' }, c.summary) : null),
          el('span', { style: { width: '90px' } }, progressBar((score ?? 0) / 100)),
          el('span', { class: 'faint', style: { width: '42px', textAlign: 'right' } }, score === null ? '—' : `${Math.round(score)}%`));
      })),
  } : null;

  // Sur une branche sans cours propre (« Mathématiques », « Analyse »), on entre
  // par les sous-notions : c'est la carte du territoire. Ouvrir d'emblée sur les
  // 250 exercices de la descendance n'aide personne et alourdit l'écran.
  if (!fiche && sousOnglet) defs.push(sousOnglet, ...exos);
  else { defs.push(...exos); if (sousOnglet) defs.push(sousOnglet); }

  defs.push({ key: 'ressources', label: 'Ressources', render: () => {
    const holder = el('div', { class: 'loading' }, 'Chargement…');
    resourcesPanel(id).then((panel) => { clear(holder); holder.className = ''; holder.append(panel); });
    return holder;
  } });
  defs.push({ key: 'notes', label: 'Notes', render: () => notesPanel(id) });
  if (n.mathraining?.length) defs.push({ key: 'mr', label: 'Mathraining', render: () => mathrainingPanel(n) });

  if (!defs.length) {
    host.append(el('div', { class: 'empty' }, 'Pas encore de contenu pour cette notion.'));
    return;
  }

  const { bar, body, actif } = tabs(defs);

  const actions = el('div', { class: 'row', style: { marginBottom: '14px' } },
    el('button', {
      class: 'btn btn-small btn-primary', title: 'Lire en plein écran — Échap pour sortir',
      onClick: () => ouvrirPleinEcran({
        titre: n.title,
        sousTitre: (n.path || []).slice(0, -1).map((p) => node(p)?.title).filter(Boolean).join(' › '),
        onglets: ongletsPleinEcran(n, fiche, refreshTree),
        actif: actif(),
      }),
    }, '⛶ Plein écran'),
    el('button', { class: 'btn btn-small', onClick: () => {
      // Toutes les cartes de la fiche entrent dans le cycle de révision.
      const cards = fiche?.cartes || [];
      if (!cards.length) return toast('Cette fiche ne propose pas de cartes de révision.', 'warn');
      cards.forEach((c, i) => ensureCard(`${id}#${i}`, { nodeId: id, question: c.q, reponse: c.r }));
      toast(`${cards.length} carte(s) ajoutée(s) aux révisions.`);
    } }, '↺ Réviser cette fiche'),
    el('button', { class: 'btn btn-small', onClick: () => {
      const entry = logActivity('fiche', { ref: id, label: `Fiche lue : ${n.title}` });
      feedGoals(entry);
      toast('Lecture enregistrée.');
    } }, '✓ Fiche lue'),
    el('span', { class: 'spacer' }),
    el('button', { class: 'btn btn-small', onClick: () => {
      import('../app.js').then((m) => { m.startSession(`Travail : ${n.title}`, id); toast('Séance démarrée.'); });
    } }, '⏱ Travailler cette notion'));

  host.append(actions, bar, body);
}

let mode = 'graphe';   // 'graphe' ou 'liste'

export default function arbre({ host, param, navigate, setCrumbs }) {
  setCrumbs([{ label: 'Arbre des savoirs' }]);
  host.classList.add('no-pad');

  if (param && node(param)) {
    selected = param;
    for (const id of node(param).path || []) expanded.add(id);
  }
  if (!selected && S.content.roots.length) {
    selected = S.content.roots[0].id;
    expanded.add(selected);
  }

  const detailHost = el('div', { class: 'tree-detail' });
  const treeHost = el('div', { style: { flex: '1 1 auto', minHeight: '0', overflowY: 'auto' } });
  let graphe = null;

  // Sélectionner un nœud : met à jour le panneau de droite et la vue active.
  const choisir = (id) => {
    selected = id;
    location.hash = `#arbre/${encodeURIComponent(id)}`;
    detailPanel(detailHost, id, navigate, rafraichir);
    if (mode === 'liste') paintTree();
    else if (graphe) graphe.rafraichir(id);
  };

  const rafraichir = () => {
    if (mode === 'liste') paintTree();
    else if (graphe) graphe.rafraichir(selected);
  };

  const paintTree = () => renderTree(treeHost, choisir);

  const searchInput = el('input', { type: 'text', placeholder: 'Filtrer l\'arbre…', style: { marginBottom: '10px' } });
  searchInput.value = filter;
  searchInput.addEventListener('input', () => { filter = searchInput.value; paintTree(); });

  const stats = el('div', { class: 'faint', style: { marginBottom: '10px' } },
    `${S.content.index.size} notions · ${S.content.exercises.length} exercices`);

  // Bascule graphe / liste, conservée d'une visite à l'autre.
  const bascule = (nouveau) => {
    if (mode === nouveau) return;
    mode = nouveau;
    clear(host);
    arbre({ host, param: selected, navigate, setCrumbs });
  };
  const selecteur = () => el('div', { class: 'pill-row' },
    el('button', { class: `pill${mode === 'graphe' ? ' on' : ''}`, onClick: () => bascule('graphe') }, '◉ Graphe'),
    el('button', { class: `pill${mode === 'liste' ? ' on' : ''}`, onClick: () => bascule('liste') }, '☰ Liste'));

  const layout = el('div', { class: 'tree-layout' });

  if (mode === 'liste') {
    const panel = el('div', { class: 'tree-panel' },
      el('div', { class: 'row', style: { marginBottom: '8px' } },
        selecteur(),
        el('span', { class: 'spacer' }),
        el('button', { class: 'btn btn-small', onClick: () => { expanded.clear(); paintTree(); } }, 'Tout replier')),
      searchInput, stats, treeHost);
    layout.append(panel, detailHost);
    host.append(layout);
    paintTree();
  } else {
    // En mode graphe, la vue occupe la plus grande colonne et le détail passe à droite.
    layout.style.gridTemplateColumns = '1fr minmax(340px, 460px)';
    graphe = grapheView({
      focusId: node(selected)?.parent || selected,
      selectedId: selected,
      onSelect: choisir,
    });
    const panel = el('div', { class: 'tree-panel', style: { borderRight: '1px solid var(--border)' } },
      el('div', { class: 'row', style: { marginBottom: '8px' } },
        selecteur(),
        el('span', { class: 'spacer' }),
        stats),
      graphe.element);
    layout.append(panel, detailHost);
    host.append(layout);
    graphe.focusSur(selected);
  }

  detailPanel(detailHost, selected, navigate, rafraichir);
}
