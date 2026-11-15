// Parcours d'apprentissage : un ordre pour ce qui reste à travailler.
//
// L'arbre dit *ce* qu'il reste à faire, jamais *par où* commencer — et devant
// 371 notions non acquises, c'est la seule question qui compte. Cette vue
// propose un ordre (prérequis, puis niveau, puis progression du chapitre), le
// garde en mémoire, et permet de le reprendre là où on l'avait laissé.
//
// Le calcul lui-même est dans `parcours.js`, sans DOM, pour être testable.

import { el, clear, prose, toast, modal, confirmDialog, progressBar } from '../ui.js';
import {
  S, save, node, ficheDe, exercisesOf, allNodes, masteryOf, setMastery,
} from '../state.js';
import {
  construireParcours, positionDeReprise, avancement, aTravailler,
} from '../parcours.js';

const NIVEAUX = [
  ['', 'Tout l\'arbre'],
  [4.0, 'Jusqu\'à la terminale spécialité'],
  [4.5, 'Jusqu\'aux maths expertes'],
  [5.2, 'Jusqu\'à la prépa 1re année'],
  [6.0, 'Jusqu\'à la prépa 2e année'],
];

const etat = () => S.data.parcours || { etapes: [], position: 0 };

const ecrire = (patch) => {
  S.data.parcours = { ...etat(), ...patch };
  save('parcours');
};

// Les nœuds tels que le moteur les attend : il lui faut savoir qui est une
// feuille, information que porte l'arbre indexé et non le JSON brut.
function noeudsPourMoteur() {
  return allNodes().map((n) => ({
    id: n.id,
    parent: n.parent,
    title: n.title,
    levels: n.levels,
    prereqs: n.prereqs,
    feuille: !n.children || !n.children.length,
  }));
}

export default function parcours({ host, navigate, setCrumbs }) {
  setCrumbs([{ label: 'Parcours d\'apprentissage' }]);

  const zone = el('div');
  host.append(zone);

  // --- Construction ----------------------------------------------------------
  function creer({ plafond, racine, limite }) {
    const r = construireParcours(noeudsPourMoteur(), {
      mastery: S.data.mastery, seuil: 70, plafond, racine, limite,
    });
    if (!r.etapes.length) {
      toast('Rien à proposer : tout est acquis dans cette portée.');
      return;
    }
    ecrire({
      cree: new Date().toISOString(),
      etapes: r.etapes,
      position: 0,
      options: { seuil: 70, plafond: plafond ?? null, racine: racine ?? null, limite },
      historique: [],
    });
    toast(`Parcours créé — ${r.etapes.length} étape(s)${r.ignores ? `, ${r.ignores} au-delà de la limite` : ''}.`);
    peindre();
  }

  function avancer(marquerAcquise) {
    const p = etat();
    const id = p.etapes[p.position];
    if (!id) return;
    if (marquerAcquise) {
      // On ne fabrique pas une maîtrise : on la porte au seuil, en la marquant
      // « parcours » pour que la source reste lisible dans les statistiques.
      const actuel = masteryOf(id) ?? 0;
      setMastery(id, Math.max(actuel, 70), { source: 'parcours', confidence: 0.5 });
    }
    const entree = { id, le: new Date().toISOString(), acquise: !!marquerAcquise };
    ecrire({
      position: p.position + 1,
      historique: [...(p.historique || []), entree],
    });
    const suite = node(p.etapes[p.position + 1]);
    if (suite) toast(`Étape suivante : ${suite.title}`);
    peindre();
  }

  // --- Écran de création -----------------------------------------------------
  function ecranCreation() {
    const plafond = el('select', {},
      NIVEAUX.map(([v, t]) => el('option', { value: String(v) }, t)));
    // On propose par défaut le niveau déclaré dans le profil : inutile de
    // suggérer de la prépa 2 à quelqu'un qui prépare le bac.
    const parNiveau = { '2nde': '4', '1ere': '4', 'tle-spe': '4.5', 'tle-expertes': '5.2' };
    plafond.value = parNiveau[S.data.profile?.level] || '';

    const branches = allNodes().filter((n) => !n.parent);
    const racine = el('select', {},
      el('option', { value: '' }, 'Toutes les matières'),
      branches.map((b) => el('option', { value: b.id }, b.title)));

    const limite = el('input', { type: 'number', min: '5', max: '300', value: '40' });

    const apercu = el('div', { class: 'faint', style: { marginTop: '10px' } });
    const rafraichir = () => {
      const r = construireParcours(noeudsPourMoteur(), {
        mastery: S.data.mastery,
        seuil: 70,
        plafond: plafond.value ? Number(plafond.value) : null,
        racine: racine.value || null,
        limite: 1000,
      });
      apercu.textContent = `${r.total} notion(s) non acquise(s) dans cette portée`
        + ` — le parcours en retiendra ${Math.min(r.total, Number(limite.value) || 40)}.`;
    };
    plafond.addEventListener('change', rafraichir);
    racine.addEventListener('change', rafraichir);
    limite.addEventListener('input', rafraichir);
    rafraichir();

    return el('div', { class: 'card' },
      el('div', { class: 'card-title' }, el('h2', {}, 'Créer un parcours')),
      el('p', { class: 'muted' },
        'Polya classe les notions que tu n\'as pas encore acquises dans un ordre où '
        + 'chaque étape est abordable : les prérequis d\'abord, puis le niveau, puis '
        + 'la progression interne de chaque chapitre. Le parcours est ensuite conservé — '
        + 'tu le reprends où tu l\'avais laissé à chaque lancement.'),
      el('div', { class: 'parcours-options' },
        el('label', { class: 'faint' }, 'Niveau maximal'), plafond,
        el('label', { class: 'faint' }, 'Portée'), racine,
        el('label', { class: 'faint' }, 'Nombre d\'étapes'), limite),
      apercu,
      el('div', { class: 'row', style: { marginTop: '14px' } },
        el('button', {
          class: 'btn btn-primary',
          onClick: () => creer({
            plafond: plafond.value ? Number(plafond.value) : null,
            racine: racine.value || null,
            limite: Math.max(5, Math.min(300, Number(limite.value) || 40)),
          }),
        }, '✦ Construire le parcours')));
  }

  // --- Écran de suivi --------------------------------------------------------
  function ecranSuivi() {
    const p = etat();
    // Une notion travaillée ailleurs depuis la création ne doit pas être
    // redemandée : on avance sur les étapes devenues acquises.
    const pos = positionDeReprise(p, S.data.mastery, p.options?.seuil ?? 70);
    if (pos !== p.position) ecrire({ position: pos });

    const { faites, total, pourcent } = avancement(etat());
    const termine = pos >= p.etapes.length;
    const courant = termine ? null : node(p.etapes[pos]);

    const entete = el('div', { class: 'card' },
      el('div', { class: 'card-title' },
        el('h2', {}, 'Ton parcours'),
        el('div', { class: 'row' },
          el('button', {
            class: 'btn btn-small',
            onClick: () => modal('Toutes les étapes', listeEtapes(), { actions: [{ label: 'Fermer' }], width: '640px' }),
          }, '☰ Voir les étapes'),
          el('button', {
            class: 'btn btn-small',
            onClick: async () => {
              if (!await confirmDialog('Recalculer le parcours ?',
                'Les notions acquises depuis la création en sortiront, les autres seront réordonnées. '
                + 'L\'avancement repart de la première étape restante.')) return;
              creer({
                plafond: p.options?.plafond ?? null,
                racine: p.options?.racine ?? null,
                limite: p.options?.limite ?? 40,
              });
            },
          }, '↻ Recalculer'),
          el('button', {
            class: 'btn btn-small btn-danger',
            onClick: async () => {
              if (!await confirmDialog('Abandonner ce parcours ?', 'Ta progression de maîtrise n\'est pas touchée.', { danger: true })) return;
              ecrire({ cree: null, etapes: [], position: 0, historique: [] });
              peindre();
            },
          }, 'Abandonner'))),
      el('div', { class: 'parcours-avancement' },
        progressBar(pourcent / 100),
        el('span', { class: 'faint' }, `${faites} / ${total} étape(s) — ${pourcent} %`)));

    if (termine) {
      return [entete, el('div', { class: 'card' },
        el('div', { class: 'empty' },
          el('div', { class: 'big' }, '✓'),
          el('h2', {}, 'Parcours terminé'),
          el('p', {}, `Les ${total} étapes sont franchies. Tu peux en construire un nouveau : `
            + 'il repartira de ce qui n\'est toujours pas acquis.'),
          el('button', {
            class: 'btn btn-primary',
            onClick: () => { ecrire({ cree: null, etapes: [], position: 0, historique: [] }); peindre(); },
          }, '✦ Construire un nouveau parcours')))];
    }

    // --- L'étape en cours
    // Le cours d'une feuille est porté par son chapitre : `sheet(courant.id)`
    // répondrait « pas de fiche » sur presque toutes les étapes.
    const fiche = ficheDe(courant.id);
    const exos = exercisesOf(courant.id);
    const score = masteryOf(courant.id);

    const carte = el('div', { class: 'card parcours-etape' },
      el('div', { class: 'faint' }, `Étape ${pos + 1} sur ${total}`),
      el('h2', { style: { margin: '6px 0 4px' } }, courant.title),
      el('div', { class: 'faint' },
        (courant.path || []).slice(0, -1).map((id) => node(id)?.title).filter(Boolean).join(' › ')),
      courant.summary ? prose(courant.summary) : null,
      el('div', { class: 'row', style: { marginTop: '10px', gap: '8px', flexWrap: 'wrap' } },
        el('span', { class: 'pill' }, `maîtrise ${score === null ? 'non évaluée' : `${score} / 100`}`),
        el('span', { class: 'pill' }, fiche ? 'fiche disponible' : 'pas de fiche'),
        el('span', { class: 'pill' }, `${exos.length} exercice(s)`)),
      el('div', { class: 'row', style: { marginTop: '14px', gap: '8px', flexWrap: 'wrap' } },
        el('button', {
          class: 'btn btn-primary',
          onClick: () => navigate('arbre', courant.id),
        }, '→ Ouvrir la notion'),
        exos.length ? el('button', {
          class: 'btn',
          onClick: () => navigate('exercices', courant.id),
        }, '∫ Ses exercices') : null,
        el('span', { class: 'spacer' }),
        el('button', {
          class: 'btn',
          onClick: () => avancer(false),
        }, 'Passer'),
        el('button', {
          class: 'btn btn-primary',
          onClick: () => avancer(true),
        }, '✓ Acquise, étape suivante')));

    // --- Les suivantes, pour voir venir
    const suite = p.etapes.slice(pos + 1, pos + 6).map((id) => node(id)).filter(Boolean);
    const apres = suite.length ? el('div', { class: 'card' },
      el('div', { class: 'card-title' }, el('h3', {}, 'Ensuite')),
      el('div', { class: 'liste-etapes' }, suite.map((n, i) => el('div', { class: 'list-item' },
        el('span', { class: 'faint mono' }, String(pos + i + 2).padStart(3)),
        el('div', { class: 'grow' },
          el('div', { class: 'title' }, n.title),
          el('div', { class: 'faint' },
            (n.path || []).slice(0, -1).map((id) => node(id)?.title).filter(Boolean).join(' › '))))))) : null;

    return [entete, carte, apres];
  }

  function listeEtapes() {
    const p = etat();
    const corps = el('div', { class: 'liste-etapes' });
    p.etapes.forEach((id, i) => {
      const n = node(id);
      if (!n) return;
      const fait = i < p.position;
      const acquise = !aTravailler(id, S.data.mastery, p.options?.seuil ?? 70);
      corps.append(el('div', { class: `list-item${i === p.position ? ' actif' : ''}` },
        el('span', { class: 'faint mono' }, String(i + 1).padStart(3)),
        el('div', { class: 'grow' },
          el('div', { class: 'title' }, n.title),
          el('div', { class: 'faint' }, (n.path || []).slice(0, -1).map((x) => node(x)?.title).filter(Boolean).join(' › '))),
        el('span', { class: 'faint' }, acquise ? '✓ acquise' : (fait ? 'passée' : ''))));
    });
    return corps;
  }

  function peindre() {
    clear(zone);
    const p = etat();
    if (!p.etapes || !p.etapes.length) zone.append(ecranCreation());
    else for (const bloc of ecranSuivi()) if (bloc) zone.append(bloc);
  }

  peindre();
}
