import { el, clear, toast, contains } from '../ui.js';
import { S, node, exerciseState, ancestors, estMathraining } from '../state.js';
import { exerciseCard, LEVEL_LABEL, STATUS_LABEL } from '../components/exercice.js';
import { ouvrirPleinEcran } from '../components/plein-ecran.js';

const state = { matiere: 'toutes', niveau: 'tous', difficulte: 0, statut: 'tous', mr: 'tous', texte: '', tri: 'difficulte', limit: 40 };

// Les clés du filtre de statut ne sont pas celles d'un exercice : « nonfaits »
// regroupe plusieurs statuts. D'où cette table distincte de STATUS_LABEL.
const FILTRE_STATUT = { nonfaits: 'jamais faits', encours: 'en cours ou bloqués', resolus: 'résolus' };

function branchOf(ex) {
  const n = node(ex.node);
  return n?.path?.[0] || 'inconnu';
}

export default function exercices({ host, param, navigate, setCrumbs }) {
  setCrumbs([{ label: 'Exercices' }]);
  if (param) state.texte = param;

  const results = el('div', {});
  const summary = el('div', { class: 'faint', style: { margin: '10px 0' } });

  const niveaux = [...new Set(S.content.exercises.map((e) => e.level).filter(Boolean))];

  const pillGroup = (label, options, key, onPaint) => el('div', { class: 'row tight', style: { marginBottom: '6px' } },
    el('span', { class: 'faint', style: { width: '80px' } }, label),
    ...options.map(([value, text]) => el('button', {
      class: `pill${state[key] === value ? ' on' : ''}`,
      onClick: () => { state[key] = value; state.limit = 40; onPaint(); },
    }, text)));

  // Filtrage et tri isolés de l'affichage : la liste sert aussi bien à peindre
  // l'écran qu'à alimenter la lecture en plein écran.
  function filtrer() {
    const list = S.content.exercises.filter((ex) => {
      if (state.matiere !== 'toutes' && branchOf(ex) !== state.matiere) return false;
      if (state.niveau !== 'tous' && ex.level !== state.niveau) return false;
      if (state.difficulte && (ex.difficulty || 3) !== state.difficulte) return false;
      const st = exerciseState(ex.id).status;
      if (state.statut === 'nonfaits' && st !== 'nouveau') return false;
      if (state.statut === 'encours' && !['encours', 'echoue'].includes(st)) return false;
      if (state.statut === 'resolus' && !['resolu', 'aide'].includes(st)) return false;
      if (state.mr === 'oui' && !estMathraining(ex.node)) return false;
      if (state.mr === 'non' && estMathraining(ex.node)) return false;
      if (state.texte) {
        const hay = `${ex.title} ${ex.enonce} ${(ex.tags || []).join(' ')} ${node(ex.node)?.title || ''}`;
        if (!contains(hay, state.texte)) return false;
      }
      return true;
    });

    if (state.tri === 'difficulte') list.sort((a, b) => (a.difficulty || 3) - (b.difficulty || 3));
    else if (state.tri === 'difficulte-desc') list.sort((a, b) => (b.difficulty || 3) - (a.difficulty || 3));
    else if (state.tri === 'aleatoire') list.sort(() => Math.random() - 0.5);
    else list.sort((a, b) => String(a.node).localeCompare(String(b.node)) || (a.difficulty || 3) - (b.difficulty || 3));
    return list;
  }

  const decrireFiltres = () => [
    state.matiere !== 'toutes' ? node(state.matiere)?.title : null,
    state.niveau !== 'tous' ? (LEVEL_LABEL[state.niveau] || state.niveau) : null,
    state.difficulte ? `difficulté ${state.difficulte}` : null,
    state.statut !== 'tous' ? FILTRE_STATUT[state.statut] : null,
    state.texte ? `« ${state.texte} »` : null,
  ].filter(Boolean).join(' · ') || 'toute la banque';

  function paint() {
    clear(results);
    const list = filtrer();

    summary.textContent = `${list.length} exercice(s) — ${list.filter((e) => ['resolu', 'aide'].includes(exerciseState(e.id).status)).length} déjà traité(s)`;

    if (!list.length) {
      results.append(el('div', { class: 'empty' }, 'Aucun exercice ne correspond à ces filtres.'));
      return;
    }
    for (const ex of list.slice(0, state.limit)) {
      results.append(exerciseCard(ex, { showNode: true }));
    }
    if (list.length > state.limit) {
      results.append(el('button', { class: 'btn btn-block', onClick: () => { state.limit += 40; paint(); } },
        `Afficher plus (${list.length - state.limit} restants)`));
    }
  }

  const searchInput = el('input', { type: 'text', placeholder: 'Mot-clé dans l\'énoncé, le titre, la notion…' });
  searchInput.value = state.texte;
  searchInput.addEventListener('input', () => { state.texte = searchInput.value; state.limit = 40; paint(); });

  host.append(el('div', { class: 'row', style: { marginBottom: '12px' } },
    el('h1', { style: { margin: 0 } }, 'Exercices'),
    el('span', { class: 'spacer' }),
    el('button', {
      class: 'btn', title: 'Traiter la sélection en plein écran',
      onClick: () => {
        const list = filtrer();
        if (!list.length) return toast('Aucun exercice ne correspond aux filtres.', 'warn');
        ouvrirPleinEcran({
          titre: `${list.length} exercice${list.length > 1 ? 's' : ''}`,
          sousTitre: decrireFiltres(),
          // Le plein écran travaille sur la sélection courante, pas sur toute
          // la banque : c'est la liste filtrée qui constitue la séance.
          contenu: el('div', {}, list.slice(0, 60).map((ex, i) => exerciseCard(ex, { showNode: true, open: i === 0 }))),
        });
      },
    }, '⛶ Plein écran'),
    el('button', { class: 'btn', onClick: () => {
      const pool = S.content.exercises.filter((e) => exerciseState(e.id).status === 'nouveau');
      if (!pool.length) return toast('Plus rien de neuf : bravo.', 'warn');
      const pick = pool[Math.floor(Math.random() * pool.length)];
      state.texte = pick.title;
      searchInput.value = pick.title;
      paint();
      toast(`Au hasard : ${pick.title}`);
    } }, '🎲 Exercice au hasard')));

  const filters = el('div', { class: 'card' },
    searchInput,
    el('div', { style: { marginTop: '10px' } },
      pillGroup('Matière', [['toutes', 'Toutes'], ...S.content.roots.map((r) => [r.id, r.title])], 'matiere', paintAll),
      pillGroup('Niveau', [['tous', 'Tous'], ...niveaux.map((n) => [n, LEVEL_LABEL[n] || n])], 'niveau', paintAll),
      pillGroup('Difficulté', [[0, 'Toutes'], [1, '1 — accroche'], [2, '2'], [3, '3'], [4, '4'], [5, '5 — costaud']], 'difficulte', paintAll),
      pillGroup('Statut', [['tous', 'Tous'], ['nonfaits', 'Jamais faits'], ['encours', 'En cours / bloqués'], ['resolus', 'Résolus']], 'statut', paintAll),
      pillGroup('Mathraining', [['tous', 'Peu importe'], ['oui', '▲ Couvert'], ['non', 'Hors Mathraining']], 'mr', paintAll),
      pillGroup('Tri', [['difficulte', 'Difficulté ↑'], ['difficulte-desc', 'Difficulté ↓'], ['theme', 'Par thème'], ['aleatoire', 'Aléatoire']], 'tri', paintAll)));

  function paintAll() {
    clear(host);
    exercices({ host, param: null, navigate, setCrumbs });
  }

  host.append(filters, summary, results);
  paint();
}
