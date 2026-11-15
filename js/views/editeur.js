// Éditeur LaTeX pour préparer un rendu.
//
// Objectif précis : écrire une solution destinée à être **collée sur
// Mathraining**. On se limite donc au LaTeX que MathJax accepte là-bas — $…$,
// $$…$$ et les commandes usuelles — et l'aperçu utilise le même rendu que les
// fiches, ce qui donne une idée fidèle du résultat.

import { el, clear, toast, formatDate, uid, confirmDialog, modal, renderTeX } from '../ui.js';
import { S, save, api, logActivity, feedGoals } from '../state.js';
import {
  autocompletionLatex, insererLatex, verifierLatex, clavierLatex,
  enveloppesLatex, accordsLatex, ACCORDS_DEFAUT, APPELS, COMMANDES, CURSEUR, remplacerSelection,
} from '../components/latex.js';
import {
  apercuMathraining, verifierMathraining, MACROS_MATHRAINING,
} from '../components/mathraining-texte.js';
import { decouperEnBlocs } from '../components/apercu-blocs.js';
import { calqueColoration } from '../components/coloration.js';
import { barreRecherche } from '../components/recherche-texte.js';
import {
  navigationLatex, formuleSousCurseur, erreurFormule, repereContenant, repereAvant,
} from '../components/navigation-editeur.js';
import { ouvrirReconnaissance, imageDe } from '../components/image-formule.js';
import { candidatsMaths, entourerTout } from '../components/dollars-auto.js';
import { grouper, deplacer, supprimerDossier, nomLibre, filtrer, SANS_DOSSIER } from '../components/dossiers.js';
import { rapportChaine } from './banc.js';

// Les réglages d'accords ne sont écrits qu'à la première modification : tant
// que l'utilisateur n'y touche pas, `settings.json` reste tel qu'il est.
const appelCourant = () => S.data.settings?.latexAppel || APPELS[0].id;
const accordsCourants = () => S.data.settings?.latexAccords || ACCORDS_DEFAUT;
// Les $ ne sont jamais posés au fil de la frappe : uniquement sur demande,
// par le bouton ou Ctrl+S. Ce qui ressemble à une formule est seulement
// souligné dans le calque, en attendant qu'on décide.

// Modèles en **BBCode**, la seule mise en forme que Mathraining interprète :
// un `**gras**` Markdown y reste affiché tel quel, étoiles comprises.
const MODELES = [
  ['Récurrence', '[b]Initialisation.[/b] Pour $n = 0$, ...\n\n[b]Hérédité.[/b] Supposons la propriété vraie au rang $n$. Alors\n$$|$$\n\n[b]Conclusion.[/b] Par le principe de récurrence, la propriété est vraie pour tout $n$.'],
  ['Par l\'absurde', 'Supposons par l\'absurde que |.\n\nAlors ...\n\nCe qui contredit ..., donc l\'hypothèse est fausse.'],
  ['Analyse-synthèse', '[b]Analyse.[/b] Supposons qu\'une solution $f$ existe. Alors |\n\n[b]Synthèse.[/b] Réciproquement, vérifions que cette fonction convient : ...'],
  ['Disjonction de cas', 'Distinguons deux cas.\n\n[i]Cas 1 — |.[/i] ...\n\n[i]Cas 2 — ...[/i] ...\n\nDans les deux cas, la propriété est vérifiée.'],
];

// Mise en forme rapide : chaque bouton entoure la sélection (ou pose le curseur
// sur la marque). Les trois premiers ont aussi leur raccourci, Ctrl+B/I/U.
const MISE_EN_FORME = [
  { libelle: 'B', titre: 'Gras — [b]…[/b]  (Ctrl+B)', fragment: '[b]|[/b]', touche: 'b', classe: 'mf-gras' },
  { libelle: 'I', titre: 'Italique — [i]…[/i]  (Ctrl+I)', fragment: '[i]|[/i]', touche: 'i', classe: 'mf-ital' },
  { libelle: 'U', titre: 'Souligné — [u]…[/u]  (Ctrl+U)', fragment: '[u]|[/u]', touche: 'u', classe: 'mf-soul' },
  { libelle: '🔗', titre: 'Lien — [url=adresse]texte[/url]', fragment: '[url=adresse]|[/url]' },
  { libelle: '▣ Indication', titre: 'Bloc replié — [hide=Indication]…[/hide]', fragment: '[hide=Indication]|[/hide]' },
  { libelle: '$x$', titre: 'Formule en ligne', fragment: '$|$' },
  { libelle: '$$x$$', titre: 'Formule hors ligne, centrée', fragment: '$$|$$' },
];

const rendreMathraining = (tex, affiche) => renderTeX(tex, affiche, MACROS_MATHRAINING);

// Écran de configuration des accords. La table est modifiable ligne à ligne ;
// rien n'est écrit tant qu'on n'a rien changé.
function reglagesAccords(champ) {
  const corps = el('div', { class: 'accords' });

  const ecrire = (patch) => {
    S.data.settings = { ...S.data.settings, ...patch };
    save('settings');
  };

  const peindre = () => {
    clear(corps);
    const appel = appelCourant();
    const table = { ...accordsCourants() };

    corps.append(el('p', { class: 'muted' },
      'Un raccourci se joue en deux temps : la touche d\'appel, puis une lettre seule. '
      + 'La seconde touche n\'a aucun modificateur, elle ne peut donc déclencher aucun '
      + 'raccourci de Windows ni de l\'application — contrairement à un Ctrl+R, qui rechargerait la fenêtre.'));

    const choix = el('select', {
      onChange: (e) => { ecrire({ latexAppel: e.target.value }); peindre(); },
    }, APPELS.map((a) => el('option', { value: a.id, selected: a.id === appel || null }, a.label)));
    const note = APPELS.find((a) => a.id === appel)?.note || '';
    corps.append(el('div', { class: 'accords-appel' },
      el('label', { class: 'faint' }, 'Touche d\'appel'), choix,
      el('span', { class: 'faint' }, note)));

    const grille = el('div', { class: 'accords-grille' });
    grille.append(
      el('div', { class: 'accords-entete' }, 'Touche'),
      el('div', { class: 'accords-entete' }, 'Insère'),
      el('div', { class: 'accords-entete' }, 'Nom'),
      el('div', {}));

    // Minuscules d'abord, majuscules ensuite : `localeCompare` les entrelacerait
    // et les ensembles (N Z Q R C) se perdraient au milieu des opérateurs.
    const rang = (t) => (t === t.toLowerCase() ? 0 : 1);
    const ordre = (a, b) => rang(a) - rang(b) || a.localeCompare(b, 'fr');

    for (const touche of Object.keys(table).sort(ordre)) {
      const [frag, nom] = table[touche];
      const champFrag = el('input', { type: 'text', class: 'mono', value: frag });
      const champNom = el('input', { type: 'text', value: nom || '' });
      // On relit la table au moment de l'écriture : deux champs modifiés avant
      // un repeint travailleraient sinon chacun sur la même copie périmée, et
      // la seconde écriture annulerait la première.
      const majeur = () => ecrire({ latexAccords: { ...accordsCourants(), [touche]: [champFrag.value, champNom.value] } });
      champFrag.addEventListener('change', majeur);
      champNom.addEventListener('change', majeur);
      grille.append(
        el('kbd', {}, touche),
        champFrag,
        champNom,
        el('button', {
          class: 'btn btn-small accords-retirer', title: 'Retirer cet accord',
          onClick: () => {
            const suite = { ...accordsCourants() };
            delete suite[touche];
            ecrire({ latexAccords: suite });
            peindre();
          },
        }, '×'));
    }
    corps.append(grille);

    // --- Ajout
    const nouvelleTouche = el('input', { type: 'text', maxlength: '1', placeholder: 'k', class: 'mono' });
    const nouveauFrag = el('input', { type: 'text', placeholder: '\\sqrt{|}', class: 'mono' });
    const nouveauNom = el('input', { type: 'text', placeholder: 'racine carrée' });
    corps.append(el('div', { class: 'accords-ajout' },
      nouvelleTouche, nouveauFrag, nouveauNom,
      el('button', {
        class: 'btn btn-small btn-primary',
        onClick: () => {
          const t = nouvelleTouche.value.trim();
          if (!t || !nouveauFrag.value.trim()) return toast('Il faut une touche et un fragment.');
          ecrire({ latexAccords: { ...accordsCourants(), [t]: [nouveauFrag.value, nouveauNom.value.trim() || t] } });
          peindre();
        },
      }, '+ Ajouter')));

    corps.append(el('p', { class: 'faint' },
      'Dans le fragment, « | » marque où se posera le curseur. La casse compte : '
      + '« r » et « R » sont deux accords distincts. Si du texte est sélectionné, il vient '
      + 'se placer là où est le « | ». Si le fragment contient déjà une barre LaTeX '
      + '(valeur absolue, tableau), utilise « ‸ » comme marque à la place — sinon le curseur '
      + 'irait se poser sur la première barre venue.'),
      el('div', { class: 'row' },
        el('button', {
          class: 'btn btn-small',
          onClick: () => { ecrire({ latexAccords: { ...ACCORDS_DEFAUT } }); peindre(); },
        }, '↺ Rétablir les accords par défaut')));

    corps.append(el('hr'),
      el('div', { class: 'accords-entete' }, 'Délimiteurs'),
      el('p', { class: 'muted' },
        'Sans sélection, taper ( [ { ou $ écrit la paire et pose le curseur entre les deux. '
        + 'Taper la fermante devant sa jumelle la franchit au lieu d\'en ajouter une seconde, '
        + 'et un retour arrière entre deux délimiteurs vides les retire ensemble. '
        + 'Deux $ de suite donnent $$…$$. La barre | est volontairement exclue : elle sert '
        + 'aussi de séparateur (\\mid, tableaux).'),
      el('p', { class: 'muted' },
        'Avec une sélection, $ ( [ { et | l\'entourent de la paire correspondante. Elle reste '
        + 'sélectionnée, délimiteurs compris, ce qui permet d\'entourer une seconde fois '
        + 'par-dessus — ( puis $ donne $(x+1)$. La touche fermante fait la même chose que l\'ouvrante.'));

    corps.append(el('hr'),
      el('div', { class: 'accords-entete' }, 'Édition et mise en forme'),
      el('p', { class: 'muted' },
        'Ctrl+F recherche, Ctrl+H remplace (Entrée : suivante, Maj+Entrée : précédente, Échap : fermer). '
        + 'Ctrl+S entoure de $ les formules soulignées en pointillés — rien ne se pose tout seul '
        + 'pendant que tu écris. '
        + 'Ctrl+B, Ctrl+I, Ctrl+U entourent la sélection de [b], [i], [u] — la mise en forme que '
        + 'Mathraining interprète. Le Markdown (**gras**, # titre) n\'y a aucun effet : le calque '
        + 'coloré le souligne en rouge et l\'aperçu le montre tel qu\'il sera affiché là-bas.'),
      el('p', { class: 'muted' },
        'Tab saute par-dessus le prochain délimiteur fermant de la ligne (} ) ] $) — après '
        + '\\frac{a}{b} tapé de l\'intérieur, on sort sans les flèches ; Maj+Tab revient au début du '
        + 'groupe précédent. Alt+↑ et Alt+↓ déplacent la ligne (ou les lignes sélectionnées). '
        + 'Le délimiteur sous le curseur et son partenaire sont encadrés dans le texte, et '
        + 'l\'aperçu suit la formule en cours, dont l\'erreur de syntaxe s\'affiche sous le champ.'));
  };

  peindre();
  modal('Raccourcis de l\'éditeur', corps, { actions: [{ label: 'Fermer' }], width: '720px', onClose: () => champ.focus() });
}

export default function editeur({ host, param, navigate, setCrumbs }) {
  setCrumbs([{ label: 'Éditeur LaTeX' }]);
  host.classList.add('no-pad');

  S.data.brouillons = S.data.brouillons || [];
  S.data.dossiers = S.data.dossiers || [];
  let courant = S.data.brouillons.find((b) => b.id === param) || S.data.brouillons[0] || null;
  let recherche_ = '';
  const replies = new Set(S.data.settings?.dossiersReplies || []);

  const zone = el('div', { class: 'ed-wrap' });
  host.append(zone);

  // Les deux colonnes existent une fois pour toutes et se repeignent
  // séparément. Auparavant, filtrer la liste ou replier un dossier
  // reconstruisait **tout** l'écran, aperçu compris : une lettre tapée dans le
  // filtre coûtait un rendu complet de toutes les formules du rendu ouvert, et
  // le champ de saisie était recréé sous les doigts.
  const liste = el('div', { class: 'ed-liste' });
  const items = el('div', { class: 'ed-items' });
  const centre = el('div', { class: 'ed-centre' });
  let listeMontee = false;
  let nettoyerCentre = null;

  // --- Dossiers
  function nouveauDossier() {
    const champ = el('input', { type: 'text', placeholder: 'TeScIA, Mathraining, Colles…' });
    modal('Nouveau dossier', el('div', {}, el('label', { class: 'field' }, el('span', {}, 'Nom'), champ)), {
      actions: [{ label: 'Annuler' }, {
        label: 'Créer',
        class: 'btn-primary',
        onClick: () => {
          const nom = nomLibre(S.data.dossiers, champ.value);
          S.data.dossiers.push({ id: uid('do'), nom });
          save('dossiers');
          peindre();
        },
      }],
    });
    setTimeout(() => champ.focus(), 40);
  }

  function reglerDossier(id) {
    const d = S.data.dossiers.find((x) => x.id === id);
    if (!d) return;
    const champ = el('input', { type: 'text', value: d.nom });
    const nb = S.data.brouillons.filter((b) => b.dossier === id).length;
    modal('Dossier', el('div', {},
      el('label', { class: 'field' }, el('span', {}, 'Nom'), champ),
      el('p', { class: 'faint' }, `${nb} rendu(s). Les supprimer n'est jamais automatique : ils reviendront dans « Sans dossier ».`)), {
      actions: [
        {
          label: 'Supprimer le dossier',
          class: 'btn-danger',
          onClick: async () => {
            const r = supprimerDossier(S.data.dossiers, S.data.brouillons, id);
            S.data.dossiers = r.dossiers;
            S.data.brouillons = r.brouillons;
            courant = S.data.brouillons.find((b) => b.id === courant?.id) || S.data.brouillons[0] || null;
            save('dossiers');
            save('brouillons');
            peindre();
            toast(`Dossier retiré — ${nb} rendu(s) conservé(s).`);
          },
        },
        {
          label: 'Enregistrer',
          class: 'btn-primary',
          onClick: () => { d.nom = nomLibre(S.data.dossiers, champ.value, id); save('dossiers'); peindre(); },
        },
      ],
    });
    setTimeout(() => champ.select(), 40);
  }

  function rangerRendu(b) {
    const choix = el('select', {},
      el('option', { value: SANS_DOSSIER, selected: !b.dossier || null }, 'Sans dossier'),
      S.data.dossiers.map((d) => el('option', { value: d.id, selected: d.id === b.dossier || null }, d.nom)));
    modal(`Ranger « ${b.titre || 'Sans titre'} »`, el('div', {},
      el('label', { class: 'field' }, el('span', {}, 'Dossier'), choix),
      S.data.dossiers.length ? null : el('p', { class: 'faint' }, 'Aucun dossier pour l\'instant — crée-en un avec 🗀+.')), {
      actions: [{ label: 'Annuler' }, {
        label: 'Ranger',
        class: 'btn-primary',
        onClick: () => {
          S.data.brouillons = deplacer(S.data.brouillons, b.id, choix.value);
          courant = S.data.brouillons.find((x) => x.id === courant?.id) || courant;
          save('brouillons');
          peindre();
        },
      }],
    });
  }

  function nouveau(dossier = null) {
    // Le rendu naît dans le dossier ouvert, sinon à côté de celui qu'on lisait.
    const cible = dossier ?? courant?.dossier ?? null;
    const b = { id: uid('br'), titre: 'Nouveau rendu', texte: '', maj: new Date().toISOString(), dossier: cible };
    S.data.brouillons.unshift(b);
    save('brouillons');
    courant = b;
    peindre();
  }

  function peindre() {
    clear(zone);
    if (!S.data.brouillons.length) {
      zone.append(el('div', { class: 'empty', style: { margin: '40px auto', maxWidth: '520px' } },
        el('div', { class: 'big' }, '∫'),
        el('h2', {}, 'Éditeur LaTeX'),
        el('p', {}, 'Prépare ici tes rédactions, puis copie-les pour les coller sur Mathraining. '
          + 'L\'aperçu utilise le même rendu que les fiches de cours.'),
        el('button', { class: 'btn btn-primary', onClick: nouveau }, '+ Créer un rendu')));
      return;
    }
    if (!courant || !S.data.brouillons.includes(courant)) courant = S.data.brouillons[0];
    monterListe();
    zone.append(liste, centre);
    peindreItems();
    peindreCentre();
  }

  // --- Colonne de gauche : les rendus, rangés par dossier
  //
  // L'en-tête et le champ de filtre ne sont bâtis qu'une fois : le champ garde
  // ainsi son focus et son curseur pendant qu'on tape, sans rattrapage.
  function monterListe() {
    if (listeMontee) return;
    listeMontee = true;
    const champRecherche = el('input', { type: 'search', class: 'ed-recherche', placeholder: 'Filtrer…', value: recherche_ });
    champRecherche.addEventListener('input', () => {
      recherche_ = champRecherche.value;
      peindreItems();
    });
    liste.append(el('div', { class: 'row', style: { marginBottom: '8px' } },
      el('strong', {}, 'Mes rendus'),
      el('span', { class: 'spacer' }),
      el('button', { class: 'btn btn-small', title: 'Nouveau dossier', onClick: nouveauDossier }, '🗀+'),
      el('button', { class: 'btn btn-small btn-primary', title: 'Nouveau rendu', onClick: () => nouveau() }, '+')),
    champRecherche, items);
  }

  function peindreItems() {
    clear(items);
    const visibles = filtrer(S.data.brouillons, recherche_);
    const paquets = grouper(visibles, S.data.dossiers);
    // Pendant une recherche, tout est déplié : un résultat caché dans un
    // dossier replié donnerait l'impression qu'il n'existe pas.
    const chercheEnCours = !!recherche_.trim();

    for (const p of paquets) {
      const replie = !chercheEnCours && replies.has(p.id);
      const entete = el('div', {
        class: `ed-dossier${replie ? ' replie' : ''}`,
        onClick: () => {
          if (chercheEnCours) return;
          if (replies.has(p.id)) replies.delete(p.id); else replies.add(p.id);
          S.data.settings = { ...S.data.settings, dossiersReplies: [...replies] };
          save('settings');
          peindreItems();
        },
        // Déposer un rendu sur un dossier l'y range.
        onDragover: (ev) => { ev.preventDefault(); entete.classList.add('survol'); },
        onDragleave: () => entete.classList.remove('survol'),
        onDrop: (ev) => {
          ev.preventDefault();
          entete.classList.remove('survol');
          const id = ev.dataTransfer.getData('text/plain');
          if (!id) return;
          S.data.brouillons = deplacer(S.data.brouillons, id, p.id);
          courant = S.data.brouillons.find((b) => b.id === courant.id) || courant;
          save('brouillons');
          peindre();
        },
      },
      el('span', { class: 'ed-dossier-chevron' }, replie ? '▸' : '▾'),
      el('span', { class: 'grow' }, p.nom),
      el('span', { class: 'faint' }, String(p.rendus.length)),
      p.id === SANS_DOSSIER ? null : el('button', {
        class: 'carte-bouton', title: 'Renommer ou supprimer ce dossier',
        onClick: (ev) => { ev.stopPropagation(); reglerDossier(p.id); },
      }, '⋯'));
      items.append(entete);
      if (replie) continue;

      for (const b of p.rendus) {
        const ligne = el('div', {
          class: `list-item ed-rendu${b.id === courant.id ? ' actif' : ''}`,
          draggable: 'true',
          // Changer de rendu ne refait que la colonne de droite et le surlignage
          // de la liste : rien ne bouge dans les dossiers.
          onClick: () => { courant = b; peindreItems(); peindreCentre(); },
          onDragstart: (ev) => { ev.dataTransfer.setData('text/plain', b.id); ev.dataTransfer.effectAllowed = 'move'; },
        },
        el('div', { class: 'grow' },
          el('div', { class: 'title' }, b.titre || 'Sans titre'),
          el('div', { class: 'faint' }, `${formatDate(b.maj)} · ${(b.texte || '').length} car.`)),
        el('button', {
          class: 'carte-bouton', title: 'Ranger dans un dossier',
          onClick: (ev) => { ev.stopPropagation(); rangerRendu(b); },
        }, '🗀'));
        items.append(ligne);
      }
      if (!p.rendus.length) items.append(el('div', { class: 'faint ed-dossier-vide' }, 'vide — glisse un rendu ici'));
    }
    if (chercheEnCours && !visibles.length) items.append(el('div', { class: 'empty' }, 'Aucun rendu ne correspond.'));
  }

  function peindreCentre() {
    // La colonne précédente laissait derrière elle un écouteur de
    // `selectionchange` sur le document et une écriture en attente : on les
    // solde avant de repartir, l'écriture étant faite tout de suite plutôt
    // qu'abandonnée.
    nettoyerCentre?.();
    nettoyerCentre = null;
    clear(centre);
    if (!courant) return;

    // --- Éditeur
    //
    // L'espace élargi escamote la colonne de gauche : sans ce sélecteur, on ne
    // pourrait plus ni changer de rendu ni en créer un sans quitter le mode.
    const choix = el('select', {
      class: 'si-large ed-choix', title: 'Changer de rendu',
      onChange: (e) => {
        courant = S.data.brouillons.find((b) => b.id === e.target.value) || courant;
        peindreItems();
        peindreCentre();
      },
    }, S.data.brouillons.map((b) => el('option',
      { value: b.id, selected: b.id === courant.id || null }, b.titre || 'Sans titre')));

    const titre = el('input', { type: 'text', value: courant.titre || '' });
    titre.addEventListener('input', () => {
      courant.titre = titre.value;
      // Le sélecteur n'est reconstruit qu'au repeint : sans cette ligne, il
      // afficherait l'ancien titre pendant toute la frappe.
      const option = [...choix.options].find((o) => o.value === courant.id);
      if (option) option.textContent = titre.value || 'Sans titre';
      toucher();
    });

    const champ = el('textarea', {
      class: 'ed-champ',
      placeholder: 'Rédige ici. \\fr déclenche l\'autocomplétion · ( [ { $ s\'ouvrent et se ferment '
        + 'seuls, le curseur au milieu · sélectionne d\'abord pour entourer · touche d\'appel puis '
        + 'une lettre pour les accords (voir « Raccourcis »).',
      spellcheck: 'false',
    });
    champ.value = courant.texte || '';

    const apercu = el('div', { class: 'ed-apercu prose' });
    const diagnostic = el('div', { class: 'ed-diagnostic' });
    // Erreur de la formule en cours de frappe, localisée — le diagnostic
    // général dit qu'il manque une accolade, celui-ci dit où.
    const curseurInfo = el('div', { class: 'ed-curseur', hidden: true });
    // Indicateur d'accord en attente : sans lui, la touche d'appel n'a aucun
    // retour visible et on ne sait pas si elle a été prise en compte.
    const attente = el('div', { class: 'ed-attente', hidden: true },
      el('span', { class: 'ed-attente-puce' }, '⌨'),
      'Accord en cours — appuie sur une lettre (Échap pour annuler)');

    let minuteur = null;
    let differe = null;
    let problemes = [];

    // L'aperçu est tenu bloc par bloc. Le refaire en entier à chaque frappe
    // demandait au navigateur d'analyser et de mettre en page toutes les
    // formules du rendu : sur une longue rédaction, c'était là que passait
    // l'essentiel du temps, bien avant KaTeX. Ici, seuls les blocs dont le
    // texte a changé sont reposés — en général celui où l'on écrit.
    //
    // L'aperçu lit le texte comme le site : BBCode, macros de Mathraining,
    // retours à la ligne conservés. Ce que l'on voit ici est ce qui sera vu
    // là-bas — l'ancien rendu Markdown affichait un gras qui n'existait pas.
    let blocs = [];   // [{ texte, debut, noeud }]

    function poserApercu() {
      const source = champ.value;
      const coupes = decouperEnBlocs(source);
      for (let i = 0; i < coupes.length; i += 1) {
        const texte = source.slice(coupes[i].debut, coupes[i].fin);
        const vieux = blocs[i];
        if (vieux && vieux.texte === texte) {
          // Même texte : on ne touche pas au DOM. Seule sa place dans la
          // source a pu bouger, parce qu'on a écrit plus haut.
          vieux.debut = coupes[i].debut;
          continue;
        }
        const html = apercuMathraining(texte, rendreMathraining, { reperes: true });
        if (vieux) {
          vieux.noeud.innerHTML = html;
          vieux.texte = texte;
          vieux.debut = coupes[i].debut;
        } else {
          blocs[i] = { texte, debut: coupes[i].debut, noeud: el('div', { class: 'mr-bloc-p', html }) };
          apercu.append(blocs[i].noeud);
        }
      }
      for (const trop of blocs.splice(coupes.length)) trop.noeud.remove();
      indexerReperes();
    }

    const rafraichir = () => {
      clearTimeout(differe);
      differe = null;
      // Un rafraîchissement en retard, demandé juste avant de changer de rendu,
      // n'a plus rien à mettre à jour.
      if (!champ.isConnected) return;
      poserApercu();
      problemes = [...verifierLatex(champ.value), ...verifierMathraining(champ.value)];
      // Ce qui ressemble à une formule hors des $ est souligné dans le calque.
      marquerSuggestions(candidatsMaths(champ.value));
      clear(diagnostic);
      if (problemes.length) {
        diagnostic.className = 'ed-diagnostic ko';
        diagnostic.append(el('span', {}, `⚠ ${problemes.join(' · ')}`));
      } else {
        diagnostic.className = 'ed-diagnostic ok';
        const mots = champ.value.trim() ? champ.value.trim().split(/\s+/).length : 0;
        diagnostic.append(el('span', {}, `Syntaxe équilibrée · ${mots} mot(s) · ${champ.value.length} caractère(s)`));
      }
      suivreCurseur();
    };

    // L'aperçu est reconstruit en entier, et le DOM d'un long rendu coûte plus
    // cher que tout le reste de la frappe. On le repousse donc à la fin de la
    // rafale, d'autant plus loin que le texte est long ; le calque coloré, lui,
    // reste immédiat — et c'est lui qu'on regarde en écrivant.
    const rafraichirBientot = () => {
      const n = champ.value.length;
      const delai = n < 2500 ? 0 : n < 12000 ? 110 : 200;
      clearTimeout(differe);
      differe = setTimeout(rafraichir, delai);
    };

    const toucher = () => {
      courant.texte = champ.value;
      courant.maj = new Date().toISOString();
      clearTimeout(minuteur);
      // Écriture différée : on ne réécrit pas le fichier à chaque frappe.
      minuteur = setTimeout(() => { minuteur = null; save('brouillons'); }, 600);
    };

    champ.addEventListener('input', () => { toucher(); rafraichirBientot(); });
    // Le nettoyage est assuré par `autocompletionLatex` lui-même, qui retire les
    // listes dont le champ n'est plus dans le document.
    autocompletionLatex(champ);

    // Les accords passent avant l'enveloppement : les deux écoutent `keydown`,
    // et le second se retire dès que le premier a traité la frappe.
    accordsLatex(champ, () => ({ appel: appelCourant(), table: accordsCourants() }),
      (arme) => { attente.hidden = !arme; });
    enveloppesLatex(champ);

    // --- Clavier de symboles (`insererLatex` déclenche `input`, donc l'aperçu
    // et la sauvegarde différée suivent sans branchement supplémentaire).
    // L'état replié n'est écrit que si on y touche, comme les accords.
    const clavier = clavierLatex(champ, {
      replie: S.data.settings?.latexClavierReplie || false,
      onReplier: (ferme) => {
        S.data.settings = { ...S.data.settings, latexClavierReplie: ferme };
        save('settings');
      },
    });

    // --- Coloration, recherche, mise en forme
    const { calque, marquer, marquerPaire, marquerSuggestions } = calqueColoration(champ);
    const recherche = barreRecherche(champ, { onMarques: marquer });

    // L'aperçu suit le curseur : la formule en cours est encadrée et amenée
    // en vue, et son erreur de syntaxe éventuelle est affichée sous le champ.
    // Sur un long rendu, c'est ce qui évite de chercher des yeux où l'on en est.
    //
    // Les repères sont relevés une fois par rafraîchissement, puis cherchés par
    // dichotomie : les relire au `querySelectorAll` à chaque déplacement du
    // curseur revenait à balayer des milliers de nœuds par coup de flèche, et à
    // écrire une classe sur chacun d'eux.
    let reperesF = [];
    let reperesA = [];
    let formuleActive = null;
    let derniereCible = null;
    let derniereFormule = null;

    function indexerReperes() {
      reperesF = [];
      reperesA = [];
      // Les repères d'un bloc comptent depuis son début : c'est ce qui rend son
      // HTML indépendant de ce qui le précède. On rétablit ici les positions
      // dans la source, qui sont celles du curseur.
      for (const b of blocs) {
        for (const n of b.noeud.querySelectorAll('.mr-f')) {
          reperesF.push({ n, debut: b.debut + Number(n.dataset.debut), fin: b.debut + Number(n.dataset.fin) });
        }
        for (const n of b.noeud.querySelectorAll('.mr-a')) {
          reperesA.push({ n, pos: b.debut + Number(n.dataset.pos) });
        }
      }
      formuleActive = null;
      // La cible est retenue par son nœud, pas par le repère qui le décrit :
      // les repères sont refaits à chaque indexation, et les comparer ferait
      // redéfiler l'aperçu à chaque rafraîchissement — pour rien, et en
      // refermant au passage ce qui se superpose au champ.
      if (derniereCible && !derniereCible.isConnected) derniereCible = null;
    }

    function suivreCurseur() {
      const pos = champ.selectionStart;
      const courante = repereContenant(reperesF, pos);
      if (courante !== formuleActive) {
        formuleActive?.n.classList.remove('mr-courante');
        courante?.n.classList.add('mr-courante');
        formuleActive = courante;
      }
      const cible = courante || repereAvant(reperesA, pos);
      // `scrollIntoView` force un calcul de mise en page : seulement quand la
      // cible change, pas à chaque frappe à l'intérieur d'une même formule.
      if (cible && cible.n !== derniereCible) {
        derniereCible = cible.n;
        cible.n.scrollIntoView({ block: 'nearest' });
      }

      const formule = formuleSousCurseur(champ.value, pos);
      const cle = formule ? `${formule.debut}:${formule.tex}` : null;
      if (cle === derniereFormule) return;
      derniereFormule = cle;
      const erreur = formule ? erreurFormule(formule.tex, formule.affiche, MACROS_MATHRAINING) : null;
      curseurInfo.hidden = !erreur;
      curseurInfo.textContent = erreur ? `⚠ Formule sous le curseur — KaTeX : ${erreur}` : '';
    }
    const arreterNavigation = navigationLatex(champ, { onPartenaire: marquerPaire, onCurseur: suivreCurseur });
    nettoyerCentre = () => {
      arreterNavigation();
      clearTimeout(differe);
      if (minuteur) { clearTimeout(minuteur); save('brouillons'); }
    };

    // Les $ ne se posent que sur demande. Un seul remplacement pour tout le
    // texte : un Ctrl+Z les défait tous d'un coup, et rien n'arrive en douce
    // pendant qu'on écrit.
    function poserLesDollars() {
      const r = entourerTout(champ.value);
      if (!r.nombre) return toast('Rien à entourer : aucune formule nue repérée.');
      const pos = champ.selectionStart;
      remplacerSelection(champ, 0, champ.value.length, r.texte);
      const suite = Math.min(pos, champ.value.length);
      champ.setSelectionRange(suite, suite);
      rafraichir();
      return toast(`${r.nombre} formule(s) entourée(s) de $ — Ctrl+Z pour revenir en arrière.`);
    }

    const outils = el('div', { class: 'ed-outils' },
      MISE_EN_FORME.map((m) => el('button', {
        class: `btn btn-small ${m.classe || ''}`.trim(), title: m.titre,
        // `mousedown` plutôt que `click` : un clic prend le focus au champ et
        // la sélection à entourer disparaîtrait avant l'insertion.
        onMousedown: (e) => { e.preventDefault(); insererLatex(champ, m.fragment); rafraichir(); },
      }, m.libelle)),
      el('span', { class: 'spacer' }),
      el('button', {
        class: 'btn btn-small', title: 'Entourer de $ les formules soulignées (Ctrl+S) — un seul Ctrl+Z défait tout',
        onClick: poserLesDollars,
      }, '$…$ Poser les $'),
      el('button', {
        class: 'btn btn-small', title: 'Lire une formule sur une image (ou colle une image dans le champ)',
        onClick: () => ouvrirReconnaissance({ onInserer: insererReconnu }),
      }, '📷 Image → LaTeX'),
      el('button', {
        class: 'btn btn-small', title: 'Rechercher (Ctrl+F) · Remplacer (Ctrl+H)',
        onClick: () => recherche.ouvrir({ remplacer: false }),
      }, '⌕'));

    // Reconnaissance d'image : par le bouton, ou en collant une image
    // directement dans le champ — le geste naturel depuis une capture d'écran.
    function insererReconnu(latex, affiche) {
      // Marque explicite : un « | » de \left\| serait pris pour la marque de curseur.
      const delim = affiche ? '$$' : '$';
      insererLatex(champ, delim + latex + delim + CURSEUR);
      rafraichir();
    }
    champ.addEventListener('paste', (e) => {
      const image = imageDe(e.clipboardData);
      if (!image) return;
      e.preventDefault();
      ouvrirReconnaissance({ image, onInserer: insererReconnu });
    });

    // Raccourcis du champ. Sur la zone entière plutôt que sur le champ seul :
    // Ctrl+F doit répondre aussi depuis la barre de recherche ou l'aperçu.
    const source = el('div', { class: 'ed-source' }, calque, champ);
    const colonneSource = el('div', { class: 'ed-col' },
      el('div', { class: 'ed-col-titre' }, 'Source LaTeX'),
      outils,
      recherche.element,
      source,
      attente,
      diagnostic,
      curseurInfo);
    colonneSource.addEventListener('keydown', (e) => {
      if (!e.ctrlKey || e.altKey || e.metaKey) return;
      const k = e.key.toLowerCase();
      if (k === 'f') { e.preventDefault(); recherche.ouvrir({ remplacer: false }); return; }
      if (k === 'h') { e.preventDefault(); recherche.ouvrir({ remplacer: true }); return; }
      if (k === 's') { e.preventDefault(); poserLesDollars(); return; }
      if (e.target !== champ) return;
      const forme = MISE_EN_FORME.find((m) => m.touche === k);
      if (forme) { e.preventDefault(); insererLatex(champ, forme.fragment); rafraichir(); }
    });

    const barre = el('div', { class: 'row', style: { marginBottom: '10px' } },
      choix,
      el('button', { class: 'btn btn-small si-large', title: 'Nouveau rendu', onClick: nouveau }, '+'),
      el('button', {
        class: 'btn btn-small btn-primary',
        onClick: async () => {
          await navigator.clipboard.writeText(champ.value);
          // On copie quand même — c'est peut-être voulu — mais on le dit :
          // un rendu collé avec une accolade en moins s'affiche cassé là-bas.
          if (problemes.length) {
            toast(`Copié, mais ${problemes.length} problème(s) signalé(s) : ${problemes[0]}`, 'warn', 6000);
          } else {
            toast('Rendu copié — prêt à coller sur Mathraining.');
          }
          const entry = logActivity('fiche', { label: `Rendu préparé : ${courant.titre}`, minutes: 0 });
          feedGoals(entry);
        },
      }, '⧉ Copier pour Mathraining'),
      el('button', {
        class: 'btn btn-small',
        title: 'Imprimer l\'aperçu dans un PDF',
        onClick: async (e) => {
          const bouton = e.currentTarget;
          // L'aperçu est rendu à la frappe, mais il peut être vide si l'on
          // exporte juste après avoir ouvert un rendu : on le force.
          rafraichir();
          bouton.disabled = true;
          const avant = bouton.textContent;
          bouton.textContent = '⏳ Export…';
          try {
            const r = await api.app.renduPdf({ titre: courant.titre, corps: apercu.innerHTML });
            if (r?.ok) toast('PDF enregistré.');
            else if (r?.erreur) toast(`Export impossible : ${r.erreur}`, 'warn', 6000);
          } finally {
            bouton.disabled = false;
            bouton.textContent = avant;
          }
        },
      }, '⇩ PDF'),
      el('button', {
        class: 'btn btn-small',
        onClick: () => modal('Modèles de rédaction',
          el('div', { class: 'pill-row' }, MODELES.map(([nom, texte]) => el('button', {
            class: 'pill',
            onClick: () => { insererLatex(champ, texte); rafraichir(); },
          }, nom))),
          { actions: [{ label: 'Fermer' }] }),
      }, '▤ Modèles'),
      el('button', {
        class: 'btn btn-small',
        // Point d'entrée principal du vérificateur : on relit ses calculs là où
        // on vient de les écrire, sans recopier ailleurs.
        onClick: () => modal('Vérification des calculs', rapportChaine(champ.value),
          { actions: [{ label: 'Fermer' }], width: '760px' }),
      }, '⚖ Vérifier les calculs'),
      el('button', {
        class: 'btn btn-small',
        onClick: () => reglagesAccords(champ),
      }, '⌨ Raccourcis'),
      el('button', {
        class: 'btn btn-small',
        onClick: () => api.app.openExternal('https://www.mathraining.be/'),
      }, '↗ Ouvrir Mathraining'),
      el('span', { class: 'spacer' }),
      el('button', {
        class: 'btn btn-small btn-danger',
        onClick: async () => {
          if (!await confirmDialog('Supprimer ce rendu ?', courant.titre, { danger: true })) return;
          S.data.brouillons = S.data.brouillons.filter((b) => b.id !== courant.id);
          save('brouillons');
          courant = S.data.brouillons[0] || null;
          peindre();
        },
      }, 'Supprimer'));

    centre.append(
      barre,
      el('label', { class: 'faint' }, 'Titre'),
      titre,
      el('div', { class: 'ed-split' },
        colonneSource,
        el('div', { class: 'ed-col' },
          el('div', { class: 'ed-col-titre' }, 'Aperçu'),
          apercu)),
      clavier);

    rafraichir();
    setTimeout(() => champ.focus(), 40);
  }

  peindre();
}
