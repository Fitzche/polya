// Carnet : un bloc-notes à onglets, en texte brut.
//
// L'application avait déjà trois endroits où écrire — les notes d'une notion,
// le mur, l'éditeur LaTeX — et chacun suppose qu'on sait déjà où ranger ce
// qu'on écrit. Le carnet est l'endroit d'avant : on l'ouvre, on tape, on trie
// plus tard. D'où ses choix : aucun aperçu, aucune mise en forme, une police à
// chasse fixe, des onglets, et rien à enregistrer — tout est gardé au fil de
// la frappe.
//
// Il vit à deux endroits : comme écran de l'application, et dans une petite
// fenêtre à part qu'un raccourci global fait surgir même quand Polya est
// réduit (voir `ouvrirCarnet` dans `src/main/main.js`). Les deux travaillent
// sur les mêmes notes ; quand l'une écrit, l'autre est prévenue et se remet à
// jour (`donnees:carnet`).

import { el, clear, toast, modal, uid } from '../ui.js';
import { S, save, api, subscribe } from '../state.js';
import { icone } from '../icones.js';
import { barreRecherche } from '../components/recherche-texte.js';
import { remplacerSelection } from '../components/latex.js';
import { deplacerLignes } from '../components/navigation-editeur.js';
import {
  ligneColonne, compter, indenter, desindenter, dupliquerLignes,
  titreDe, normaliser, fermer, rouvrir, voisin,
} from '../components/carnet-texte.js';

// `append` natif écrit « null » pour un argument nul : les éléments facultatifs
// (corbeille vide, fenêtre détachée absente) passent donc par ce filtre.
const ajouter = (parent, ...enfants) => parent.append(...enfants.filter(Boolean));

/** Vrai dans la fenêtre détachée, qui ne montre que le carnet. */
export const FENETRE_CARNET = new URLSearchParams(location.search).get('fenetre') === 'carnet';

export default function carnet({ host, setCrumbs }) {
  setCrumbs([{ label: 'Carnet' }]);
  host.classList.add('no-pad');

  const outils = { id: () => uid('on') };
  S.data.carnet = normaliser(S.data.carnet, outils);
  const etat = () => S.data.carnet;
  const actif = () => etat().onglets.find((o) => o.id === etat().actif);

  const barreOnglets = el('div', { class: 'cn-onglets', role: 'tablist' });
  const marge = el('pre', { class: 'cn-marge', 'aria-hidden': 'true' });
  const champ = el('textarea', {
    class: 'cn-champ', spellcheck: 'false', autocapitalize: 'off', autocomplete: 'off',
    placeholder: 'Note ce que tu veux. Rien à enregistrer : tout est gardé au fil de la frappe.',
  });
  const pied = el('div', { class: 'cn-etat' });
  const recherche = barreRecherche(champ);
  const corps = el('div', { class: 'cn-corps' }, marge, champ);
  const zone = el('div', { class: 'cn-wrap' }, barreOnglets, recherche.element, corps, pied);
  host.append(zone);

  // --- Enregistrement -------------------------------------------------------------

  let minuteur = null;
  const enregistrer = (tout_de_suite = false) => {
    clearTimeout(minuteur);
    if (tout_de_suite) { minuteur = null; save('carnet'); return; }
    minuteur = setTimeout(() => { minuteur = null; save('carnet'); }, 400);
  };

  // --- Réglages d'affichage ---------------------------------------------------------
  //
  // Le retour à la ligne est coupé par défaut, comme dans un éditeur de code,
  // sauf sur un écran étroit où une ligne longue obligerait à faire défiler
  // de côté à chaque phrase. Avec le retour actif, les numéros de ligne sont
  // masqués : ils ne tomberaient plus en face des bonnes lignes.
  const retourActif = () => etat().reglages.retour ?? window.matchMedia('(max-width: 820px)').matches;

  function appliquerReglages() {
    const retour = retourActif();
    corps.classList.toggle('cn-retour', retour);
    corps.style.setProperty('--cn-taille', `${etat().reglages.taille}px`);
    numeroter(true);
  }

  // --- Numéros de ligne ---------------------------------------------------------------

  let lignesAffichees = -1;
  function numeroter(force = false) {
    const { lignes } = compter(champ.value);
    if (!force && lignes === lignesAffichees) return;
    lignesAffichees = lignes;
    let texte = '';
    for (let n = 1; n <= lignes; n += 1) texte += `${n}\n`;
    marge.textContent = texte;
    marge.scrollTop = champ.scrollTop;
  }
  champ.addEventListener('scroll', () => { marge.scrollTop = champ.scrollTop; });

  // --- Barre d'état -----------------------------------------------------------------------

  function peindrePied() {
    const { ligne, colonne } = ligneColonne(champ.value, champ.selectionStart);
    const { lignes, mots, caracteres } = compter(champ.value);
    const selection = champ.selectionEnd - champ.selectionStart;
    const taille = etat().reglages.taille;
    clear(pied);
    ajouter(pied,
      el('span', { class: 'cn-position' }, `Ln ${ligne}, Col ${colonne}`),
      selection ? el('span', {}, `${selection} sélectionné(s)`) : null,
      el('span', { class: 'cn-comptes' }, `${lignes} ligne(s) · ${mots} mot(s) · ${caracteres} car.`),
      el('span', { class: 'spacer' }),
      el('button', {
        class: 'cn-bascule', 'aria-pressed': retourActif() ? 'true' : 'false',
        title: 'Retour à la ligne automatique',
        onClick: () => { etat().reglages.retour = !retourActif(); enregistrer(); appliquerReglages(); peindrePied(); },
      }, 'Retour à la ligne'),
      el('button', {
        class: 'cn-bascule', title: 'Réduire le texte',
        onClick: () => { etat().reglages.taille = Math.max(10, taille - 1); enregistrer(); appliquerReglages(); peindrePied(); },
      }, 'A−'),
      el('button', {
        class: 'cn-bascule', title: 'Agrandir le texte',
        onClick: () => { etat().reglages.taille = Math.min(26, taille + 1); enregistrer(); appliquerReglages(); peindrePied(); },
      }, 'A+'));
  }

  // --- Onglets --------------------------------------------------------------------------------

  function ouvrirOnglet(id) {
    if (id === etat().actif) return;
    etat().actif = id;
    enregistrer();
    peindre();
  }

  function nouvelOnglet(texte = '', titre = '') {
    const onglet = { id: uid('on'), titre, texte, maj: new Date().toISOString() };
    etat().onglets.push(onglet);
    etat().actif = onglet.id;
    enregistrer();
    peindre();
  }

  function fermerOnglet(id) {
    const ferme = etat().onglets.find((o) => o.id === id);
    S.data.carnet = fermer(etat(), id, outils);
    enregistrer(true);
    peindre();
    if (ferme && ferme.texte.trim()) toast(`« ${titreDe(ferme)} » fermé — Ctrl+Maj+T pour le rouvrir.`);
  }

  function rouvrirOnglet(id = null) {
    if (!etat().fermes.length) return toast('Aucun onglet fermé à rouvrir.');
    S.data.carnet = rouvrir(etat(), id);
    enregistrer(true);
    return peindre();
  }

  function renommer(onglet) {
    const saisie = el('input', { type: 'text', value: onglet.titre || '', placeholder: titreDe(onglet) });
    const valider = () => { onglet.titre = saisie.value.trim(); enregistrer(); peindreOnglets(); };
    const fenetre = modal('Renommer l\'onglet', el('div', {},
      el('label', { class: 'field' }, el('span', {}, 'Titre — laisser vide pour reprendre la première ligne'), saisie)), {
      actions: [{ label: 'Annuler' }, { label: 'Renommer', class: 'btn-primary', onClick: valider }],
      onClose: () => champ.focus(),
    });
    saisie.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); valider(); fenetre.close(); } });
    setTimeout(() => saisie.select(), 40);
  }

  // Ce qu'on a fermé reste là : la corbeille se vide seule, par le bas, au-delà
  // de douze onglets.
  function montrerCorbeille() {
    const liste = el('div', {});
    for (const o of etat().fermes) {
      liste.append(el('div', { class: 'list-item' },
        el('div', { class: 'grow' },
          el('div', { class: 'title' }, titreDe(o)),
          el('div', { class: 'faint' }, `${o.texte.length} caractère(s)`)),
        el('button', {
          class: 'btn btn-small btn-primary',
          onClick: () => { rouvrirOnglet(o.id); return false; },
        }, 'Rouvrir')));
    }
    modal('Onglets fermés', liste, { actions: [{ label: 'Fermer' }], onClose: () => champ.focus() });
  }

  // --- Fichiers texte ---------------------------------------------------------------------------

  function exporter() {
    const onglet = actif();
    const lien = el('a', {
      href: URL.createObjectURL(new Blob([onglet.texte], { type: 'text/plain;charset=utf-8' })),
      download: `${titreDe(onglet, 'note').replace(/[\\/:*?"<>|…]/g, '-')}.txt`,
    });
    lien.click();
    setTimeout(() => URL.revokeObjectURL(lien.href), 4000);
  }

  function importer() {
    const choix = el('input', { type: 'file', accept: '.txt,.md,.tex,.csv,.json,.py,text/*', multiple: true });
    choix.addEventListener('change', async () => {
      for (const fichier of choix.files) {
        // Un fichier de plusieurs mégaoctets n'est pas une note : il figerait
        // la zone de saisie et alourdirait chaque synchronisation.
        if (fichier.size > 2_000_000) { toast(`« ${fichier.name} » dépasse 2 Mo : laissé de côté.`, 'warn'); continue; }
        nouvelOnglet((await fichier.text()).replace(/\r\n?/g, '\n'), fichier.name.replace(/\.[^.]+$/, ''));
      }
    });
    choix.click();
  }

  function peindreOnglets() {
    clear(barreOnglets);
    for (const o of etat().onglets) {
      const estActif = o.id === etat().actif;
      barreOnglets.append(el('div', {
        class: `cn-onglet${estActif ? ' actif' : ''}`, role: 'tab', 'aria-selected': estActif ? 'true' : 'false',
        title: `${titreDe(o)} — double-clic pour renommer`,
        onClick: () => ouvrirOnglet(o.id),
        onDblclick: () => renommer(o),
        // Clic du milieu : fermer, comme dans tout éditeur à onglets.
        onAuxclick: (e) => { if (e.button === 1) { e.preventDefault(); fermerOnglet(o.id); } },
      },
      el('span', { class: 'cn-onglet-titre' }, titreDe(o)),
      el('button', {
        class: 'cn-fermer', title: 'Fermer l\'onglet (Ctrl+W)', 'aria-label': `Fermer ${titreDe(o)}`,
        onClick: (e) => { e.stopPropagation(); fermerOnglet(o.id); },
      }, icone('fermer', 12))));
    }
    ajouter(barreOnglets,
      el('button', { class: 'cn-action', title: 'Nouvel onglet (Ctrl+N)', onClick: () => nouvelOnglet() }, icone('plus', 16)),
      el('span', { class: 'spacer' }),
      el('button', { class: 'cn-action', title: 'Rechercher (Ctrl+F) · Remplacer (Ctrl+H)', onClick: () => recherche.ouvrir({ remplacer: false }) }, icone('recherche', 16)),
      el('button', { class: 'cn-action', title: 'Ouvrir un fichier texte dans un nouvel onglet', onClick: importer }, icone('ressources', 16)),
      el('button', { class: 'cn-action cn-exporter', title: 'Enregistrer cet onglet dans un fichier .txt', onClick: exporter }, icone('importer', 16)),
      etat().fermes.length
        ? el('button', { class: 'cn-action', title: `Onglets fermés (${etat().fermes.length})`, onClick: montrerCorbeille }, icone('corbeille', 16))
        : null,
      // La fenêtre à part n'existe que sur l'ordinateur, et ne se propose pas
      // depuis elle-même.
      api.carnet?.detacher && !FENETRE_CARNET
        ? el('button', {
          class: 'cn-action', title: 'Ouvrir le carnet dans sa propre fenêtre',
          onClick: () => api.carnet.detacher(),
        }, icone('detacher', 16))
        : null);
    barreOnglets.querySelector('.cn-onglet.actif')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  function peindre() {
    peindreOnglets();
    const onglet = actif();
    if (champ.value !== onglet.texte) {
      champ.value = onglet.texte;
      champ.setSelectionRange(0, 0);
      champ.scrollTop = 0;
    }
    appliquerReglages();
    peindrePied();
  }

  // --- Frappe --------------------------------------------------------------------------------------

  champ.addEventListener('input', () => {
    const onglet = actif();
    const titreAvant = titreDe(onglet);
    onglet.texte = champ.value;
    onglet.maj = new Date().toISOString();
    enregistrer();
    numeroter();
    peindrePied();
    // Le titre d'un onglet sans nom suit sa première ligne.
    if (titreDe(onglet) !== titreAvant) peindreOnglets();
  });
  for (const evenement of ['keyup', 'click', 'select']) champ.addEventListener(evenement, peindrePied);

  const appliquer = (op) => {
    if (!op) return;
    remplacerSelection(champ, op.debut, op.fin, op.texte);
    champ.setSelectionRange(op.selection[0], op.selection[1]);
    peindrePied();
  };

  champ.addEventListener('keydown', (e) => {
    const { selectionStart: debut, selectionEnd: fin, value } = champ;
    if (e.key === 'Tab' && !e.ctrlKey && !e.altKey && !e.metaKey) {
      // Jamais de sortie du champ par Tab : c'est un éditeur de texte.
      e.preventDefault();
      if (e.shiftKey) appliquer(desindenter(value, debut, fin));
      else if (debut === fin) remplacerSelection(champ, debut, fin, '\t');
      else appliquer(indenter(value, debut, fin));
      return;
    }
    if (e.altKey && !e.ctrlKey && !e.metaKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault();
      appliquer(deplacerLignes(value, debut, fin, e.key === 'ArrowUp' ? -1 : 1));
      return;
    }
    if (e.ctrlKey && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'd') {
      e.preventDefault();
      appliquer(dupliquerLignes(value, debut, fin));
    }
  });

  // Raccourcis d'onglets. Sur la zone entière : ils doivent répondre aussi
  // depuis la barre de recherche.
  zone.addEventListener('keydown', (e) => {
    if (!e.ctrlKey || e.altKey || e.metaKey) return;
    const k = e.key.toLowerCase();
    if (k === 'f') { e.preventDefault(); recherche.ouvrir({ remplacer: false }); return; }
    if (k === 'h') { e.preventDefault(); recherche.ouvrir({ remplacer: true }); return; }
    if (k === 'n' && !e.shiftKey) { e.preventDefault(); nouvelOnglet(); champ.focus(); return; }
    if (k === 'w' && !e.shiftKey) { e.preventDefault(); fermerOnglet(etat().actif); champ.focus(); return; }
    if (k === 't' && e.shiftKey) { e.preventDefault(); rouvrirOnglet(); champ.focus(); return; }
    if (e.key === 'Tab') { e.preventDefault(); ouvrirOnglet(voisin(etat(), e.shiftKey ? -1 : 1)); champ.focus(); }
  });

  // --- L'autre fenêtre a écrit ------------------------------------------------------------------------
  //
  // On ne se met à jour que si l'on n'est pas en train d'écrire : la fenêtre
  // qui a le focus fait foi, et l'autre suit. L'abonnement se retire de
  // lui-même quand l'écran a quitté la page.
  const desabonner = subscribe((raison) => {
    if (!zone.isConnected) { desabonner(); return; }
    if (raison !== 'donnees:carnet') return;
    if (document.hasFocus() && document.activeElement === champ) return;
    S.data.carnet = normaliser(S.data.carnet, outils);
    peindre();
  });

  peindre();
  setTimeout(() => champ.focus(), 40);
}
