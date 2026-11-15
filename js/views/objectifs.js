import { el, clear, modal, toast, progressBar, formatDate, relativeDays, todayISO, confirmDialog } from '../ui.js';
import { S, addGoal, updateGoal, removeGoal, goalProgress, incrementGoal, periodKey, node, allNodes, logActivity } from '../state.js';

const AUTO_LABEL = {
  aucun: 'Suivi manuel',
  exercices: 'Exercices validés dans Polya',
  minutes: 'Minutes de séance',
  'points-mr': 'Points Mathraining gagnés',
  revisions: 'Cartes révisées',
};

const PERIOD_LABEL = { jour: 'par jour', semaine: 'par semaine', mois: 'par mois' };

function goalForm(existing, onSave) {
  const g = existing || {
    title: '', kind: 'ponctuel', scope: 'perso', auto: 'aucun',
    target: 10, unit: 'exercices', period: 'semaine', due: '', nodeId: '',
  };

  const field = (label, control) => el('label', { class: 'field' }, el('span', {}, label), control);

  const title = el('input', { type: 'text', placeholder: 'Ex. : terminer le chapitre Arithmétique de Mathraining' });
  title.value = g.title;
  const kind = el('select', {}, [['ponctuel', 'Ponctuel (une fois)'], ['recurrent', 'Récurrent (chaque période)']]
    .map(([v, t]) => el('option', { value: v, selected: g.kind === v }, t)));
  const scope = el('select', {}, [['perso', 'Personnel'], ['mathraining', 'Mathraining'], ['arbre', 'Notion de l\'arbre']]
    .map(([v, t]) => el('option', { value: v, selected: g.scope === v }, t)));
  const auto = el('select', {}, Object.entries(AUTO_LABEL)
    .map(([v, t]) => el('option', { value: v, selected: g.auto === v }, t)));
  const target = el('input', { type: 'number', min: '1', step: '1' });
  target.value = String(g.target);
  const unit = el('input', { type: 'text', placeholder: 'exercices, minutes, points…' });
  unit.value = g.unit;
  const period = el('select', {}, Object.entries(PERIOD_LABEL)
    .map(([v, t]) => el('option', { value: v, selected: g.period === v }, t)));
  const due = el('input', { type: 'date' });
  due.value = g.due || '';
  const nodeSelect = el('select', {}, [el('option', { value: '' }, '— aucune —'),
    ...allNodes().filter((n) => n.depth >= 1).sort((a, b) => a.title.localeCompare(b.title, 'fr'))
      .map((n) => el('option', { value: n.id, selected: g.nodeId === n.id }, `${n.title}`))]);

  const periodRow = field('Période', period);
  const dueRow = field('Échéance', due);
  const sync = () => {
    periodRow.hidden = kind.value !== 'recurrent';
    dueRow.hidden = kind.value === 'recurrent';
  };
  kind.addEventListener('change', sync);
  sync();

  const body = el('div', {},
    field('Intitulé', title),
    el('div', { class: 'grid grid-2' }, field('Type', kind), field('Portée', scope)),
    el('div', { class: 'grid grid-2' }, field('Cible', target), field('Unité', unit)),
    el('div', { class: 'grid grid-2' }, periodRow, dueRow),
    field('Alimentation automatique', auto),
    field('Notion liée (facultatif)', nodeSelect));

  modal(existing ? 'Modifier l\'objectif' : 'Nouvel objectif', body, {
    actions: [
      { label: 'Annuler' },
      { label: 'Enregistrer', class: 'btn-primary', onClick: () => {
        if (!title.value.trim()) { toast('Il faut un intitulé.', 'error'); return true; }
        onSave({
          title: title.value.trim(),
          kind: kind.value,
          scope: scope.value,
          auto: auto.value,
          target: Math.max(1, Number(target.value) || 1),
          unit: unit.value.trim(),
          period: period.value,
          due: kind.value === 'recurrent' ? null : (due.value || null),
          nodeId: nodeSelect.value || null,
        });
      } },
    ],
  });
}

export default function objectifs({ host, navigate, setCrumbs }) {
  setCrumbs([{ label: 'Objectifs' }]);
  const listHost = el('div', {});

  host.append(el('div', { class: 'row', style: { marginBottom: '14px' } },
    el('h1', { style: { margin: 0 } }, 'Objectifs'),
    el('span', { class: 'spacer' }),
    el('button', { class: 'btn', onClick: () => proposeTemplates() }, 'Modèles'),
    el('button', { class: 'btn btn-primary', onClick: () => goalForm(null, (data) => { addGoal(data); toast('Objectif créé.'); paint(); }) }, '+ Nouvel objectif')), listHost);

  function proposeTemplates() {
    const templates = [
      { title: '5 exercices par semaine', kind: 'recurrent', period: 'semaine', target: 5, unit: 'exercices', auto: 'exercices', scope: 'perso' },
      { title: '45 minutes de maths par jour', kind: 'recurrent', period: 'jour', target: 45, unit: 'minutes', auto: 'minutes', scope: 'perso' },
      { title: '100 points Mathraining ce mois-ci', kind: 'recurrent', period: 'mois', target: 100, unit: 'points', auto: 'points-mr', scope: 'mathraining' },
      { title: 'Réviser 20 cartes par semaine', kind: 'recurrent', period: 'semaine', target: 20, unit: 'cartes', auto: 'revisions', scope: 'perso' },
      { title: 'Terminer les chapitres essentiels de Théorie des nombres', kind: 'ponctuel', target: 4, unit: 'chapitres', auto: 'aucun', scope: 'mathraining' },
      { title: 'Maîtriser toutes les notions de maths expertes', kind: 'ponctuel', target: 1, unit: 'objectif', auto: 'aucun', scope: 'arbre' },
    ];
    const body = el('div', {}, templates.map((t) => el('div', { class: 'list-item', style: { cursor: 'pointer' }, onClick: () => {
      addGoal(t); toast('Objectif ajouté.'); paint();
    } },
      el('div', { class: 'grow' },
        el('div', { class: 'title' }, t.title),
        el('div', { class: 'faint' }, `${t.kind === 'recurrent' ? PERIOD_LABEL[t.period] : 'ponctuel'} · ${AUTO_LABEL[t.auto]}`)))));
    modal('Modèles d\'objectifs', body, { actions: [{ label: 'Fermer' }] });
  }

  function goalRow(g) {
    const p = goalProgress(g);
    const ratio = p.value / (p.target || 1);
    const late = g.due && g.due < todayISO() && !g.done;

    const row = el('div', { class: `card${g.done ? ' done' : ''}`, style: { marginBottom: '10px', opacity: g.done ? .6 : 1 } },
      el('div', { class: 'row' },
        el('div', { class: 'grow', style: { flex: 1 } },
          el('div', { class: 'title', style: { fontWeight: 600 } }, g.title),
          el('div', { class: 'faint' },
            `${g.kind === 'recurrent' ? PERIOD_LABEL[g.period] : 'ponctuel'} · ${AUTO_LABEL[g.auto] || 'manuel'}`,
            g.nodeId && node(g.nodeId) ? ` · ${node(g.nodeId).title}` : '',
            g.due ? ` · échéance ${formatDate(g.due)} (${relativeDays(g.due)})` : '')),
        el('span', { class: `tag ${g.scope === 'mathraining' ? 'violet' : g.scope === 'arbre' ? 'blue' : ''}` }, g.scope),
        late ? el('span', { class: 'tag rose' }, 'en retard') : null,
        el('span', { class: 'mono faint' }, `${Math.round(p.value)}/${p.target} ${g.unit || ''}`)),
      el('div', { style: { margin: '8px 0' } }, progressBar(ratio, ratio >= 1 ? 'var(--accent)' : null)),
      el('div', { class: 'row tight' },
        g.auto === 'aucun' && !g.done ? el('button', { class: 'btn btn-small', onClick: () => { incrementGoal(g, 1); paint(); } }, '+1') : null,
        g.auto === 'aucun' && !g.done ? el('button', { class: 'btn btn-small', onClick: () => { incrementGoal(g, 5); paint(); } }, '+5') : null,
        el('span', { class: 'spacer' }),
        !g.done && g.kind !== 'recurrent'
          ? el('button', { class: 'btn btn-small btn-primary', onClick: () => {
              updateGoal(g.id, { done: true, doneAt: new Date().toISOString(), progress: g.target });
              logActivity('objectif', { label: `Objectif atteint : ${g.title}`, ref: g.nodeId });
              toast('Objectif validé. Bien joué.');
              paint();
            } }, '✓ Valider') : null,
        g.done ? el('button', { class: 'btn btn-small', onClick: () => { updateGoal(g.id, { done: false }); paint(); } }, 'Rouvrir') : null,
        el('button', { class: 'btn btn-small', onClick: () => goalForm(g, (data) => { updateGoal(g.id, data); paint(); }) }, 'Modifier'),
        el('button', { class: 'btn btn-small btn-danger', onClick: async () => {
          if (await confirmDialog('Supprimer', `Supprimer « ${g.title} » ?`, { danger: true })) { removeGoal(g.id); paint(); }
        } }, 'Supprimer')));
    return row;
  }

  function paint() {
    clear(listHost);
    const goals = S.data.goals;
    if (!goals.length) {
      listHost.append(el('div', { class: 'empty' },
        el('div', { class: 'big' }, '◎'),
        el('p', {}, 'Aucun objectif. Les modèles proposent des rythmes classiques (5 exercices/semaine, 45 min/jour…).')));
      return;
    }
    const recurrents = goals.filter((g) => g.kind === 'recurrent');
    const encours = goals.filter((g) => g.kind !== 'recurrent' && !g.done);
    const finis = goals.filter((g) => g.kind !== 'recurrent' && g.done);

    if (recurrents.length) {
      listHost.append(el('h2', { style: { marginTop: '6px' } }, 'Rythme régulier'),
        el('div', { class: 'faint', style: { marginBottom: '8px' } }, `Période en cours : ${periodKey('semaine')}`));
      recurrents.forEach((g) => listHost.append(goalRow(g)));
    }
    if (encours.length) {
      listHost.append(el('h2', { style: { marginTop: '18px' } }, 'Objectifs en cours'));
      encours.forEach((g) => listHost.append(goalRow(g)));
    }
    if (finis.length) {
      listHost.append(el('h2', { style: { marginTop: '18px' } }, `Atteints (${finis.length})`));
      finis.forEach((g) => listHost.append(goalRow(g)));
    }
  }

  paint();
}
