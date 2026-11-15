// Carte d'exercice : énoncé, indices dévoilables un par un, solution, suivi.
import { el, prose, difficultyDots, toast, formatDate } from '../ui.js';
import {
  S, exerciseState, setExerciseState, logActivity, feedGoals, bumpMastery, node, save,
  mathrainingDe,
} from '../state.js';

const STATUS_LABEL = {
  nouveau: 'Non commencé',
  encours: 'En cours',
  resolu: 'Résolu',
  aide: 'Résolu avec aide',
  echoue: 'Bloqué',
};

const LEVEL_LABEL = {
  '2nde': 'Seconde', '1ere': 'Première', 'tle-spe': 'Terminale spé', 'tle-expertes': 'Maths expertes',
  'prepa1': 'Prépa 1re année', 'prepa2': 'Prépa 2e année', 'l1': 'L1', 'l2': 'L2', 'l3': 'L3',
  'olympiade': 'Olympiades', 'sup': 'Sup', 'spe': 'Spé',
};

export function exerciseCard(ex, { open = false, onChange = null, showNode = false } = {}) {
  const state = exerciseState(ex.id);
  const body = el('div', { class: 'exercise-body' });
  const wrap = el('div', { class: 'exercise', dataset: { id: ex.id } });

  const statusTag = el('span', { class: `tag ${state.status === 'resolu' ? 'accent' : state.status === 'echoue' ? 'rose' : state.status === 'aide' ? 'amber' : ''}` },
    STATUS_LABEL[state.status] || state.status);

  // Marquage Mathraining : l'objectif de l'utilisateur est d'avancer là-bas en
  // travaillant ici, il doit donc voir d'un coup d'œil ce qui y correspond.
  const mr = mathrainingDe(ex.node);

  const head = el('div', { class: 'exercise-head' },
    difficultyDots(ex.difficulty || 3),
    el('span', { class: 'ex-title' }, ex.title || 'Exercice'),
    mr ? el('span', {
      class: 'tag mr-tag',
      title: `Correspond à Mathraining — ${mr.noeud.title} (chapitre${mr.chapitres.length > 1 ? 's' : ''} ${mr.chapitres.join(', ')})`,
    }, '▲ Mathraining') : null,
    showNode && node(ex.node) ? el('span', { class: 'tag' }, node(ex.node).title) : null,
    ex.level ? el('span', { class: 'tag blue' }, LEVEL_LABEL[ex.level] || ex.level) : null,
    ex.source ? el('span', { class: 'tag violet' }, ex.source) : null,
    statusTag,
    el('span', { class: 'faint' }, open ? '▾' : '▸'));

  // Le corps n'est construit qu'au premier dépliage. Sur l'écran Exercices,
  // quarante cartes repliées faisaient tout de même rendre quarante énoncés,
  // solutions et commentaires complets — formules KaTeX comprises, soit plus de
  // 40 000 nœuds pour une liste dont on ne lit qu'une carte à la fois.
  let construit = false;

  const basculer = (ouvrir) => {
    if (ouvrir && !construit) { construireCorps(); construit = true; }
    body.hidden = !ouvrir;
    head.lastChild.textContent = ouvrir ? '▾' : '▸';
  };

  head.addEventListener('click', () => basculer(body.hidden));

  function construireCorps() {
  body.append(prose(ex.enonce || ex.statement || ''));

  if (ex.figure) body.append(el('div', { class: 'faint', html: ex.figure }));

  // Les indices se dévoilent l'un après l'autre : on ne grille pas tout d'un coup.
  const indices = ex.indices || ex.hints || [];
  if (indices.length) {
    const hintBox = el('div', { class: 'reveal' });
    let shown = 0;
    const btn = el('button', { class: 'btn btn-small' }, `Indice 1/${indices.length}`);
    const list = el('div', {});
    btn.addEventListener('click', () => {
      if (shown >= indices.length) return;
      list.append(el('div', { class: 'callout methode' },
        el('div', { class: 'callout-head' }, `Indice ${shown + 1}`),
        prose(indices[shown])));
      shown += 1;
      if (shown >= indices.length) btn.disabled = true;
      else btn.textContent = `Indice ${shown + 1}/${indices.length}`;
      if (state.status === 'nouveau') update({ status: 'encours' });
    });
    hintBox.append(btn, list);
    body.append(hintBox);
  }

  if (ex.reponse) {
    body.append(el('details', { class: 'reveal' },
      el('summary', {}, 'Réponse'),
      el('div', { class: 'reveal-body' }, prose(ex.reponse))));
  }

  if (ex.solution) {
    body.append(el('details', { class: 'reveal' },
      el('summary', {}, 'Solution détaillée'),
      el('div', { class: 'reveal-body' }, prose(ex.solution))));
  }

  if (ex.commentaire) {
    body.append(el('details', { class: 'reveal' },
      el('summary', {}, 'Commentaire — ce qu\'il faut retenir'),
      el('div', { class: 'reveal-body' }, prose(ex.commentaire))));
  }

  function update(patch, { activity = null } = {}) {
    const next = setExerciseState(ex.id, patch);
    statusTag.textContent = STATUS_LABEL[next.status] || next.status;
    statusTag.className = `tag ${next.status === 'resolu' ? 'accent' : next.status === 'echoue' ? 'rose' : next.status === 'aide' ? 'amber' : ''}`;
    if (activity) {
      const entry = logActivity('exercice', {
        ref: ex.node,
        label: ex.title,
        difficulty: ex.difficulty || 3,
        extra: { exerciseId: ex.id },
      });
      feedGoals(entry);
    }
    if (onChange) onChange(next);
  }

  const marks = el('div', { class: 'row', style: { marginTop: '12px' } },
    el('button', { class: 'btn btn-small btn-primary', onClick: () => {
      update({ status: 'resolu', attempts: (state.attempts || 0) + 1 }, { activity: true });
      bumpMastery(ex.node, 4 + (ex.difficulty || 3), 'exercice');
      toast('Exercice validé.');
    } }, '✓ Résolu'),
    el('button', { class: 'btn btn-small', onClick: () => {
      update({ status: 'aide', attempts: (state.attempts || 0) + 1 }, { activity: true });
      bumpMastery(ex.node, 2, 'exercice');
    } }, 'Résolu avec aide'),
    el('button', { class: 'btn btn-small btn-danger', onClick: () => {
      update({ status: 'echoue', attempts: (state.attempts || 0) + 1 });
      bumpMastery(ex.node, -3, 'exercice');
    } }, 'Bloqué'),
    el('span', { class: 'spacer' }),
    state.lastAt ? el('span', { class: 'faint' }, `dernier passage : ${formatDate(state.lastAt)}`) : null);

  const noteField = el('textarea', {
    placeholder: 'Notes personnelles sur cet exercice (idée clé, erreur commise…)',
    style: { marginTop: '8px' },
  });
  noteField.value = state.notes || '';
  noteField.addEventListener('change', () => update({ notes: noteField.value }));

  body.append(marks, noteField);
  }

  basculer(open);
  wrap.append(head, body);
  return wrap;
}

export { STATUS_LABEL, LEVEL_LABEL };
