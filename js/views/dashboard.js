import { el, prose, formatDuration, formatDate, todayISO, relativeDays, progressBar, toast } from '../ui.js';
import { icone } from '../icones.js';
import {
  S, allNodes, masteryAggregate, masteryOf, dueCards, activityByDay, streaks,
  exercisesOf, node, goalProgress, exerciseState, sheet, arbresActifs,
} from '../state.js';
import { heatmap, describeDay } from '../components/heatmap.js';
import { positionDeReprise, avancement } from '../parcours.js';

const TYPE_ICON = {
  exercice: '∫', revision: '↺', seance: '⏱', mathraining: '▲',
  positionnement: '⚖', objectif: '◎', fiche: '▤', maitrise: '↗',
};

// Prochaines notions conseillées : prérequis maîtrisés, notion encore faible.
function suggestions(limit = 6) {
  const out = [];
  for (const n of allNodes()) {
    if (n.children?.length) continue;
    const own = masteryAggregate(n.id);
    if (own !== null && own >= 75) continue;
    const prereqs = n.prereqs || [];
    const ready = prereqs.every((p) => (masteryAggregate(p) ?? 0) >= 55);
    if (!ready) continue;
    const exs = exercisesOf(n.id);
    const done = exs.filter((e) => ['resolu', 'aide'].includes(exerciseState(e.id).status)).length;
    if (exs.length && done === exs.length) continue;
    out.push({ node: n, score: own ?? 0, exercises: exs.length, done, hasSheet: !!sheet(n.id) });
  }
  out.sort((a, b) => a.score - b.score || b.exercises - a.exercises);
  return out.slice(0, limit);
}

function minutesSince(days) {
  const limit = new Date();
  limit.setDate(limit.getDate() - days);
  const key = todayISO(limit);
  return S.data.activity.filter((a) => a.date >= key).reduce((sum, a) => sum + (a.minutes || 0), 0);
}

export default function dashboard({ host, navigate, setCrumbs }) {
  setCrumbs([{ label: 'Tableau de bord' }]);

  const days = activityByDay();
  const st = streaks(days);
  const leaves = allNodes().filter((n) => !n.children?.length);
  const scored = leaves.map((n) => masteryAggregate(n.id)).filter((s) => s !== null);
  const meanMastery = scored.length ? Math.round(scored.reduce((a, b) => a + b, 0) / scored.length) : null;
  const solved = Object.values(S.data.exercises).filter((e) => ['resolu', 'aide'].includes(e.status)).length;
  const mr = S.data.mathraining?.stats;
  const due = dueCards();
  const todayMinutes = days.get(todayISO())?.minutes || 0;
  const goal = S.data.profile.dailyGoalMinutes || 60;

  const name = S.data.profile.name?.trim();
  host.append(el('div', { class: 'row', style: { marginBottom: '16px' } },
    el('div', {},
      el('h1', { style: { marginBottom: '2px' } }, name ? `Bonjour ${name}` : 'Tableau de bord'),
      el('div', { class: 'faint' }, new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }))),
    el('span', { class: 'spacer' }),
    el('button', { class: 'btn', onClick: () => navigate('positionnement') }, S.data.profile.placementDone ? 'Refaire un bilan' : 'Passer le test de positionnement'),
    el('button', { class: 'btn btn-primary bureau-seul', onClick: () => navigate('arbre') }, 'Ouvrir l\'arbre')));

  // --- Aucun arbre actif : l'application n'a rien à montrer, on le dit.
  if (!arbresActifs().length) {
    host.append(el('div', { class: 'callout methode bureau-seul', style: { marginBottom: '14px' } },
      el('div', { class: 'callout-head' }, 'Aucun arbre de savoir actif'),
      el('div', { class: 'row' },
        el('span', { class: 'grow' }, 'Les notions, fiches et exercices viennent des arbres. Active-en un dans la bibliothèque — ou travaille sans, avec le mur, l\'éditeur et tes paquets de révision.'),
        el('button', { class: 'btn btn-primary', onClick: () => navigate('arbres') }, '❖ Bibliothèque'))));
  }

  // --- L'espace de travail : ce qu'on ouvre en arrivant.
  //
  // Des cartes qui répondent à « qu'est-ce que je fais maintenant ? » : réviser
  // ce qui est dû, reprendre une note, un document ou un rendu. Le reste — la
  // progression — vient après : c'est un tableau de bord, pas un sommaire.
  {
    const recents = (liste, n = 3) => [...(liste || [])].sort((a, b) => String(b.maj || '').localeCompare(String(a.maj || ''))).slice(0, n);
    const rendus = recents(S.data.brouillons);
    const documents = recents(S.data.documents);
    const onglets = recents(S.data.carnet?.onglets).filter((o) => String(o.texte || '').trim());
    const mur = S.data.mur || { elements: [], liens: [] };
    const paquets = S.data.paquets || [];
    const cartes = paquets.reduce((n, p) => n + p.cartes.length, 0);

    // Une carte de travail : un titre, un compteur, les derniers éléments (un
    // clic en ouvre un), et l'action principale.
    const carte = ({ icone: ic, titre, compteur, accent = false, lignes = [], vide, actions }) => el('div', { class: 'card travail' },
      el('div', { class: 'card-title' },
        el('h3', { class: 'travail-titre' }, icone(ic, 17), titre),
        el('span', { class: `tag ${accent ? 'accent' : ''}` }, compteur)),
      lignes.length
        ? el('div', { class: 'travail-lignes' }, lignes.map(([libelle, detail, ouvrir]) => el('div', { class: 'travail-ligne', onClick: ouvrir },
          el('span', { class: 'grow' }, libelle), detail ? el('span', { class: 'faint nowrap' }, detail) : null)))
        : el('div', { class: 'faint' }, vide),
      el('div', { class: 'row tight', style: { marginTop: '12px' } }, actions));
    const jour = (iso) => formatDate(iso, { withYear: false });
    const titreNote = (o) => (o.titre || String(o.texte).split('\n').find((l) => l.trim()) || 'Sans titre').trim().slice(0, 40);

    host.append(el('div', { class: 'grid grid-3', style: { marginBottom: '16px' } },
      carte({
        icone: 'listes', titre: 'Listes et révisions', accent: due.length > 0,
        compteur: due.length ? `${due.length} à revoir` : 'à jour',
        lignes: recents(paquets.map((p) => ({ ...p, maj: p.cree })), 3).map((p) => [p.nom, `${p.cartes.length} carte(s)`, () => navigate('listes', p.id)]),
        vide: 'Du vocabulaire, des formules, des dates : crée ta première liste.',
        actions: [
          due.length ? el('button', { class: 'btn btn-small btn-primary', onClick: () => navigate('revisions') }, 'Réviser') : null,
          el('button', { class: 'btn btn-small', onClick: () => navigate('listes') }, cartes ? 'Mes listes' : 'Créer une liste'),
        ],
      }),
      carte({
        icone: 'carnet', titre: 'Carnet', compteur: `${(S.data.carnet?.onglets || []).length} onglet(s)`,
        lignes: onglets.map((o) => [titreNote(o), jour(o.maj), () => { S.data.carnet.actif = o.id; navigate('carnet'); }]),
        vide: 'Un bloc-notes à onglets, pour noter sans rien ranger.',
        actions: [el('button', { class: 'btn btn-small', onClick: () => navigate('carnet') }, 'Ouvrir le carnet')],
      }),
      carte({
        icone: 'document', titre: 'Documents', compteur: `${(S.data.documents || []).length}`,
        lignes: documents.map((d) => [d.titre || 'Sans titre', jour(d.maj), () => navigate('documents', d.id)]),
        vide: 'Fiches de synthèse, comptes rendus : écris-les comme dans un traitement de texte.',
        actions: [el('button', { class: 'btn btn-small', onClick: () => navigate('documents') }, 'Ouvrir')],
      }),
      carte({
        icone: 'formule', titre: 'Rendus LaTeX', compteur: `${(S.data.brouillons || []).length} en cours`,
        lignes: rendus.map((b) => [b.titre || 'Sans titre', jour(b.maj), () => navigate('editeur', b.id)]),
        vide: 'Aucun rendu en préparation.',
        actions: [el('button', { class: 'btn btn-small', onClick: () => navigate('editeur') }, 'Éditeur')],
      }),
      carte({
        icone: 'mur', titre: 'Mur', compteur: `${(mur.elements || []).length} carte(s)`,
        vide: (mur.elements || []).length
          ? `${(mur.liens || []).length} lien(s) · ${(mur.elements || []).filter((e) => e.type === 'visualisation').length} visualisation(s)`
          : 'Pose un problème, une figure, une piste.',
        actions: [el('button', { class: 'btn btn-small', onClick: () => navigate('mur') }, 'Ouvrir le mur')],
      }),
      // La version web ne publie pas les sujets officiels : la sixième carte y
      // devient celle des exercices.
      window.polya?.plateforme === 'web'
        ? carte({
          icone: 'exercices', titre: 'Exercices',
          compteur: `${S.content.exercises.length}`,
          vide: 'Toute la banque, filtrable par matière, niveau et difficulté.',
          actions: [el('button', { class: 'btn btn-small', onClick: () => navigate('exercices') }, 'S\'entraîner'),
            el('button', { class: 'btn btn-small', onClick: () => navigate('tescia', 'rapide') }, 'Questions rapides')],
        })
        : carte({
          icone: 'chrono', titre: 'TeScIA',
          compteur: `${Object.values(S.data.tescia || {}).reduce((n, t) => n + (t.copies || []).length, 0)} copie(s)`,
          vide: 'Les sujets officiels du concours, en conditions réelles.',
          actions: [el('button', { class: 'btn btn-small', onClick: () => navigate('tescia') }, 'S\'entraîner'),
            el('button', { class: 'btn btn-small', onClick: () => navigate('tescia', 'rapide') }, 'Questions rapides')],
        })));
  }

  // --- Chiffres clés
  host.append(el('div', { class: 'grid grid-4' },
    el('div', { class: 'stat accent' },
      el('div', { class: 'label' }, 'Maîtrise moyenne'),
      el('div', { class: 'value' }, meanMastery === null ? '—' : `${meanMastery}%`),
      el('div', { class: 'sub' }, `${scored.length} / ${leaves.length} notions évaluées`)),
    el('div', { class: 'stat blue' },
      el('div', { class: 'label' }, 'Exercices résolus'),
      el('div', { class: 'value' }, String(solved)),
      el('div', { class: 'sub' }, `${S.content.exercises.length} disponibles`)),
    el('div', { class: 'stat violet' },
      el('div', { class: 'label' }, 'Points Mathraining'),
      el('div', { class: 'value' }, mr?.points != null ? String(mr.points) : '—'),
      el('div', { class: 'sub' }, mr?.rank ? `rang ${mr.rank}` : 'non synchronisé')),
    el('div', { class: 'stat amber' },
      el('div', { class: 'label' }, 'Série en cours'),
      el('div', { class: 'value' }, `${st.current} j`),
      el('div', { class: 'sub' }, `record : ${st.best} j`))));

  // --- Reprise du parcours
  //
  // C'est la raison d'être du parcours : le retrouver au lancement sans avoir à
  // se rappeler où l'on en était. La carte ne s'affiche que s'il en existe un
  // et qu'il reste des étapes.
  {
    const p = S.data.parcours;
    if (p?.etapes?.length) {
      const pos = positionDeReprise(p, S.data.mastery, p.options?.seuil ?? 70);
      const { total, pourcent } = avancement({ ...p, position: pos });
      const courant = pos < p.etapes.length ? node(p.etapes[pos]) : null;
      host.append(el('div', { class: 'card bureau-seul', style: { marginTop: '14px' } },
        el('div', { class: 'card-title' },
          el('h3', {}, 'Parcours d\'apprentissage'),
          el('span', { class: 'faint' }, `${Math.min(pos, total)} / ${total} — ${pourcent} %`)),
        progressBar(pourcent / 100),
        courant
          ? el('div', { class: 'row', style: { marginTop: '12px', gap: '10px' } },
            el('div', { class: 'grow' },
              el('div', { class: 'faint' }, `Étape ${pos + 1}`),
              el('div', { class: 'title' }, courant.title))
            , el('button', {
              class: 'btn btn-primary',
              onClick: () => navigate('parcours'),
            }, '➟ Reprendre'))
          : el('div', { class: 'row', style: { marginTop: '12px' } },
            el('span', { class: 'grow faint' }, 'Toutes les étapes sont franchies.'),
            el('button', { class: 'btn', onClick: () => navigate('parcours') }, 'Voir le parcours'))));
    }
  }

  // --- Objectif du jour
  const ratio = Math.min(1, todayMinutes / goal);
  host.append(el('div', { class: 'card', style: { marginTop: '14px' } },
    el('div', { class: 'card-title' },
      el('h3', {}, 'Objectif du jour'),
      el('span', { class: 'faint' }, `${formatDuration(todayMinutes)} / ${formatDuration(goal)}`)),
    progressBar(ratio),
    el('div', { class: 'row', style: { marginTop: '10px' } },
      el('span', { class: 'faint' }, `7 derniers jours : ${formatDuration(minutesSince(7))} · 30 jours : ${formatDuration(minutesSince(30))}`),
      el('span', { class: 'spacer' }),
      due.length
        ? el('button', { class: 'btn btn-small btn-primary', onClick: () => navigate('revisions') }, `${due.length} révision${due.length > 1 ? 's' : ''} à faire`)
        : el('span', { class: 'tag accent' }, 'Révisions à jour'))));

  // --- Calendrier d'activité
  const detail = el('div', { class: 'faint', style: { marginTop: '8px', minHeight: '1.2em' } });
  host.append(el('div', { class: 'card', style: { marginTop: '14px' } },
    el('div', { class: 'card-title' },
      el('h3', {}, 'Activité'),
      el('span', { class: 'faint' }, 'intensité pondérée : exercices, minutes travaillées, points Mathraining')),
    heatmap({ onSelect: (key, day) => { detail.textContent = `${formatDate(key)} — ${describeDay(day)}`; } }),
    detail));

  // --- Deux colonnes : suggestions + objectifs / activité récente
  const left = el('div', {});
  const right = el('div', {});
  host.append(el('div', { class: 'grid grid-2', style: { marginTop: '14px' } }, left, right));

  // Suggestions
  const sugg = suggestions();
  // Les suggestions renvoient aux notions de l'arbre : sans objet sur le web.
  const suggCard = el('div', { class: 'card bureau-seul' },
    el('div', { class: 'card-title' }, el('h3', {}, 'À travailler maintenant')));
  if (!sugg.length) {
    suggCard.append(el('div', { class: 'empty' }, 'Rien à signaler : lance le test de positionnement pour amorcer l\'arbre.'));
  } else {
    for (const s of sugg) {
      const parents = (s.node.path || []).slice(0, -1).map((p) => node(p)?.title).filter(Boolean);
      suggCard.append(el('div', { class: 'list-item', style: { cursor: 'pointer' }, onClick: () => navigate('arbre', s.node.id) },
        el('div', { class: 'grow' },
          el('div', { class: 'title' }, s.node.title),
          el('div', { class: 'faint' }, parents.slice(-2).join(' › '))),
        s.exercises ? el('span', { class: 'tag' }, `${s.done}/${s.exercises} ex.`) : null,
        el('span', { class: `tag ${s.score >= 60 ? 'accent' : s.score >= 35 ? 'amber' : 'rose'}` }, `${Math.round(s.score)}%`)));
    }
  }
  left.append(suggCard);

  // Objectifs actifs
  const goals = S.data.goals.filter((g) => !g.done).slice(0, 6);
  const goalCard = el('div', { class: 'card' },
    el('div', { class: 'card-title' },
      el('h3', {}, 'Objectifs'),
      el('button', { class: 'btn btn-small', onClick: () => navigate('objectifs') }, 'Gérer')));
  if (!goals.length) {
    goalCard.append(el('div', { class: 'empty' }, 'Aucun objectif en cours.'));
  } else {
    for (const g of goals) {
      const p = goalProgress(g);
      goalCard.append(el('div', { style: { marginBottom: '10px' } },
        el('div', { class: 'row tight' },
          el('span', {}, g.title),
          el('span', { class: 'spacer' }),
          el('span', { class: 'faint' }, `${Math.round(p.value)}/${p.target} ${g.unit || ''}`),
          g.due ? el('span', { class: `tag ${g.due < todayISO() ? 'rose' : ''}` }, relativeDays(g.due)) : null),
        progressBar(p.value / (p.target || 1))));
    }
  }
  left.append(goalCard);

  // Activité récente
  const recent = [...S.data.activity].reverse().slice(0, 12);
  const recentCard = el('div', { class: 'card' }, el('div', { class: 'card-title' }, el('h3', {}, 'Dernières activités')));
  if (!recent.length) {
    recentCard.append(el('div', { class: 'empty' }, el('div', { class: 'big' }, '◔'), el('div', {}, 'Rien pour l\'instant. Démarre une séance !')));
  } else {
    for (const a of recent) {
      recentCard.append(el('div', { class: 'row tight', style: { padding: '5px 0', borderBottom: '1px solid var(--border-soft)' } },
        el('span', { style: { width: '18px', color: 'var(--text-faint)' } }, TYPE_ICON[a.type] || '•'),
        el('span', { class: 'grow', style: { flex: '1', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } },
          a.label || a.type),
        a.minutes ? el('span', { class: 'tag' }, formatDuration(a.minutes)) : null,
        el('span', { class: 'faint nowrap' }, formatDate(a.date, { withYear: false }))));
    }
  }
  right.append(recentCard);

  // Répartition par matière
  const matieres = S.content.roots;
  if (matieres.length) {
    const card = el('div', { class: 'card' }, el('div', { class: 'card-title' }, el('h3', {}, 'Progression par matière')));
    const bars = el('div', { class: 'bars' });
    for (const m of matieres) {
      const score = masteryAggregate(m.id);
      bars.append(el('div', { class: 'bar-row' },
        el('span', { style: { cursor: 'pointer' }, onClick: () => navigate('arbre', m.id) }, m.title),
        el('div', { class: 'bar-track' }, el('div', { class: 'bar-fill', style: { width: `${score ?? 0}%`, background: m.color || 'var(--accent)' } })),
        el('span', { class: 'faint' }, score === null ? '—' : `${Math.round(score)}%`)));
    }
    card.append(bars);
    right.append(card);
  }
}
