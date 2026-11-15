// Calendrier d'activité façon GitHub : une colonne par semaine, une case par jour,
// intensité pondérée par le « poids » de la journée (exercices, minutes, points).
import { el, todayISO, formatDate, formatDuration } from '../ui.js';
import { activityByDay, heatLevels, levelFor, streaks } from '../state.js';

const JOURS = ['Lun', '', 'Mer', '', 'Ven', '', 'Dim'];
const MOIS = ['jan', 'fév', 'mar', 'avr', 'mai', 'juin', 'juil', 'août', 'sep', 'oct', 'nov', 'déc'];

const TYPE_LABELS = {
  exercice: 'exercice', revision: 'révision', seance: 'séance', maitrise: 'notion progressée',
  mathraining: 'Mathraining', positionnement: 'positionnement', objectif: 'objectif atteint', fiche: 'fiche',
};

const INVARIABLES = new Set(['mathraining', 'positionnement']);

function describe(day) {
  if (!day) return 'Aucune activité';
  const parts = [];
  for (const [type, count] of Object.entries(day.types)) {
    const label = TYPE_LABELS[type] || type;
    parts.push(`${count} ${label}${count > 1 && !INVARIABLES.has(type) ? 's' : ''}`);
  }
  if (day.gain) parts.push(`+${Math.round(day.gain)} pts de maîtrise`);
  if (day.minutes) parts.push(formatDuration(day.minutes));
  if (day.points) parts.push(`${day.points} pts MR`);
  return parts.join(' · ');
}

export function heatmap({ weeks = 53, onSelect = null } = {}) {
  const days = activityByDay();
  const thresholds = heatLevels(days);
  const today = new Date();
  today.setHours(12, 0, 0, 0);

  // On termine la grille sur la semaine courante, lundi en première ligne.
  const end = new Date(today);
  const shift = (end.getDay() + 6) % 7;           // 0 = lundi
  end.setDate(end.getDate() + (6 - shift));       // dimanche de la semaine en cours
  const start = new Date(end);
  start.setDate(start.getDate() - weeks * 7 + 1);

  const grid = el('div', { class: 'heatmap' });
  const months = el('div', { class: 'hm-months' });
  const todayKey = todayISO();
  let lastMonth = -1;

  for (let w = 0; w < weeks; w += 1) {
    const col = el('div', { class: 'hm-col' });
    let labelled = false;
    for (let d = 0; d < 7; d += 1) {
      const date = new Date(start);
      date.setDate(start.getDate() + w * 7 + d);
      if (date > today) {
        col.append(el('div', { class: 'hm-cell', style: { visibility: 'hidden' } }));
        continue;
      }
      const key = todayISO(date);
      const day = days.get(key);
      const level = levelFor(day?.weight || 0, thresholds);
      const cell = el('div', {
        class: `hm-cell${key === todayKey ? ' today' : ''}`,
        dataset: { level: String(level), date: key },
        title: `${formatDate(key)} — ${describe(day)}`,
        onClick: () => onSelect && onSelect(key, day),
      });
      col.append(cell);
      if (!labelled && d === 0) {
        labelled = true;
        if (date.getMonth() !== lastMonth && date.getDate() <= 7) {
          lastMonth = date.getMonth();
          months.append(el('span', { style: { width: '15px', flex: 'none' }, text: MOIS[lastMonth] }));
        } else {
          months.append(el('span', { style: { width: '15px', flex: 'none' } }));
        }
      }
    }
    grid.append(col);
  }

  const legend = el('div', { class: 'hm-legend' },
    el('span', {}, 'Moins'),
    ...[0, 1, 2, 3, 4].map((l) => el('div', { class: 'hm-cell', dataset: { level: String(l) } })),
    el('span', {}, 'Plus'));

  const s = streaks(days);
  const total = [...days.values()].reduce((a, d) => a + d.count, 0);

  return el('div', {},
    el('div', { class: 'heatmap-wrap' },
      el('div', { style: { display: 'flex' } },
        el('div', { class: 'hm-days' }, JOURS.map((j) => el('span', {}, j))),
        el('div', {}, months, grid))),
    el('div', { class: 'row', style: { marginTop: '10px' } },
      el('span', { class: 'faint' }, `${total} activités sur ${days.size} jours actifs`),
      el('span', { class: 'spacer' }),
      el('span', { class: 'faint' }, `Série actuelle : ${s.current} j · record : ${s.best} j`),
      legend));
}

export { describe as describeDay };
