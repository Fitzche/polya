// TeScIA — exercices d'entraînement.
//
// Des exercices longs écrits pour Polya (content/tescia-entrainement/), au
// format de l'épreuve : un énoncé, puis une quinzaine de questions M, L et R qui
// s'enchaînent. Chacun se compose comme un petit sujet, puis se corrige avec un
// corrigé détaillé par question — replié, pour qu'on puisse chercher encore
// avant de le lire. La composition et la correction sont celles des sujets
// (`views/tescia.js`) ; cette carte, posée en tête de l'écran TeScIA, les liste.

import { el, clear } from '../ui.js';
import { S, save, lesEntrainements } from '../state.js';
import { progression, questionsDe } from '../components/tescia.js';

export const EPREUVES_ENT = {
  MG: { court: 'Épreuve 1', long: 'Épreuve 1 — programme commun' },
  MGA: { court: 'Option B', long: 'Épreuve 2, option B — mathématiques générales avancées' },
  AB: { court: 'Options A et B', long: 'Épreuve 2 — exercices communs aux options A et B' },
  ME: { court: 'Option A', long: 'Épreuve 2, option A — mathématiques expertes' },
};
const ORDRE = ['MG', 'MGA', 'AB', 'ME'];
export const NIVEAUX = { 1: 'standard', 2: 'soutenu', 3: 'difficile' };
export const pastilles = (n) => `${'●'.repeat(n)}${'○'.repeat(Math.max(0, 3 - n))}`;

// L'épreuve 1 est commune à tous : chaque filtre la garde.
export const FILTRES = {
  tout: { libelle: 'Tous', epreuves: ORDRE },
  B: { libelle: 'Épreuve 1 + option B', epreuves: ['MG', 'MGA', 'AB'] },
  A: { libelle: 'Épreuve 1 + option A', epreuves: ['MG', 'AB', 'ME'] },
  MG: { libelle: 'Épreuve 1 seule', epreuves: ['MG'] },
};

/** La clé d'un exercice dans les copies (`S.data.tescia`) et son nom dans les routes. */
export const nomExercice = (s) => String(s.id).replace(/^ex\./, '');
export const lesExercices = () => lesEntrainements().filter((s) => String(s.id).startsWith('ex.'))
  .sort((a, b) => ORDRE.indexOf(a.epreuve) - ORDRE.indexOf(b.epreuve) || a.niveau - b.niveau
    || String(a.titre).localeCompare(String(b.titre)));

// Lecture seule : regarder la liste ne crée aucune entrée dans les données.
const copiesDe = (s) => S.data.tescia?.[s.id]?.copies || [];
const enCours = (s) => {
  const e = S.data.tescia?.[s.id]?.encours;
  return e && Object.keys(e.reponses || {}).length ? e : null;
};
const meilleure = (s) => progression(copiesDe(s)).meilleure ?? -1;

function reglages() {
  if (!S.data.tesciaSerie || typeof S.data.tesciaSerie !== 'object') S.data.tesciaSerie = {};
  const t = S.data.tesciaSerie;
  if (!FILTRES[t.filtreExercices]) t.filtreExercices = 'tout';
  return t;
}

/**
 * L'exercice à faire ensuite : celui qu'on a commencé, sinon le premier jamais
 * fait (dans l'ordre de la liste : épreuve, puis niveau croissant), sinon celui
 * dont la meilleure note est la plus basse.
 */
export function exerciceConseille(liste) {
  return liste.find(enCours)
    || liste.find((s) => !copiesDe(s).length)
    || [...liste].sort((a, b) => meilleure(a) - meilleure(b))[0]
    || null;
}

export function carteEntrainement({ navigate }) {
  const carte = el('div', { class: 'card serie-depart exos-entrainement' });

  const peindre = () => {
    clear(carte);
    const t = reglages();
    const tous = lesExercices();
    const filtre = FILTRES[t.filtreExercices];
    const liste = tous.filter((s) => filtre.epreuves.includes(s.epreuve));
    const faits = liste.filter((s) => copiesDe(s).length);
    const notes = progression(faits.map((s) => copiesDe(s)[copiesDe(s).length - 1]));
    const conseil = exerciceConseille(liste);

    const select = el('select', {}, Object.entries(FILTRES).map(([v, f]) => el('option', {
      value: v, selected: t.filtreExercices === v || null,
    }, `${f.libelle} (${tous.filter((s) => f.epreuves.includes(s.epreuve)).length})`)));
    select.addEventListener('change', () => { t.filtreExercices = select.value; save('tesciaSerie'); peindre(); });

    carte.append(...[
      el('div', { class: 'card-title' },
        el('h3', {}, 'Exercices d\'entraînement'),
        el('span', { class: 'faint' }, `${faits.length} / ${liste.length} faits${notes.nombre ? ` · moyenne ${notes.moyenne}/20` : ''}`)),
      el('p', { class: 'muted', style: { marginTop: 0 } },
        'Des exercices longs, au format et au niveau de l\'épreuve, écrits pour Polya : un énoncé, puis des questions qui s\'enchaînent. '
        + 'Compose-les d\'une traite dans le temps indiqué ; la correction donne, question par question, un corrigé détaillé — replié, '
        + 'pour que tu puisses chercher encore avant de le lire. Chaque réponse attendue a été recalculée par un programme indépendant.'),
      el('div', { class: 'row', style: { marginBottom: '10px', gap: '10px', flexWrap: 'wrap' } },
        el('label', { class: 'field', style: { margin: 0 } }, el('span', {}, 'Afficher'), select),
        el('span', { class: 'spacer' }),
        conseil ? el('button', {
          class: 'btn btn-primary',
          onClick: () => navigate('tescia', `exo/${nomExercice(conseil)}`),
        }, `${enCours(conseil) ? '➟ Reprendre' : '▸ Conseillé'} : ${conseil.titre}`) : null),
    ].filter(Boolean));

    if (!liste.length) {
      carte.append(el('p', { class: 'faint' }, 'Aucun exercice pour cette épreuve pour l\'instant.'));
      return;
    }
    for (const ep of ORDRE) {
      const groupe = liste.filter((s) => s.epreuve === ep);
      if (!groupe.length) continue;
      carte.append(el('div', { class: 'exos-groupe faint' }, EPREUVES_ENT[ep].long));
      for (const s of groupe) carte.append(ligne(s));
    }
  };

  function ligne(s) {
    const copies = copiesDe(s);
    const pr = progression(copies);
    const encours = enCours(s);
    const nom = nomExercice(s);
    return el('div', { class: 'exo-ligne' },
      el('div', { class: 'grow exo-titre' },
        el('strong', {}, s.titre),
        el('div', { class: 'faint' }, `${s.theme} · ${s.duree} min · ${questionsDe(s).length} questions`)),
      el('span', { class: 'exo-niveau', title: `niveau ${NIVEAUX[s.niveau]}` }, pastilles(s.niveau)),
      encours ? el('span', { class: 'tag' }, 'en cours')
        : pr.derniere !== null
          ? el('span', { class: `tag ${pr.meilleure >= 14 ? 'accent' : ''}`, title: pr.nombre > 1 ? `${pr.nombre} copies · meilleure ${pr.meilleure}/20` : '' }, `${pr.derniere}/20`)
          : el('span', { class: 'tag' }, 'jamais fait'),
      el('div', { class: 'row tight' },
        copies.length ? el('button', { class: 'btn btn-small', onClick: () => navigate('tescia', `exo-copie/${nom}`) }, 'Correction') : null,
        el('button', { class: 'btn btn-small btn-primary', onClick: () => navigate('tescia', `exo/${nom}`) },
          encours ? '➟ Reprendre' : (copies.length ? '↻ Refaire' : '▸ Commencer'))));
  }

  peindre();
  return carte;
}
