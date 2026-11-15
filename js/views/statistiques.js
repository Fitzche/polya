import { el, clear, formatDuration, todayISO, formatDate } from '../ui.js';
import { S, allNodes, masteryAggregate, masteryOf, node, exerciseState, exercisesOf, activityByDay, streaks, sheet } from '../state.js';

// Petit graphe en barres en SVG : suffisant et sans dépendance.
//
// `vide` remplace le graphe quand aucune donnée n'est encore enregistrée : un
// cadre de 190 px entièrement noir laisse croire à un écran cassé, alors que le
// message dit ce qu'il faut faire pour le remplir.
function barChart(data, { height = 160, color = 'var(--accent)', format = (v) => String(v), vide = null } = {}) {
  const total = data.reduce((s, d) => s + (d.value || 0), 0);
  if (vide && total === 0) {
    return el('div', { class: 'empty', style: { minHeight: `${height}px`, display: 'grid', placeContent: 'center' } },
      el('div', {}, vide));
  }
  const max = Math.max(1, ...data.map((d) => d.value));
  const width = Math.max(320, data.length * 26);
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', `0 0 ${width} ${height + 26}`);
  svg.setAttribute('style', `width:100%;height:${height + 30}px`);
  data.forEach((d, i) => {
    const h = (d.value / max) * height;
    const x = i * (width / data.length) + 3;
    const w = width / data.length - 6;
    const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    rect.setAttribute('x', String(x));
    rect.setAttribute('y', String(height - h));
    rect.setAttribute('width', String(Math.max(2, w)));
    rect.setAttribute('height', String(Math.max(0, h)));
    rect.setAttribute('rx', '3');
    rect.setAttribute('fill', d.color || color);
    rect.append(Object.assign(document.createElementNS('http://www.w3.org/2000/svg', 'title'), { textContent: `${d.label} : ${format(d.value)}` }));
    svg.append(rect);
    if (d.tick) {
      const text = document.createElementNS('http://www.w3.org/2000/svg', 'text');
      text.setAttribute('x', String(x + w / 2));
      text.setAttribute('y', String(height + 16));
      text.setAttribute('text-anchor', 'middle');
      text.setAttribute('font-size', '10');
      text.setAttribute('fill', 'currentColor');
      text.setAttribute('opacity', '.55');
      text.textContent = d.tick;
      svg.append(text);
    }
  });
  return svg;
}

export default function statistiques({ host, navigate, setCrumbs }) {
  setCrumbs([{ label: 'Statistiques' }]);
  host.append(el('h1', {}, 'Statistiques'));

  const days = activityByDay();
  const st = streaks(days);
  const leaves = allNodes().filter((n) => !n.children?.length);

  // --- Couverture du contenu
  const withSheet = leaves.filter((n) => sheet(n.id)).length;
  const withEx = leaves.filter((n) => exercisesOf(n.id).length > 0).length;
  const evaluated = leaves.filter((n) => masteryAggregate(n.id) !== null).length;
  const solved = Object.values(S.data.exercises).filter((e) => ['resolu', 'aide'].includes(e.status)).length;
  const totalMinutes = S.data.sessions.reduce((a, s) => a + s.minutes, 0);

  host.append(el('div', { class: 'grid grid-4' },
    el('div', { class: 'stat accent' },
      // « Chronométré » plutôt que « cumulé » : ce total ne compte que les
      // séances lancées au minuteur, jamais le travail fait sans l'avoir démarré.
      el('div', {
        class: 'label',
        title: 'Somme des séances lancées au minuteur. Le travail fait sans démarrer le minuteur n\'y figure pas.',
      }, 'Temps chronométré'),
      el('div', { class: 'value' }, formatDuration(totalMinutes)),
      el('div', { class: 'sub' }, `${S.data.sessions.length} séance(s)`)),
    el('div', { class: 'stat blue' },
      el('div', { class: 'label' }, 'Exercices traités'),
      el('div', { class: 'value' }, String(solved)),
      el('div', { class: 'sub' }, `sur ${S.content.exercises.length}`)),
    el('div', { class: 'stat violet' },
      el('div', { class: 'label' }, 'Notions évaluées'),
      el('div', { class: 'value' }, `${evaluated}`),
      el('div', { class: 'sub' }, `sur ${leaves.length} feuilles`)),
    el('div', { class: 'stat amber' },
      el('div', { class: 'label' }, 'Jours actifs'),
      el('div', { class: 'value' }, String(st.activeDays)),
      el('div', { class: 'sub' }, `record ${st.best} j d'affilée`))));

  // --- Activité par semaine (52 semaines)
  const weeks = [];
  const cursor = new Date();
  cursor.setHours(12, 0, 0, 0);
  cursor.setDate(cursor.getDate() - ((cursor.getDay() + 6) % 7));   // lundi courant
  for (let i = 51; i >= 0; i -= 1) {
    const start = new Date(cursor);
    start.setDate(start.getDate() - i * 7);
    let minutes = 0;
    for (let d = 0; d < 7; d += 1) {
      const day = new Date(start);
      day.setDate(start.getDate() + d);
      minutes += days.get(todayISO(day))?.minutes || 0;
    }
    weeks.push({ label: `semaine du ${formatDate(todayISO(start))}`, value: minutes, tick: i % 4 === 0 ? `${start.getDate()}/${start.getMonth() + 1}` : '' });
  }
  host.append(el('div', { class: 'card', style: { marginTop: '14px' } },
    el('div', { class: 'card-title' }, el('h3', {}, 'Minutes travaillées par semaine')),
    el('div', { class: 'scroll-x' }, barChart(weeks, {
      format: (v) => formatDuration(v),
      vide: 'Aucune séance chronométrée pour l\'instant — démarre le minuteur depuis la barre latérale, ou depuis une notion de l\'arbre.',
    }))));

  // --- Répartition de la maîtrise
  const buckets = [0, 0, 0, 0, 0];
  for (const n of leaves) {
    const s = masteryAggregate(n.id);
    if (s === null) continue;
    buckets[Math.min(4, Math.floor(s / 20))] += 1;
  }
  const colors = ['var(--rose)', 'var(--rose)', 'var(--amber)', 'var(--accent)', 'var(--accent)'];
  host.append(el('div', { class: 'grid grid-2', style: { marginTop: '14px' } },
    el('div', { class: 'card' },
      el('div', { class: 'card-title' }, el('h3', {}, 'Répartition de la maîtrise')),
      barChart(buckets.map((v, i) => ({ label: `${i * 20}–${i * 20 + 20}%`, value: v, tick: `${i * 20}`, color: colors[i] })), {
        vide: 'Aucune notion évaluée — passe le test de positionnement pour remplir l\'arbre d\'un coup.',
      }),
      el('div', { class: 'faint center' }, 'nombre de notions par tranche de maîtrise')),
    el('div', { class: 'card' },
      el('div', { class: 'card-title' }, el('h3', {}, 'Exercices par difficulté')),
      (() => {
        const data = [1, 2, 3, 4, 5].map((d) => {
          const list = S.content.exercises.filter((e) => (e.difficulty || 3) === d);
          const done = list.filter((e) => ['resolu', 'aide'].includes(exerciseState(e.id).status)).length;
          return { label: `difficulté ${d}`, value: list.length, done, tick: String(d) };
        });
        const wrap = el('div', {});
        wrap.append(barChart(data));
        wrap.append(el('div', { class: 'bars', style: { marginTop: '10px' } }, data.map((d) => el('div', { class: 'bar-row' },
          el('span', {}, `Difficulté ${d.tick}`),
          el('div', { class: 'bar-track' }, el('div', { class: 'bar-fill', style: { width: `${d.value ? 100 * d.done / d.value : 0}%` } })),
          el('span', { class: 'faint' }, `${d.done}/${d.value}`)))));
        return wrap;
      })())));

  // --- Couverture par branche
  const card = el('div', { class: 'card', style: { marginTop: '14px' } },
    el('div', { class: 'card-title' }, el('h3', {}, 'Couverture du contenu par branche')));
  const table = el('table', { class: 'data' },
    el('thead', {}, el('tr', {},
      el('th', {}, 'Branche'), el('th', {}, 'Notions'), el('th', {}, 'Fiches'),
      el('th', {}, 'Exercices'), el('th', {}, 'Questions test'), el('th', {}, 'Maîtrise'))));
  const tbody = el('tbody', {});
  for (const root of S.content.roots) {
    const sub = [root, ...allNodes().filter((n) => n.path?.[0] === root.id && n.id !== root.id)];
    const subLeaves = sub.filter((n) => !n.children?.length);
    const exs = sub.reduce((a, n) => a + exercisesOf(n.id).length, 0);
    const qs = S.content.placement.filter((q) => node(q.node)?.path?.[0] === root.id).length;
    const score = masteryAggregate(root.id);
    tbody.append(el('tr', { style: { cursor: 'pointer' }, onClick: () => navigate('arbre', root.id) },
      el('td', {}, root.title),
      el('td', {}, `${subLeaves.length}`),
      el('td', {}, `${sub.filter((n) => sheet(n.id)).length}`),
      el('td', {}, `${exs}`),
      el('td', {}, `${qs}`),
      el('td', {}, score === null ? '—' : `${Math.round(score)}%`)));
  }
  table.append(tbody);
  card.append(table);
  host.append(card);

  // --- Points faibles
  const weakest = leaves
    .map((n) => ({ n, s: masteryAggregate(n.id) }))
    .filter((x) => x.s !== null && x.s < 60)
    .sort((a, b) => a.s - b.s)
    .slice(0, 20);
  if (weakest.length) {
    const weakCard = el('div', { class: 'card', style: { marginTop: '14px' } },
      el('div', { class: 'card-title' }, el('h3', {}, 'Vingt notions les plus fragiles')));
    for (const w of weakest) {
      weakCard.append(el('div', { class: 'row tight', style: { padding: '4px 0', cursor: 'pointer' }, onClick: () => navigate('arbre', w.n.id) },
        el('span', { class: 'grow', style: { flex: 1 } }, w.n.title),
        el('span', { class: 'faint' }, (w.n.path || []).slice(0, -1).map((p) => node(p)?.title).filter(Boolean).slice(-1)[0] || ''),
        el('span', { class: `tag ${w.s < 35 ? 'rose' : 'amber'}` }, `${Math.round(w.s)}%`)));
    }
    host.append(weakCard);
  }
}
