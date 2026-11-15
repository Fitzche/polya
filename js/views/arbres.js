// Arbres de savoir : les créer, les remplir, les partager, les recevoir.
//
// Un arbre est un fichier JSON autonome. Le créer ici plutôt que dans un éditeur
// de texte évite d'avoir à connaître le format ; le fichier produit reste
// néanmoins lisible et corrigeable à la main, ce qui compte pour un contenu
// qu'on veut garder des années.

import { el, clear, toast, formatDate, modal, confirmDialog, prose } from '../ui.js';
import {
  S, api, reloadContent, node, masteryAggregate,
  arbreDe, lesArbres, exerciseState, arbresActifs, activerArbre,
} from '../state.js';
import { autocompletionLatex, enveloppesLatex } from '../components/latex.js';

const TYPES_BLOC = ['definition', 'theoreme', 'propriete', 'methode', 'piege', 'exemple', 'demonstration', 'remarque'];
const NATURES = [
  ['matiere', 'Matière'], ['domaine', 'Domaine'], ['chapitre', 'Chapitre'], ['notion', 'Notion'],
];

const poids = (o) => (o > 1024 * 1024
  ? `${(o / 1024 / 1024).toFixed(1).replace('.', ',')} Mo`
  : `${Math.max(1, Math.round(o / 1024))} Ko`);

/** Ce que l'utilisateur a fait sur un arbre donné : c'est le sens de « ses stats ». */
function progressionDe(arbreId) {
  // Sur l'index complet, pas sur les arbres visibles : un arbre mis de côté
  // garde ses chiffres, c'est même ce qui aide à décider de le réactiver.
  const tous = [...S.content.index.values()];
  const feuilles = tous.filter((n) => !n.children?.length && arbreDe(n.id) === arbreId);
  let evaluees = 0;
  let maitrisees = 0;
  let somme = 0;
  for (const feuille of feuilles) {
    const score = masteryAggregate(feuille.id);
    if (score === null) continue;
    evaluees += 1;
    somme += score;
    if (score >= 0.75) maitrisees += 1;
  }
  let exercices = 0;
  let reussis = 0;
  for (const ex of S.brut?.exercises || []) {
    if (arbreDe(ex.node) !== arbreId) continue;
    exercices += 1;
    if (['resolu', 'aide'].includes(exerciseState(ex.id).status)) reussis += 1;
  }
  return {
    feuilles: feuilles.length,
    evaluees,
    maitrisees,
    moyenne: evaluees ? Math.round((somme / evaluees) * 100) : null,
    exercices,
    reussis,
  };
}

export default function arbres({ host, navigate, setCrumbs }) {
  setCrumbs([{ label: 'Bibliothèque' }]);
  const zone = el('div');
  host.append(zone);

  const rafraichir = async () => { await reloadContent(); peindre(); };

  function peindre() {
    clear(zone);
    const catalogue = lesArbres();

    zone.append(el('div', { class: 'row', style: { marginBottom: '6px' } },
      el('h1', { style: { margin: 0 } }, 'Bibliothèque d\'arbres'),
      el('span', { class: 'spacer' }),
      el('button', {
        class: 'btn btn-primary',
        onClick: async () => {
          const r = await api.arbres.importer();
          if (r.erreur) return toast(`Import refusé : ${r.erreur}`);
          if (!r.ok) return;
          await rafraichir();
          // Un arbre qu'on vient d'importer, on veut le voir : il est activé d'office.
          const importe = lesArbres().find((a) => a.nom === r.nom && !a.integre);
          if (importe && !arbresActifs().includes(importe.id)) { activerArbre(importe.id, true); peindre(); }
          toast(r.remplace
            ? `« ${r.nom} » remplacé — ${r.noeuds} notion(s).`
            : `« ${r.nom} » importé — ${r.noeuds} notion(s), ${r.exercices} exercice(s).`);
        },
      }, '⭱ Importer un arbre'),
      el('button', { class: 'btn', onClick: () => formulaireCreation(rafraichir) }, '+ Créer un arbre')));

    zone.append(el('p', { class: 'muted' },
      'Un arbre de savoir rassemble des notions, des fiches de cours et des exercices dans un '
      + 'seul fichier. Tu peux créer le tien, l\'envoyer à quelqu\'un, ou importer celui d\'un autre : '
      + 'son contenu vient alors s\'ajouter au tien, et ta progression y est suivie séparément.'));

    for (const arbre of catalogue) zone.append(carte(arbre, rafraichir));

    const erreurs = (S.content.errors || []).filter((e) => /arbres[\\/]/.test(e.file || ''));
    if (erreurs.length) {
      zone.append(el('div', { class: 'callout piege' },
        el('div', { class: 'callout-head' }, 'Arbres illisibles'),
        el('ul', {}, erreurs.map((e) => el('li', {}, `${e.file} — ${e.message}`)))));
    }
  }

  function carte(arbre, apres) {
    const p = progressionDe(arbre.id);
    const actif = arbresActifs().includes(arbre.id);
    const entete = el('div', { class: 'row' },
      el('div', { class: 'grow' },
        el('h3', { style: { margin: 0 } }, arbre.nom,
          arbre.integre ? el('span', { class: 'tag', style: { marginLeft: '8px' } }, 'livré') : null,
          el('span', { class: `tag ${actif ? 'accent' : ''}`, style: { marginLeft: '6px' } }, actif ? 'actif' : 'mis de côté')),
        el('div', { class: 'faint' },
          [arbre.auteur ? `par ${arbre.auteur}` : null,
            arbre.versionContenu ? `v${arbre.versionContenu}` : null,
            arbre.importeLe ? `importé le ${formatDate(arbre.importeLe)}` : null,
            arbre.maj && !arbre.integre ? `modifié le ${formatDate(arbre.maj)}` : null,
          ].filter(Boolean).join(' · '))),
      el('span', { class: 'spacer' }));

    const chiffres = el('div', { class: 'arbre-chiffres' },
      mesure(arbre.noeuds, 'notions'),
      mesure(arbre.fiches, 'fiches'),
      mesure(arbre.exercices, 'exercices'),
      mesure(p.reussis, 'exercices réussis', p.exercices ? `sur ${p.exercices}` : null),
      mesure(p.maitrisees, 'notions maîtrisées', p.evaluees ? `sur ${p.evaluees} évaluée(s)` : 'rien d\'évalué'),
      mesure(p.moyenne === null ? '–' : `${p.moyenne} %`, 'maîtrise moyenne'));

    const actions = el('div', { class: 'row', style: { marginTop: '12px' } },
      el('button', {
        class: `btn btn-small ${actif ? '' : 'btn-primary'} bouton-activer`,
        title: actif ? 'Retirer cet arbre de l\'application sans rien perdre' : 'Faire apparaître cet arbre dans l\'application',
        onClick: () => { activerArbre(arbre.id, !actif); peindre(); toast(actif ? `« ${arbre.nom} » mis de côté.` : `« ${arbre.nom} » activé.`); },
      }, actif ? '◌ Mettre de côté' : '● Activer'),
      el('button', {
        class: 'btn btn-small',
        onClick: async () => {
          const r = await api.arbres.exporter(arbre.id);
          if (r.erreur) return toast(`Export impossible : ${r.erreur}`);
          if (!r.ok) return;
          toast(`Exporté (${poids(r.octets)}) — ${r.noeuds} notion(s), ${r.fiches} fiche(s), ${r.exercices} exercice(s).`);
        },
      }, '⭳ Exporter pour partager'),
      arbre.modifiable ? el('button', {
        class: 'btn btn-small btn-primary',
        onClick: () => editeurArbre(arbre, apres),
      }, '✎ Ajouter du contenu') : null,
      el('button', {
        class: 'btn btn-small',
        onClick: () => {
          const racine = arbre.racine || arbre.id;
          if (node(racine)) navigate('arbre', racine);
          else toast('Cet arbre n\'a pas de racine visible.');
        },
      }, '↗ Ouvrir dans l\'arbre'),
      el('span', { class: 'spacer' }),
      arbre.modifiable ? el('button', {
        class: 'btn btn-small btn-danger',
        onClick: async () => {
          if (!await confirmDialog('Retirer cet arbre',
            `« ${arbre.nom} » et son contenu disparaîtront de l'application. Ta progression sur `
            + 'ses notions est conservée et reviendra si tu le réimportes. Le fichier que tu as '
            + 'exporté, lui, n\'est pas touché.', { danger: true })) return;
          const r = await api.arbres.supprimer(arbre.id);
          if (r.erreur) return toast(`Échec : ${r.erreur}`);
          await apres();
          toast(`« ${arbre.nom} » retiré.`);
        },
      }, 'Retirer') : null);

    return el('div', { class: 'card' },
      entete,
      arbre.description ? el('p', { class: 'muted', style: { marginTop: '8px' } }, arbre.description) : null,
      chiffres,
      actions);
  }

  const mesure = (valeur, libelle, sous = null) => el('div', { class: 'arbre-mesure' },
    el('span', { class: 'valeur' }, String(valeur)),
    el('span', { class: 'libelle' }, libelle),
    sous ? el('span', { class: 'faint' }, sous) : null);

  peindre();
}

// --- Création ----------------------------------------------------------------

function formulaireCreation(apres) {
  const nom = el('input', { type: 'text', placeholder: 'Mes maths de spé' });
  const auteur = el('input', { type: 'text', placeholder: 'ton nom ou ton pseudo' });
  const description = el('textarea', { rows: '3', placeholder: 'Ce que couvre cet arbre.' });

  modal('Créer un arbre de savoir', el('div', {},
    el('p', { class: 'muted' },
      'L\'arbre sera créé avec une notion racine portant son nom. Tu pourras ensuite y '
      + 'ajouter des notions, des fiches de cours et des exercices, puis l\'exporter pour le partager.'),
    el('label', { class: 'field' }, el('span', {}, 'Nom'), nom),
    el('label', { class: 'field' }, el('span', {}, 'Auteur'), auteur),
    el('label', { class: 'field' }, el('span', {}, 'Description'), description)),
  {
    width: '560px',
    actions: [
      { label: 'Annuler' },
      {
        label: 'Créer',
        class: 'btn-primary',
        onClick: async () => {
          if (!nom.value.trim()) { toast('Il faut un nom.'); return true; }
          const r = await api.arbres.creer({
            nom: nom.value, auteur: auteur.value, description: description.value,
          });
          if (r.erreur) { toast(`Échec : ${r.erreur}`); return true; }
          await apres();
          toast(`« ${r.nom} » créé.`);
          return false;
        },
      },
    ],
  });
}

// --- Édition d'un arbre que l'on possède -------------------------------------

function editeurArbre(arbre, apres) {
  const corps = el('div');
  const boite = modal(`Contenu de « ${arbre.nom} »`, corps,
    { width: '780px', actions: [{ label: 'Terminer' }] });

  let onglet = 'notion';
  const peindre = () => {
    clear(corps);
    // Les notions de cet arbre, relues à chaque peinture : ajouter une notion
    // doit la rendre immédiatement disponible comme parent de la suivante.
    const siennes = allNodes().filter((n) => arbreDe(n.id) === arbre.id);

    corps.append(el('div', { class: 'pill-row', style: { marginBottom: '14px' } },
      [['notion', 'Notion'], ['fiche', 'Fiche de cours'], ['exercice', 'Exercice']]
        .map(([id, label]) => el('button', {
          class: `pill${onglet === id ? ' on' : ''}`,
          onClick: () => { onglet = id; peindre(); },
        }, label))));

    if (onglet === 'notion') corps.append(formulaireNotion(arbre, siennes, recharger));
    if (onglet === 'fiche') corps.append(formulaireFiche(arbre, siennes, recharger));
    if (onglet === 'exercice') corps.append(formulaireExercice(arbre, siennes, recharger));

    corps.append(el('div', { class: 'arbre-inventaire' },
      el('div', { class: 'faint' }, `${siennes.length} notion(s) dans cet arbre`),
      el('div', { class: 'arbre-liste' }, siennes.map((n) => el('div', { class: 'arbre-ligne' },
        el('span', { class: 'grow' }, `${'· '.repeat(Math.max(0, n.depth || 0))}${n.title}`),
        sheet(n.id) ? el('span', { class: 'tag' }, 'fiche') : null,
        exercisesOf(n.id).length ? el('span', { class: 'tag' }, `${exercisesOf(n.id).length} ex.`) : null,
        el('button', {
          class: 'btn btn-small', title: 'Retirer cette notion et tout ce qu\'elle contient',
          onClick: async () => {
            if (!await confirmDialog('Retirer la notion',
              `« ${n.title} », ses sous-notions, sa fiche et ses exercices seront retirés de l'arbre.`,
              { danger: true })) return;
            const r = await api.arbres.retirer(arbre.id, 'notion', n.id);
            if (r.erreur) return toast(`Échec : ${r.erreur}`);
            await recharger();
          },
        }, '×'))))));
  };

  const recharger = async () => { await reloadContent(); await apres(); peindre(); };
  peindre();
  return boite;
}

function selecteurNotion(notions, { label = 'Rattacher à', vide = null } = {}) {
  const select = el('select', {}, [
    vide ? el('option', { value: '' }, vide) : null,
    ...notions.map((n) => el('option', { value: n.id }, `${'— '.repeat(Math.max(0, n.depth || 0))}${n.title}`)),
  ].filter(Boolean));
  return { select, champ: el('label', { class: 'field' }, el('span', {}, label), select) };
}

function champLatex(placeholder, { lignes = 0 } = {}) {
  const champ = lignes
    ? el('textarea', { rows: String(lignes), placeholder, spellcheck: 'false' })
    : el('input', { type: 'text', placeholder });
  autocompletionLatex(champ);
  enveloppesLatex(champ);
  return champ;
}

function formulaireNotion(arbre, notions, apres) {
  const titre = el('input', { type: 'text', placeholder: 'Suites arithmétiques' });
  const nature = el('select', {}, NATURES.map(([v, t]) => el('option', { value: v }, t)));
  nature.value = 'notion';
  const resume = champLatex('Une phrase sur ce que couvre cette notion.', { lignes: 2 });
  const { select: parent, champ: champParent } = selecteurNotion(notions);

  return el('div', {},
    el('div', { class: 'grid grid-2' },
      el('label', { class: 'field' }, el('span', {}, 'Titre'), titre),
      champParent,
      el('label', { class: 'field' }, el('span', {}, 'Nature'), nature)),
    el('label', { class: 'field' }, el('span', {}, 'Résumé'), resume),
    el('div', { class: 'row' }, el('button', {
      class: 'btn btn-primary',
      onClick: async () => {
        if (!titre.value.trim()) return toast('Il faut un titre.');
        const base = `${arbre.id}.${titre.value.trim().toLowerCase()
          .normalize('NFD').replace(/[̀-ͯ]/g, '')
          .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')}`.slice(0, 80);
        const r = await api.arbres.ajouter(arbre.id, 'notion', {
          id: base || `${arbre.id}.n${Date.now().toString(36)}`,
          parent: parent.value || arbre.id,
          title: titre.value.trim(),
          kind: nature.value,
          summary: resume.value.trim(),
        });
        if (r.erreur) return toast(`Échec : ${r.erreur}`);
        titre.value = ''; resume.value = '';
        await apres();
        toast('Notion ajoutée.');
        return undefined;
      },
    }, '+ Ajouter la notion')));
}

function formulaireFiche(arbre, notions, apres) {
  const { select: cible, champ: champCible } = selecteurNotion(notions, { label: 'Notion' });
  const resume = champLatex('Ce que la fiche couvre, en une phrase.', { lignes: 2 });
  const blocs = [];
  const liste = el('div', { class: 'arbre-blocs' });

  const ajouterBloc = () => {
    const type = el('select', {}, TYPES_BLOC.map((t) => el('option', { value: t }, t)));
    const titreBloc = el('input', { type: 'text', placeholder: 'Titre du bloc' });
    const contenu = champLatex('Le contenu. LaTeX accepté : $x^2$, $$\\sum_{k=1}^n k$$', { lignes: 4 });
    const bloc = { type, titreBloc, contenu };
    blocs.push(bloc);
    liste.append(el('div', { class: 'arbre-bloc' },
      el('div', { class: 'row' }, type, titreBloc,
        el('button', {
          class: 'btn btn-small',
          onClick: (e) => {
            const index = blocs.indexOf(bloc);
            if (index >= 0) blocs.splice(index, 1);
            e.currentTarget.closest('.arbre-bloc').remove();
          },
        }, '×')),
      contenu));
  };
  ajouterBloc();

  return el('div', {},
    champCible,
    el('label', { class: 'field' }, el('span', {}, 'Résumé'), resume),
    liste,
    el('div', { class: 'row' },
      el('button', { class: 'btn btn-small', onClick: ajouterBloc }, '+ Bloc'),
      el('span', { class: 'spacer' }),
      el('button', {
        class: 'btn',
        onClick: () => modal('Aperçu de la fiche',
          el('div', { class: 'prose' }, blocs.map((b) => el('div', { class: 'callout' },
            el('div', { class: 'callout-head' }, `${b.type.value} — ${b.titreBloc.value}`),
            prose(b.contenu.value)))),
          { actions: [{ label: 'Fermer' }], width: '680px' }),
      }, '👁 Aperçu'),
      el('button', {
        class: 'btn btn-primary',
        onClick: async () => {
          const utiles = blocs.filter((b) => b.contenu.value.trim());
          if (!utiles.length) return toast('Il faut au moins un bloc rempli.');
          const r = await api.arbres.ajouter(arbre.id, 'fiche', {
            node: cible.value,
            resume: resume.value.trim(),
            blocks: utiles.map((b) => ({
              type: b.type.value,
              title: b.titreBloc.value.trim(),
              body: b.contenu.value.trim(),
            })),
          });
          if (r.erreur) return toast(`Échec : ${r.erreur}`);
          await apres();
          toast('Fiche enregistrée.');
          return undefined;
        },
      }, '+ Enregistrer la fiche')));
}

function formulaireExercice(arbre, notions, apres) {
  const { select: cible, champ: champCible } = selecteurNotion(notions, { label: 'Notion' });
  const titre = el('input', { type: 'text', placeholder: 'Somme des n premiers entiers' });
  const enonce = champLatex('L\'énoncé. LaTeX accepté.', { lignes: 4 });
  const reponse = champLatex('La réponse attendue, ou vide pour un exercice rédigé.');
  const correction = champLatex('Le corrigé.', { lignes: 4 });
  const difficulte = el('select', {}, [1, 2, 3, 4, 5].map((d) => el('option', { value: String(d) }, `Difficulté ${d}`)));
  difficulte.value = '3';

  return el('div', {},
    el('div', { class: 'grid grid-2' }, champCible,
      el('label', { class: 'field' }, el('span', {}, 'Difficulté'), difficulte)),
    el('label', { class: 'field' }, el('span', {}, 'Titre'), titre),
    el('label', { class: 'field' }, el('span', {}, 'Énoncé'), enonce),
    el('label', { class: 'field' }, el('span', {}, 'Réponse attendue'), reponse,
      el('div', { class: 'faint' },
        'Laisse vide pour un exercice à rédiger : il sera corrigé par comparaison au corrigé.')),
    el('label', { class: 'field' }, el('span', {}, 'Corrigé'), correction),
    el('div', { class: 'row' }, el('button', {
      class: 'btn btn-primary',
      onClick: async () => {
        if (!titre.value.trim() || !enonce.value.trim()) return toast('Il faut un titre et un énoncé.');
        const exercice = {
          id: `${arbre.id}.ex-${Date.now().toString(36)}`,
          node: cible.value,
          title: titre.value.trim(),
          statement: enonce.value.trim(),
          difficulty: Number(difficulte.value),
          correction: correction.value.trim(),
        };
        if (reponse.value.trim()) {
          exercice.type = 'expression';
          exercice.answer = reponse.value.trim();
        } else {
          exercice.type = 'redaction';
          exercice.resultat = '';
        }
        const r = await api.arbres.ajouter(arbre.id, 'exercice', exercice);
        if (r.erreur) return toast(`Échec : ${r.erreur}`);
        titre.value = ''; enonce.value = ''; reponse.value = ''; correction.value = '';
        await apres();
        toast('Exercice ajouté.');
        return undefined;
      },
    }, '+ Ajouter l\'exercice')));
}
