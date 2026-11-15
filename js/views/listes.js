// Listes : des paires « terme / définition » qu'on saisit vite et qu'on étudie.
//
// L'écran des révisions sait déjà faire étudier des paquets, y compris des
// cartes élaborées — textes à trous, manipulations d'expressions tirées au
// sort. Mais on y crée une carte à la fois, dans une fenêtre, ce qui convient à
// une formule et pas à quarante mots de vocabulaire. Ici on fait l'inverse : un
// tableau à deux colonnes où l'on tape à la suite, et un collage qui lit ce
// qu'exportent Quizlet ou un tableur.
//
// Les listes **sont** les paquets des révisions (`S.data.paquets`) : mêmes
// cartes, même répétition espacée. Une liste créée ici apparaît là-bas, et
// réciproquement. Seules les cartes simples s'éditent dans le tableau ; les
// autres y sont montrées et se modifient depuis les révisions.

import { el, clear, toast, modal, confirmDialog, uid, prose } from '../ui.js';
import { S, save, dueCards } from '../state.js';
import { icone } from '../icones.js';
import { instancierCarte, TYPES } from '../components/cartes.js';
import {
  SEPARATEURS, analyser, exporterTexte, versCartes, filtrerListes,
} from '../components/listes-texte.js';

const MODES = [
  ['cartes', 'Cartes', 'Retourne la carte, dis si tu savais.'],
  ['apprendre', 'Apprendre', 'Choisis la bonne réponse parmi quatre.'],
  ['ecrire', 'Écrire', 'Tape la réponse.'],
  ['test', 'Test', 'Toutes les cartes, score à la fin.'],
];

const ajouter = (parent, ...enfants) => parent.append(...enfants.filter(Boolean));
const estSimple = (carte) => (carte.type || 'classique') === 'classique';

export default function listes({ host, param, navigate, setCrumbs }) {
  if (!Array.isArray(S.data.paquets)) S.data.paquets = [];
  const toutes = () => S.data.paquets;
  const zone = el('div', { class: 'ls-ecran' });
  host.append(zone);

  const duesDe = (liste) => {
    const ids = new Set(liste.cartes.map((c) => c.id));
    return dueCards().filter((c) => ids.has(c.id)).length;
  };

  function creer(nom, cartes = []) {
    const liste = { id: uid('pq'), nom, description: '', cartes, cree: new Date().toISOString() };
    toutes().push(liste);
    save('paquets');
    return liste;
  }

  // --- Collage d'un texte ---------------------------------------------------------
  //
  // `cible` : la liste à compléter, ou `null` pour en créer une.
  function importer(cible = null) {
    const source = el('textarea', {
      class: 'mono', rows: '9', spellcheck: 'false',
      placeholder: 'Colle ici ta liste — une carte par ligne :\n\nder Hund\tle chien\ndie Katze - le chat\nPGCD : plus grand commun diviseur',
    });
    const separateur = el('select', {},
      el('option', { value: 'auto' }, 'Séparateur : détection automatique'),
      SEPARATEURS.map((s) => el('option', { value: s.id }, s.libelle)),
      el('option', { value: 'autre' }, 'Autre…'));
    const autre = el('input', { type: 'text', class: 'mono', placeholder: 'ex. ||', hidden: true, style: { width: '110px' } });
    const nom = el('input', { type: 'text', placeholder: 'Nom de la nouvelle liste', value: cible ? cible.nom : '' });
    const apercu = el('div', { class: 'ls-apercu' });

    const lire = () => analyser(source.value, separateur.value === 'autre' ? autre.value : separateur.value);
    const rafraichir = () => {
      autre.hidden = separateur.value !== 'autre';
      const { paires, ignorees, separateur: trouve } = lire();
      clear(apercu);
      if (!source.value.trim()) return;
      if (!paires.length) {
        apercu.append(el('div', { class: 'faint' }, trouve
          ? 'Aucune ligne ne se coupe en deux avec ce séparateur.'
          : 'Séparateur non reconnu : choisis-le dans la liste.'));
        return;
      }
      const libelle = SEPARATEURS.find((s) => s.id === trouve)?.libelle || `« ${trouve} »`;
      apercu.append(el('div', { class: 'faint' },
        `${paires.length} carte(s) lue(s) · séparateur : ${libelle}`
        + `${ignorees.length ? ` · ${ignorees.length} ligne(s) laissée(s) de côté` : ''}`));
      for (const p of paires.slice(0, 4)) {
        apercu.append(el('div', { class: 'ls-apercu-ligne' }, el('span', {}, p.terme), el('span', { class: 'muted' }, p.definition)));
      }
      if (paires.length > 4) apercu.append(el('div', { class: 'faint' }, `… et ${paires.length - 4} autre(s)`));
      if (ignorees.length) {
        apercu.append(el('div', { class: 'faint ls-ignorees' }, `Non lue(s) : ${ignorees.slice(0, 3).map((l) => `« ${l.slice(0, 40)} »`).join(', ')}${ignorees.length > 3 ? '…' : ''}`));
      }
    };
    for (const champ of [source, separateur, autre]) champ.addEventListener('input', rafraichir);

    modal(cible ? `Ajouter à « ${cible.nom} »` : 'Importer une liste', el('div', {},
      cible ? null : el('label', { class: 'field' }, el('span', {}, 'Nom'), nom),
      el('label', { class: 'field' }, el('span', {}, 'Texte'), source),
      el('div', { class: 'row', style: { marginBottom: '10px' } }, separateur, autre),
      apercu), {
      width: '640px',
      actions: [{ label: 'Annuler' }, {
        label: cible ? 'Ajouter' : 'Créer la liste', class: 'btn-primary',
        onClick: () => {
          const { paires } = lire();
          if (!paires.length) { toast('Aucune carte à importer.', 'warn'); return true; }
          if (!cible && !nom.value.trim()) { toast('Il faut un nom.', 'warn'); nom.focus(); return true; }
          const cartes = versCartes(paires, () => uid('ca'));
          let liste = cible;
          if (liste) { liste.cartes.push(...cartes); save('paquets'); } else liste = creer(nom.value.trim(), cartes);
          toast(`${cartes.length} carte(s) ajoutée(s).`);
          navigate('listes', liste.id);
          return false;
        },
      }],
    });
    setTimeout(() => (cible ? source : nom).focus(), 40);
  }

  // --- Toutes les listes ---------------------------------------------------------------

  function ensemble(filtre = '') {
    setCrumbs([{ label: 'Listes' }]);
    clear(zone);
    const recherche = el('input', { type: 'search', class: 'ls-recherche', placeholder: 'Chercher dans mes listes…', value: filtre });
    const grille = el('div', { class: 'grid grid-3' });

    const peindreGrille = () => {
      clear(grille);
      const visibles = filtrerListes(toutes(), recherche.value);
      if (!visibles.length) {
        grille.append(el('div', { class: 'empty', style: { gridColumn: '1 / -1' } }, 'Aucune liste ne correspond.'));
        return;
      }
      for (const liste of visibles) {
        const dues = duesDe(liste);
        grille.append(el('div', { class: 'card ls-carte', onClick: () => navigate('listes', liste.id) },
          el('div', { class: 'card-title' },
            el('h3', {}, liste.nom),
            el('span', { class: `tag ${dues ? 'accent' : ''}` }, dues ? `${dues} à revoir` : `${liste.cartes.length} carte(s)`)),
          el('div', { class: 'faint' }, liste.description || `${liste.cartes.length} carte(s)`),
          el('div', { class: 'row tight', style: { marginTop: '12px' } },
            MODES.slice(0, 3).map(([mode, libelle, aide]) => el('button', {
              class: 'btn btn-small', title: aide, disabled: !liste.cartes.length,
              onClick: (e) => { e.stopPropagation(); navigate('revisions', `etude/${liste.id}/${mode}`); },
            }, libelle)))));
      }
    };
    recherche.addEventListener('input', peindreGrille);

    zone.append(el('div', { class: 'row', style: { marginBottom: '16px' } },
      el('h1', { style: { margin: 0 } }, 'Listes'),
      el('span', { class: 'spacer' }),
      el('button', { class: 'btn', onClick: () => importer(null) }, icone('importer', 16), 'Importer'),
      el('button', {
        class: 'btn btn-primary',
        onClick: () => navigate('listes', creer('Nouvelle liste').id),
      }, icone('plus', 16), 'Nouvelle liste')));

    if (!toutes().length) {
      zone.append(el('div', { class: 'empty' },
        el('div', { class: 'big' }, icone('listes', 34)),
        el('h2', {}, 'Aucune liste'),
        el('p', {}, 'Une liste, ce sont des paires « terme / définition » : du vocabulaire, des formules, des dates. '
          + 'Tape-les à la suite, ou colle un export Quizlet — puis étudie-les en cartes, en QCM ou par écrit.')));
      return;
    }
    if (toutes().length > 3) zone.append(recherche);
    zone.append(grille);
    peindreGrille();
  }

  // --- Une liste -----------------------------------------------------------------------------

  function editer(liste) {
    setCrumbs([{ label: 'Listes', route: 'listes' }, { label: liste.nom }]);
    clear(zone);

    let minuteur = null;
    const enregistrer = () => {
      clearTimeout(minuteur);
      minuteur = setTimeout(() => { minuteur = null; save('paquets'); }, 350);
    };

    const nom = el('input', { type: 'text', class: 'ls-nom', value: liste.nom, placeholder: 'Nom de la liste' });
    nom.addEventListener('input', () => { liste.nom = nom.value.trim() || 'Sans nom'; enregistrer(); });
    const description = el('input', { type: 'text', class: 'ls-description', value: liste.description || '', placeholder: 'Description (facultative)' });
    description.addEventListener('input', () => { liste.description = description.value; enregistrer(); });

    // Sens de l'étude : par défaut on montre le terme ; inversé, la définition.
    let inverse = false;
    const sens = el('button', { class: 'pill', 'aria-pressed': 'false', title: 'Montrer la définition et faire retrouver le terme' }, '⇄ Sens inversé');
    sens.addEventListener('click', () => {
      inverse = !inverse;
      sens.classList.toggle('on', inverse);
      sens.setAttribute('aria-pressed', inverse ? 'true' : 'false');
    });
    const compte = el('span', { class: 'faint' });
    const majCompte = () => {
      const dues = duesDe(liste);
      compte.textContent = `${liste.cartes.length} carte(s)${dues ? ` · ${dues} à revoir` : ''}`;
      for (const b of etude.querySelectorAll('button[data-mode]')) b.disabled = !liste.cartes.length;
    };
    const etude = el('div', { class: 'row ls-etude' },
      MODES.map(([mode, libelle, aide]) => el('button', {
        class: mode === 'cartes' ? 'btn btn-primary' : 'btn', title: aide, 'data-mode': mode,
        onClick: () => { save('paquets'); navigate('revisions', `etude/${liste.id}/${mode}${inverse ? '/inverse' : ''}`); },
      }, libelle)),
      sens, el('span', { class: 'spacer' }), compte);

    // --- Le tableau ---------------------------------------------------------------
    //
    // Une ligne par carte, et toujours une ligne vide au bout : y écrire crée la
    // carte, sans bouton à cliquer. Entrée passe à la ligne suivante, Maj+Entrée
    // va à la ligne dans la cellule.
    const tableau = el('div', { class: 'ls-tableau' });

    const grandir = (champ) => { champ.style.height = 'auto'; champ.style.height = `${champ.scrollHeight + 2}px`; };

    function ligne(carte) {
      const rang = el('span', { class: 'ls-rang' });
      if (carte && !estSimple(carte)) {
        const inst = instancierCarte(carte);
        return el('div', { class: 'ls-ligne ls-avancee', 'data-id': carte.id }, rang,
          el('div', { class: 'ls-cellule' }, prose(inst.recto)),
          el('div', { class: 'ls-cellule muted' }, prose(inst.verso)),
          el('span', { class: 'tag', title: 'Carte élaborée : elle se modifie depuis les révisions' }, TYPES[carte.type].split(' ')[0]));
      }
      const terme = el('textarea', { class: 'ls-champ', rows: '1', placeholder: carte ? '' : 'Terme', spellcheck: 'false' });
      const definition = el('textarea', { class: 'ls-champ', rows: '1', placeholder: carte ? '' : 'Définition', spellcheck: 'false' });
      terme.value = carte?.recto || '';
      definition.value = carte?.verso || '';
      let liee = carte || null;
      const element = el('div', { class: `ls-ligne${carte ? '' : ' ls-nouvelle'}` }, rang,
        el('div', { class: 'ls-cellule' }, terme),
        el('div', { class: 'ls-cellule' }, definition));

      const retirer = el('button', {
        class: 'carte-bouton ls-retirer', title: 'Retirer cette carte', 'aria-label': 'Retirer cette carte',
        onClick: () => {
          if (!liee) return;
          liste.cartes = liste.cartes.filter((c) => c !== liee);
          element.remove();
          enregistrer();
          numeroter();
          majCompte();
        },
      }, icone('fermer', 14));
      element.append(retirer);

      const surFrappe = () => {
        grandir(terme);
        grandir(definition);
        if (!liee) {
          // Première frappe dans la ligne vide : elle devient une carte, et une
          // nouvelle ligne vide prend sa place au bout.
          if (!terme.value.trim() && !definition.value.trim()) return;
          liee = { id: uid('ca'), type: 'classique', recto: '', verso: '', reponse: '', parametres: '' };
          liste.cartes.push(liee);
          element.classList.remove('ls-nouvelle');
          terme.placeholder = '';
          definition.placeholder = '';
          tableau.append(ligne(null));
          numeroter();
          majCompte();
        }
        liee.recto = terme.value;
        liee.verso = definition.value;
        enregistrer();
      };
      terme.addEventListener('input', surFrappe);
      definition.addEventListener('input', surFrappe);

      const surTouche = (e) => {
        if (e.key !== 'Enter' || e.shiftKey || e.ctrlKey || e.altKey) return;
        e.preventDefault();
        if (e.target === terme) { definition.focus(); return; }
        element.nextElementSibling?.querySelector('textarea')?.focus();
      };
      terme.addEventListener('keydown', surTouche);
      definition.addEventListener('keydown', surTouche);
      // La hauteur ne se mesure qu'une fois la ligne dans la page.
      setTimeout(() => { grandir(terme); grandir(definition); }, 0);
      return element;
    }

    const numeroter = () => {
      [...tableau.querySelectorAll('.ls-ligne')].forEach((l, i) => {
        l.querySelector('.ls-rang').textContent = l.classList.contains('ls-nouvelle') ? '+' : String(i + 1);
      });
    };

    const peindreTableau = () => {
      clear(tableau);
      tableau.append(el('div', { class: 'ls-entete' }, el('span', {}), el('span', {}, 'Terme'), el('span', {}, 'Définition'), el('span', {})));
      for (const carte of liste.cartes) tableau.append(ligne(carte));
      tableau.append(ligne(null));
      numeroter();
      majCompte();
    };

    const exporter = async () => {
      const texte = exporterTexte(liste.cartes);
      if (!texte) return toast('Aucune carte simple à exporter.', 'warn');
      try {
        await navigator.clipboard.writeText(texte);
        return toast('Liste copiée — terme, tabulation, définition : Quizlet et les tableurs la relisent telle quelle.');
      } catch {
        // Presse-papiers refusé (page non sécurisée, autorisation) : un fichier.
        const lien = el('a', {
          href: URL.createObjectURL(new Blob([texte], { type: 'text/plain;charset=utf-8' })),
          download: `${liste.nom.replace(/[\\/:*?"<>|]/g, '-')}.txt`,
        });
        lien.click();
        return toast('Liste enregistrée dans un fichier texte.');
      }
    };

    ajouter(zone,
      el('div', { class: 'ls-tete' },
        el('button', { class: 'btn btn-ghost btn-icone', title: 'Toutes les listes', 'aria-label': 'Toutes les listes', onClick: () => navigate('listes') },
          el('span', { style: { transform: 'rotate(180deg)', display: 'grid' } }, icone('chevron', 18))),
        nom),
      description,
      etude,
      tableau,
      el('p', { class: 'faint', style: { marginTop: '10px' } },
        'Entrée passe à la cellule suivante, Maj+Entrée va à la ligne. Les $formules$ entre dollars sont rendues pendant l\'étude.'),
      el('div', { class: 'row', style: { marginTop: '14px' } },
        el('button', { class: 'btn btn-small', onClick: () => importer(liste) }, icone('importer', 14), 'Coller une liste'),
        el('button', { class: 'btn btn-small', onClick: exporter }, 'Copier la liste'),
        el('button', { class: 'btn btn-small', title: 'Cartes à trous, formules, manipulations', onClick: () => navigate('revisions', `paquet/${liste.id}`) }, 'Cartes élaborées…'),
        el('span', { class: 'spacer' }),
        el('button', {
          class: 'btn btn-small btn-danger',
          onClick: async () => {
            if (!await confirmDialog('Supprimer cette liste ?', `« ${liste.nom} » et ses ${liste.cartes.length} carte(s) seront supprimées.`, { danger: true })) return;
            clearTimeout(minuteur);
            S.data.paquets = toutes().filter((p) => p !== liste);
            save('paquets');
            navigate('listes');
          },
        }, 'Supprimer la liste')));

    peindreTableau();
    // Une liste neuve : on écrit tout de suite son nom, puis ses cartes.
    if (!liste.cartes.length) setTimeout(() => { nom.focus(); nom.select(); }, 40);
  }

  const voulue = param ? toutes().find((p) => p.id === param) : null;
  if (voulue) editer(voulue); else ensemble();
}
