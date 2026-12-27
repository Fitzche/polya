import { el, clear, prose, fold, contains } from '../ui.js';
import { S, allNodes, node, sheet, exercisesOf, lesProblemes } from '../state.js';
import { aPlat, filtrer } from '../components/problemes.js';

const MAX = 40;

function snippet(text, needle, size = 150) {
  const idx = fold(text).indexOf(fold(needle));
  if (idx < 0) return text.slice(0, size);
  const start = Math.max(0, idx - size / 3);
  return `${start > 0 ? '…' : ''}${text.slice(start, start + size)}…`;
}

export default function recherche({ host, param, navigate, setCrumbs }) {
  const q = (param || '').trim().toLowerCase();
  setCrumbs([{ label: 'Recherche' }, { label: q || '—' }]);

  host.append(el('h1', {}, `Recherche : « ${param || ''} »`));
  if (q.length < 2) {
    host.append(el('div', { class: 'empty' }, 'Tape au moins deux caractères.'));
    return;
  }

  const results = { notions: [], fiches: [], exercices: [], notes: [], questions: [], problemes: filtrer(aPlat(lesProblemes()), { texte: q }) };

  for (const n of allNodes()) {
    const hay = `${n.title} ${(n.tags || []).join(' ')} ${n.summary || ''}`;
    if (contains(hay, q)) results.notions.push(n);
  }

  for (const [nodeId, s] of Object.entries(S.content.sheets)) {
    const text = `${s.resume || ''} ${(s.blocks || []).map((b) => `${b.title || ''} ${b.body || ''}`).join(' ')}`;
    if (contains(text, q)) results.fiches.push({ nodeId, sheet: s, text });
  }

  for (const ex of S.content.exercises) {
    const text = `${ex.title} ${ex.enonce || ''} ${(ex.tags || []).join(' ')}`;
    if (contains(text, q)) results.exercices.push(ex);
  }

  for (const [nodeId, text] of Object.entries(S.data.notes)) {
    if (contains(String(text), q)) results.notes.push({ nodeId, text });
  }

  for (const question of S.content.placement) {
    if (contains(String(question.enonce || ''), q)) results.questions.push(question);
  }

  const total = Object.values(results).reduce((a, l) => a + l.length, 0);
  host.append(el('div', { class: 'faint', style: { marginBottom: '14px' } }, `${total} résultat(s)`));

  if (!total) {
    host.append(el('div', { class: 'empty' }, 'Rien trouvé. Essaie un autre mot-clé.'));
    return;
  }

  const section = (title, list, render) => {
    if (!list.length) return;
    host.append(el('h2', { style: { marginTop: '18px' } }, `${title} (${list.length})`));
    for (const item of list.slice(0, MAX)) host.append(render(item));
    if (list.length > MAX) host.append(el('div', { class: 'faint' }, `… et ${list.length - MAX} autres`));
  };

  section('Notions', results.notions, (n) => el('div', {
    class: 'list-item', style: { cursor: 'pointer' }, onClick: () => navigate('arbre', n.id),
  },
    el('div', { class: 'grow' },
      el('div', { class: 'title' }, n.title),
      el('div', { class: 'faint' }, (n.path || []).slice(0, -1).map((p) => node(p)?.title).filter(Boolean).join(' › '))),
    el('span', { class: 'tag' }, n.kind || 'notion')));

  section('Fiches de cours', results.fiches, (f) => el('div', {
    class: 'list-item', style: { cursor: 'pointer' }, onClick: () => navigate('arbre', f.nodeId),
  },
    el('div', { class: 'grow' },
      el('div', { class: 'title' }, node(f.nodeId)?.title || f.nodeId),
      el('div', { class: 'faint' }, snippet(f.text.replace(/\s+/g, ' '), q)))));

  section('Exercices', results.exercices, (ex) => el('div', {
    class: 'list-item', style: { cursor: 'pointer' }, onClick: () => navigate('arbre', ex.node),
  },
    el('div', { class: 'grow' },
      el('div', { class: 'title' }, ex.title),
      el('div', { class: 'faint' }, snippet(String(ex.enonce || '').replace(/\s+/g, ' '), q))),
    el('span', { class: 'tag' }, `difficulté ${ex.difficulty || 3}`)));

  section('Problèmes ouverts', results.problemes, (p) => el('div', {
    class: 'list-item', style: { cursor: 'pointer' }, onClick: () => navigate('problemes', p.id),
  },
    el('div', { class: 'grow' },
      el('div', { class: 'title' }, p.nom),
      el('div', { class: 'faint' }, snippet(p.enonce.replace(/\s+/g, ' '), q))),
    el('span', { class: 'tag' }, p.nomDomaine)));

  section('Mes notes', results.notes, (nt) => el('div', {
    class: 'list-item', style: { cursor: 'pointer' }, onClick: () => navigate('arbre', nt.nodeId),
  },
    el('div', { class: 'grow' },
      el('div', { class: 'title' }, node(nt.nodeId)?.title || nt.nodeId),
      el('div', { class: 'faint' }, snippet(String(nt.text).replace(/\s+/g, ' '), q)))));

  section('Questions du test', results.questions, (question) => el('div', { class: 'list-item' },
    el('div', { class: 'grow' },
      el('div', { class: 'faint' }, snippet(String(question.enonce).replace(/\s+/g, ' '), q))),
    el('span', { class: 'tag' }, `niveau ${question.difficulty}`)));
}
