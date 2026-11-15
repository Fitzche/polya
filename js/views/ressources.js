import { el, clear, toast, formatDate, confirmDialog, modal } from '../ui.js';
import { S, api, node, allNodes } from '../state.js';

export default function ressources({ host, navigate, setCrumbs }) {
  setCrumbs([{ label: 'Ressources' }]);
  const listHost = el('div', {});
  let filterKind = 'tous';
  let filterText = '';

  const search = el('input', { type: 'text', placeholder: 'Filtrer par nom, notion, note…' });
  search.addEventListener('input', () => { filterText = search.value.toLowerCase(); paint(); });

  const kindRow = el('div', { class: 'pill-row', style: { marginTop: '10px' } });

  host.append(el('div', { class: 'row', style: { marginBottom: '14px' } },
    el('h1', { style: { margin: 0 } }, 'Ressources'),
    el('span', { class: 'spacer' }),
    el('button', { class: 'btn', onClick: () => api.resources.openFolder('') }, 'Ouvrir le dossier Ressources'),
    el('button', { class: 'btn btn-primary', onClick: async () => {
      const target = await pickNode();
      if (!target) return;
      const files = await api.resources.pick(target);
      if (!files.length) return;
      await api.resources.add(target, files, { mode: 'copie' });
      toast(`${files.length} fichier(s) ajouté(s).`);
      paint();
    } }, '+ Ajouter')),
    el('div', { class: 'card' }, search, kindRow),
    listHost);

  function pickNode() {
    return new Promise((resolve) => {
      const select = el('select', {}, allNodes()
        .sort((a, b) => a.title.localeCompare(b.title, 'fr'))
        .map((n) => el('option', { value: n.id }, `${'· '.repeat(n.depth)}${n.title}`)));
      modal('Rattacher à une notion', el('div', {},
        el('p', { class: 'faint' }, 'Choisis la notion à laquelle ces fichiers se rapportent.'), select), {
        actions: [
          { label: 'Annuler', onClick: () => resolve(null) },
          { label: 'Choisir', class: 'btn-primary', onClick: () => resolve(select.value) },
        ],
        onClose: () => resolve(null),
      });
    });
  }

  async function paint() {
    clear(listHost);
    const items = await api.resources.list(null);

    const kinds = [...new Set(items.map((r) => r.kind))].sort();
    clear(kindRow);
    for (const [value, label] of [['tous', 'Tous'], ...kinds.map((k) => [k, k])]) {
      kindRow.append(el('button', { class: `pill${filterKind === value ? ' on' : ''}`, onClick: () => { filterKind = value; paint(); } }, label));
    }

    const filtered = items.filter((r) => {
      if (filterKind !== 'tous' && r.kind !== filterKind) return false;
      if (!filterText) return true;
      return `${r.name} ${node(r.nodeId)?.title || ''} ${r.note || ''}`.toLowerCase().includes(filterText);
    });

    if (!filtered.length) {
      listHost.append(el('div', { class: 'empty' },
        el('div', { class: 'big' }, '▤'),
        el('p', {}, items.length ? 'Aucune ressource ne correspond au filtre.' : 'Aucune ressource pour l\'instant.'),
        el('p', { class: 'faint' }, 'Astuce : depuis une notion de l\'arbre, onglet Ressources, tu peux glisser-déposer des PDF directement.')));
      return;
    }

    const byNode = new Map();
    for (const r of filtered) {
      const key = r.nodeId || '—';
      if (!byNode.has(key)) byNode.set(key, []);
      byNode.get(key).push(r);
    }

    listHost.append(el('div', { class: 'faint', style: { margin: '12px 0' } },
      `${filtered.length} ressource(s) · ${(filtered.reduce((s, r) => s + (r.size || 0), 0) / 1048576).toFixed(1)} Mo`));

    for (const [nodeId, list] of byNode) {
      const n = node(nodeId);
      listHost.append(el('div', { class: 'row', style: { margin: '16px 0 6px' } },
        el('h3', { style: { margin: 0, cursor: n ? 'pointer' : 'default' }, onClick: () => n && navigate('arbre', nodeId) },
          n ? n.title : 'Sans notion'),
        el('span', { class: 'tag' }, `${list.length}`)));
      for (const r of list) {
        listHost.append(el('div', { class: 'list-item' },
          el('span', { class: 'tag' }, r.kind),
          el('div', { class: 'grow' },
            el('div', { class: 'title', style: { cursor: 'pointer' }, onClick: () => api.resources.open(r.file) }, r.name),
            el('div', { class: 'faint' }, `${r.mode} · ${(r.size / 1024).toFixed(0)} Ko · ajouté le ${formatDate(r.addedAt)}${r.exists === false ? ' · INTROUVABLE' : ''}`)),
          el('button', { class: 'btn btn-small', onClick: () => api.resources.open(r.file) }, 'Ouvrir'),
          el('button', { class: 'btn btn-small', onClick: () => api.resources.reveal(r.file) }, 'Dossier'),
          el('button', { class: 'btn btn-small btn-danger', onClick: async () => {
            if (await confirmDialog('Retirer', `Retirer « ${r.name} » ?`, { danger: true })) {
              await api.resources.remove(r.id, { deleteFile: true });
              paint();
            }
          } }, '×')));
      }
    }
  }

  paint();
}
