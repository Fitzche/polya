// Documents : un éditeur visuel, façon traitement de texte.
//
// L'éditeur LaTeX sert à préparer un rendu pour Mathraining : on y écrit des
// balises et on regarde l'aperçu à côté. Ici c'est l'inverse — on écrit dans
// la page elle-même, la mise en forme se voit au moment où on la pose, et le
// document part en PDF tel qu'il est à l'écran. C'est l'outil pour une fiche
// de synthèse, un compte rendu, une lettre.
//
// La page est un `contenteditable` ; les commandes de mise en forme passent
// par `execCommand`, dépréciée mais toujours servie par Chromium, et seule à
// alimenter la pile d'annulation du navigateur (Ctrl+Z). Ce qui est enregistré
// passe toujours par `document-html.js`, qui n'admet qu'un jeu de balises
// restreint — voir ce fichier pour le pourquoi.

import { el, clear, toast, modal, confirmDialog, formatDate, uid } from '../ui.js';
import { S, save, api } from '../state.js';
import { icone } from '../icones.js';
import {
  nettoyer, serialiser, hydrater, htmlFormule, htmlTableau, texteDe, reduireImage,
  formuleTapee, htmlDepuisTexte,
} from '../components/document-html.js';
import { editerFormule } from '../components/formule-edition.js';

const STYLES = [
  ['p', 'Paragraphe'], ['h1', 'Titre 1'], ['h2', 'Titre 2'], ['h3', 'Titre 3'],
  ['blockquote', 'Citation'], ['pre', 'Code'],
];

const ajouter = (parent, ...enfants) => parent.append(...enfants.filter(Boolean));
const compterMots = (texte) => (texte.trim() ? texte.trim().split(/\s+/).length : 0);

export default function documents({ host, param, setCrumbs }) {
  setCrumbs([{ label: 'Documents' }]);
  host.classList.add('no-pad');

  if (!Array.isArray(S.data.documents)) S.data.documents = [];
  const tous = () => S.data.documents;
  let courant = tous().find((d) => d.id === param) || tous()[0] || null;

  const zone = el('div', { class: 'doc-wrap' });
  const liste = el('div', { class: 'doc-liste' });
  const centre = el('div', { class: 'doc-centre' });
  host.append(zone);

  function nouveau() {
    const d = { id: uid('doc'), titre: 'Nouveau document', html: '<p><br></p>', maj: new Date().toISOString() };
    tous().unshift(d);
    save('documents');
    courant = d;
    peindre();
  }

  function peindre() {
    clear(zone);
    if (!tous().length) {
      zone.classList.add('doc-vide');
      zone.append(el('div', { class: 'empty', style: { margin: '40px auto', maxWidth: '520px' } },
        el('div', { class: 'big' }, icone('document', 34)),
        el('h2', {}, 'Documents'),
        el('p', {}, 'Écris ici comme dans un traitement de texte : titres, listes, tableaux, images et '
          + 'formules se mettent en forme dans la page, et le document s\'exporte en PDF.'),
        el('button', { class: 'btn btn-primary', onClick: nouveau }, '+ Créer un document')));
      return;
    }
    zone.classList.remove('doc-vide');
    if (!courant || !tous().includes(courant)) courant = tous()[0];
    zone.append(liste, centre);
    peindreListe();
    peindreCentre();
  }

  function peindreListe() {
    clear(liste);
    liste.append(el('div', { class: 'row', style: { marginBottom: '10px' } },
      el('strong', {}, 'Mes documents'),
      el('span', { class: 'spacer' }),
      el('button', { class: 'btn btn-small btn-primary', title: 'Nouveau document', onClick: nouveau }, '+')));
    const tries = [...tous()].sort((a, b) => String(b.maj || '').localeCompare(String(a.maj || '')));
    for (const d of tries) {
      liste.append(el('div', {
        class: `list-item doc-entree${d === courant ? ' actif' : ''}`,
        onClick: () => { if (d !== courant) { enregistrerMaintenant(); courant = d; peindreListe(); peindreCentre(); } },
      },
      el('div', { class: 'grow' },
        el('div', { class: 'title' }, d.titre || 'Sans titre'),
        el('div', { class: 'faint' }, formatDate(d.maj)))));
    }
  }

  // Écriture en attente du document ouvert : posée par `peindreCentre`, soldée
  // avant de changer de document.
  let enregistrerMaintenant = () => {};

  function peindreCentre() {
    enregistrerMaintenant();
    clear(centre);
    const doc = courant;

    const page = el('div', {
      class: 'doc-page prose', contenteditable: 'true', spellcheck: 'true',
      'data-vide': 'Commence à écrire…',
    });
    page.innerHTML = nettoyer(doc.html) || '<p><br></p>';
    hydrater(page);
    try { document.execCommand('defaultParagraphSeparator', false, 'p'); } catch { /* ancien moteur */ }

    const etat = el('div', { class: 'doc-etat' });
    const titre = el('input', { type: 'text', class: 'doc-titre', value: doc.titre || '', placeholder: 'Titre du document' });

    // --- Enregistrement ---------------------------------------------------------
    //
    // Sérialiser le document relit tout son HTML, images comprises : on ne le
    // fait pas à chaque frappe, mais à la fin de la rafale.
    let minuteur = null;
    const ecrire = () => {
      minuteur = null;
      doc.html = serialiser(page);
      doc.maj = new Date().toISOString();
      save('documents');
      etat.textContent = `${compterMots(texteDe(doc.html))} mot(s) · enregistré`;
    };
    const apresEdition = () => {
      clearTimeout(minuteur);
      minuteur = setTimeout(ecrire, 350);
      etat.textContent = 'modifié…';
    };
    enregistrerMaintenant = () => { if (minuteur) { clearTimeout(minuteur); ecrire(); } };
    etat.textContent = `${compterMots(texteDe(doc.html))} mot(s)`;

    titre.addEventListener('input', () => {
      doc.titre = titre.value;
      doc.maj = new Date().toISOString();
      save('documents');
      const entree = liste.querySelector('.doc-entree.actif .title');
      if (entree) entree.textContent = titre.value || 'Sans titre';
      const option = [...choix.options].find((o) => o.value === doc.id);
      if (option) option.textContent = titre.value || 'Sans titre';
    });

    // --- Sélection ---------------------------------------------------------------------
    //
    // Ouvrir une fenêtre (formule, lien) ou dérouler la liste des styles fait
    // perdre la sélection de la page. On la garde donc de côté, et on la
    // rétablit avant chaque commande.
    let plage = null;
    const dansLaPage = (noeud) => !!noeud && page.contains(noeud);
    // Ce qu'on tape dans une formule en cours d'édition vit dans son propre
    // champ : ce n'est pas une sélection de la page, on ne la retient pas.
    const dansUneFormule = (noeud) => {
      const element = noeud && (noeud.nodeType === 1 ? noeud : noeud.parentElement);
      return !!element?.closest?.('.doc-edition');
    };
    const surSelection = () => {
      if (!page.isConnected) { document.removeEventListener('selectionchange', surSelection); return; }
      const s = window.getSelection();
      if (s.rangeCount && dansLaPage(s.anchorNode) && !dansUneFormule(s.anchorNode)) {
        plage = s.getRangeAt(0).cloneRange();
        majBarre();
      }
    };
    document.addEventListener('selectionchange', surSelection);
    const retablir = () => {
      page.focus();
      if (!plage) return;
      const s = window.getSelection();
      s.removeAllRanges();
      s.addRange(plage);
    };
    // --- Formules : écrire en LaTeX dans la page ---------------------------------------
    //
    // Taper `$` ouvre une formule à l'endroit du curseur, avec les outils de
    // l'éditeur LaTeX (voir `formule-edition.js`) ; le `$` suivant la referme.
    // Cliquer sur une formule la rouvre. Une seule formule s'édite à la fois.
    const dock = el('div', { class: 'doc-dock' });
    // Toucher au clavier de symboles ne doit pas faire perdre le focus au champ
    // de la formule : sinon le premier clic la refermerait.
    dock.addEventListener('mousedown', (e) => e.preventDefault(), true);
    let edition = null;

    const ouvrirFormule = (span) => {
      if (edition?.span === span) return;
      edition?.fin(null);
      edition = editerFormule(span, {
        dock,
        onChange: apresEdition,
        onFin: () => { edition = null; majBarre(); },
      });
    };
    // Une commande de la barre d'outils s'applique à la page : la formule en
    // cours est d'abord refermée, sinon elle viserait son champ de saisie.
    const refermerFormule = () => edition?.fin(null);

    // Insère du HTML à la place de la sélection de la page, et rend la dernière
    // formule insérée.
    //
    // `insertHTML` découpe proprement les paragraphes et nourrit le Ctrl+Z, mais
    // il malmène nos formules : un `span` non modifiable est sorti de son
    // paragraphe, un `span` ordinaire perd sa classe (mesuré dans Chromium). Les
    // formules passent donc sous forme de **marques de texte**, que le navigateur
    // insère sans broncher, puis on remplace chaque marque par la vraie formule.
    const MARQUE = '⁣';
    function insererAvecFormules(html) {
      const formules = [];
      const avecMarques = html.replace(/<span class="doc-formule"[^>]*><\/span>/g, (f) => {
        formules.push(f);
        return `${MARQUE}F${formules.length - 1}${MARQUE}`;
      });
      document.execCommand('insertHTML', false, avecMarques);
      if (!formules.length) return null;
      const marquees = [];
      const marcheur = document.createTreeWalker(page, NodeFilter.SHOW_TEXT);
      while (marcheur.nextNode()) if (marcheur.currentNode.data.includes(MARQUE)) marquees.push(marcheur.currentNode);
      const motif = new RegExp(`${MARQUE}F(\\d+)${MARQUE}`);
      let derniere = null;
      for (const noeud of marquees) {
        const morceaux = noeud.data.split(motif);
        const fragment = document.createDocumentFragment();
        morceaux.forEach((m, i) => {
          if (i % 2 === 0) { if (m) fragment.append(m); return; }
          const gabarit = document.createElement('template');
          gabarit.innerHTML = formules[Number(m)];
          derniere = gabarit.content.firstChild;
          fragment.append(derniere);
        });
        noeud.replaceWith(fragment);
      }
      hydrater(page);
      return derniere;
    }

    // Pose le curseur juste après une formule qu'on vient d'insérer.
    const curseurApres = (noeud) => {
      if (!noeud?.isConnected) return;
      const r = document.createRange();
      r.setStartAfter(noeud);
      r.collapse(true);
      const s = window.getSelection();
      s.removeAllRanges();
      s.addRange(r);
    };

    /** Insère une formule vide (ou faite de la sélection) et l'ouvre. */
    function nouvelleFormule() {
      refermerFormule();
      const choisi = plage && !plage.collapsed ? plage.toString().trim() : '';
      retablir();
      const span = insererAvecFormules(htmlFormule(choisi));
      if (span) ouvrirFormule(span);
    }

    const commande = (nom, valeur = null) => {
      refermerFormule();
      retablir();
      document.execCommand(nom, false, valeur);
      apresEdition();
      majBarre();
    };
    const inserer = (html) => {
      refermerFormule();
      retablir();
      const derniere = insererAvecFormules(html);
      if (derniere) curseurApres(derniere.nextSibling || derniere);
      apresEdition();
    };

    page.addEventListener('click', (e) => {
      const formule = e.target.closest?.('.doc-formule');
      if (formule && page.contains(formule) && !formule.classList.contains('doc-edition')) ouvrirFormule(formule);
    });

    // `$` dans la page : une formule s'ouvre. `beforeinput` et non `keydown` :
    // c'est le seul évènement que les claviers de téléphone signalent fiablement.
    page.addEventListener('beforeinput', (e) => {
      if (e.target !== page || e.inputType !== 'insertText' || e.data !== '$') return;
      e.preventDefault();
      const s = window.getSelection();
      const n = s.anchorNode;
      const o = s.anchorOffset;
      // `\$` : un dollar ordinaire, comme dans l'éditeur LaTeX.
      if (s.isCollapsed && n?.nodeType === 3 && o > 0 && n.data[o - 1] === '\\') {
        const r = document.createRange();
        r.setStart(n, o - 1);
        r.setEnd(n, o);
        s.removeAllRanges();
        s.addRange(r);
        document.execCommand('insertText', false, '$');
        return;
      }
      if (s.rangeCount) plage = s.getRangeAt(0).cloneRange();
      nouvelleFormule();
    });

    // Rattrapage : quand le `$` n'a pas pu être intercepté (saisie prédictive
    // d'un téléphone), il arrive comme du texte. Une formule refermée à la
    // frappe — `$x^2$` — est alors convertie sur place.
    page.addEventListener('input', (e) => {
      if (e.target !== page || edition) return;
      const s = window.getSelection();
      if (!s.isCollapsed || s.anchorNode?.nodeType !== 3) return;
      const n = s.anchorNode;
      const tapee = formuleTapee(n.data.slice(0, s.anchorOffset));
      if (!tapee) return;
      const r = document.createRange();
      r.setStart(n, tapee.debut);
      r.setEnd(n, s.anchorOffset);
      s.removeAllRanges();
      s.addRange(r);
      const formule = insererAvecFormules(`${htmlFormule(tapee.tex, tapee.bloc)}&nbsp;`);
      curseurApres(formule?.nextSibling || formule);
    });

    // --- Liens, images, tableaux -----------------------------------------------------------------

    function saisirLien() {
      const adresse = el('input', { type: 'url', placeholder: 'https://…' });
      modal('Insérer un lien', el('label', { class: 'field' }, el('span', {}, 'Adresse'), adresse), {
        actions: [{ label: 'Annuler' }, {
          label: 'Insérer', class: 'btn-primary',
          onClick: () => {
            const url = adresse.value.trim();
            if (!/^(https?:\/\/|mailto:)/i.test(url)) { toast('L\'adresse doit commencer par http://, https:// ou mailto:', 'warn'); return true; }
            const texte = plage && !plage.collapsed ? null : url;
            if (texte) inserer(`<a href="${url.replace(/"/g, '%22')}">${url.replace(/[&<>]/g, '')}</a>`);
            else commande('createLink', url);
            return false;
          },
        }],
        onClose: () => page.focus(),
      });
      setTimeout(() => adresse.focus(), 40);
    }

    async function insererImage(fichier) {
      try {
        const { src, largeur } = await reduireImage(fichier);
        inserer(`<img src="${src}" alt="" width="${Math.min(largeur, 640)}">`);
      } catch (err) {
        toast(`Image refusée : ${err.message}`, 'warn');
      }
    }

    function choisirImage() {
      const champ = el('input', { type: 'file', accept: 'image/png,image/jpeg,image/gif,image/webp' });
      champ.addEventListener('change', () => { if (champ.files[0]) insererImage(champ.files[0]); });
      champ.click();
    }

    const celluleCourante = () => {
      const noeud = plage?.startContainer;
      const element = noeud && (noeud.nodeType === 1 ? noeud : noeud.parentElement);
      const cellule = element?.closest?.('td, th');
      return cellule && page.contains(cellule) ? cellule : null;
    };

    function tableau(action) {
      const cellule = celluleCourante();
      if (!cellule) return;
      const rangee = cellule.parentElement;
      const table = rangee.closest('table');
      const colonne = [...rangee.children].indexOf(cellule);
      const vide = (balise) => { const c = document.createElement(balise); c.append(document.createElement('br')); return c; };
      if (action === 'ligne+') {
        const nouvelle = document.createElement('tr');
        for (let k = 0; k < rangee.children.length; k += 1) nouvelle.append(vide('td'));
        rangee.after(nouvelle);
      } else if (action === 'colonne+') {
        for (const r of table.querySelectorAll('tr')) {
          const repere = r.children[colonne];
          if (repere) repere.after(vide(repere.tagName.toLowerCase()));
        }
      } else if (action === 'ligne-') {
        if (table.querySelectorAll('tr').length <= 1) table.remove(); else rangee.remove();
      } else if (action === 'colonne-') {
        if (rangee.children.length <= 1) table.remove();
        else for (const r of table.querySelectorAll('tr')) r.children[colonne]?.remove();
      }
      apresEdition();
      majBarre();
    }

    // --- Barre d'outils ----------------------------------------------------------------------------------
    //
    // `mousedown` + `preventDefault` et non `click` : un clic prendrait le focus
    // à la page, et la sélection à mettre en forme disparaîtrait avant la commande.
    const outil = (contenu, titreOutil, agir, { etatCommande = null, classe = '' } = {}) => {
      const bouton = el('button', {
        class: `doc-outil ${classe}`.trim(), title: titreOutil, type: 'button', 'aria-label': titreOutil,
        onMousedown: (e) => { e.preventDefault(); agir(); },
      }, contenu);
      if (etatCommande) bouton.dataset.etat = etatCommande;
      return bouton;
    };
    const separateur = () => el('span', { class: 'doc-sep' });

    const style = el('select', { class: 'doc-style', title: 'Style du paragraphe' },
      STYLES.map(([valeur, libelle]) => el('option', { value: valeur }, libelle)));
    style.addEventListener('change', () => commande('formatBlock', `<${style.value}>`));

    const outilsTableau = el('span', { class: 'doc-outils-tableau', hidden: true },
      separateur(),
      outil('+ ligne', 'Ajouter une ligne sous celle-ci', () => tableau('ligne+')),
      outil('+ colonne', 'Ajouter une colonne à droite', () => tableau('colonne+')),
      outil('− ligne', 'Supprimer cette ligne', () => tableau('ligne-')),
      outil('− colonne', 'Supprimer cette colonne', () => tableau('colonne-')));

    const barre = el('div', { class: 'doc-barre' },
      style,
      separateur(),
      outil(el('b', {}, 'G'), 'Gras (Ctrl+B)', () => commande('bold'), { etatCommande: 'bold' }),
      outil(el('i', {}, 'I'), 'Italique (Ctrl+I)', () => commande('italic'), { etatCommande: 'italic' }),
      outil(el('u', {}, 'S'), 'Souligné (Ctrl+U)', () => commande('underline'), { etatCommande: 'underline' }),
      outil(el('s', {}, 'B'), 'Barré', () => commande('strikeThrough'), { etatCommande: 'strikeThrough' }),
      separateur(),
      outil('• Liste', 'Liste à puces', () => commande('insertUnorderedList'), { etatCommande: 'insertUnorderedList' }),
      outil('1. Liste', 'Liste numérotée', () => commande('insertOrderedList'), { etatCommande: 'insertOrderedList' }),
      separateur(),
      outil('⟸', 'Aligner à gauche', () => commande('justifyLeft'), { etatCommande: 'justifyLeft' }),
      outil('⟺', 'Centrer', () => commande('justifyCenter'), { etatCommande: 'justifyCenter' }),
      outil('⟹', 'Aligner à droite', () => commande('justifyRight'), { etatCommande: 'justifyRight' }),
      separateur(),
      outil('∑ Formule', 'Insérer une formule — ou tape simplement $ (Ctrl+M)', () => nouvelleFormule(), { classe: 'doc-outil-fort' }),
      outil('Tableau', 'Insérer un tableau', () => inserer(htmlTableau(3, 3))),
      outil('Image', 'Insérer une image (ou colle-la dans la page)', choisirImage),
      outil('Lien', 'Insérer un lien', saisirLien),
      outil('—', 'Ligne de séparation', () => commande('insertHorizontalRule')),
      outilsTableau,
      separateur(),
      outil('↶', 'Annuler (Ctrl+Z)', () => commande('undo')),
      outil('↷', 'Rétablir (Ctrl+Y)', () => commande('redo')));

    function majBarre() {
      for (const bouton of barre.querySelectorAll('[data-etat]')) {
        let actif = false;
        try { actif = document.queryCommandState(bouton.dataset.etat); } catch { actif = false; }
        bouton.setAttribute('aria-pressed', actif ? 'true' : 'false');
      }
      let bloc = 'p';
      try { bloc = String(document.queryCommandValue('formatBlock') || 'p').toLowerCase().replace(/[<>]/g, ''); } catch { bloc = 'p'; }
      style.value = STYLES.some(([v]) => v === bloc) ? bloc : 'p';
      outilsTableau.hidden = !celluleCourante();
    }

    // --- Frappe, collage, dépôt -----------------------------------------------------------------------------

    page.addEventListener('input', apresEdition);

    page.addEventListener('keydown', (e) => {
      // Les touches tapées dans une formule sont à elle : Tab y sort d'un
      // groupe, et ne doit pas passer à la cellule suivante du tableau.
      if (e.target !== page) return;
      if (e.ctrlKey && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'm') {
        e.preventDefault();
        nouvelleFormule();
        return;
      }
      // Dans un tableau, Tab passe à la cellule suivante — et en crée une ligne
      // au bout — au lieu de quitter la page.
      if (e.key === 'Tab' && !e.ctrlKey && !e.altKey) {
        const cellule = celluleCourante();
        if (!cellule) return;
        e.preventDefault();
        const cellules = [...cellule.closest('table').querySelectorAll('td, th')];
        let cible = cellules[cellules.indexOf(cellule) + (e.shiftKey ? -1 : 1)];
        if (!cible && !e.shiftKey) {
          tableau('ligne+');
          cible = cellule.parentElement.nextElementSibling?.firstElementChild;
        }
        if (!cible) return;
        const s = window.getSelection();
        const r = document.createRange();
        r.selectNodeContents(cible);
        s.removeAllRanges();
        s.addRange(r);
      }
    });

    page.addEventListener('paste', (e) => {
      // Un collage dans le champ d'une formule reste du LaTeX brut.
      if (e.target !== page && e.target.closest?.('.doc-edition')) return;
      const presse = e.clipboardData;
      if (!presse) return;
      const image = [...presse.files].find((f) => f.type.startsWith('image/'));
      if (image) { e.preventDefault(); insererImage(image); return; }
      // Un texte écrit en LaTeX — un rendu copié depuis l'éditeur, par exemple —
      // arrive avec ses formules rendues.
      const avecFormules = htmlDepuisTexte(presse.getData('text/plain'));
      if (avecFormules) { e.preventDefault(); inserer(avecFormules); return; }
      const html = presse.getData('text/html');
      if (!html) return; // texte brut : le navigateur s'en charge très bien
      e.preventDefault();
      inserer(nettoyer(html));
    });
    page.addEventListener('drop', (e) => {
      if (e.target !== page && e.target.closest?.('.doc-edition')) return;
      const image = [...(e.dataTransfer?.files || [])].find((f) => f.type.startsWith('image/'));
      if (!image) return;
      e.preventDefault();
      insererImage(image);
    });

    // --- Actions sur le document -------------------------------------------------------------------------------

    const choix = el('select', { class: 'doc-choix', title: 'Changer de document' },
      tous().map((d) => el('option', { value: d.id, selected: d === doc || null }, d.titre || 'Sans titre')));
    choix.addEventListener('change', () => {
      enregistrerMaintenant();
      courant = tous().find((d) => d.id === choix.value) || courant;
      peindreListe();
      peindreCentre();
    });

    const entete = el('div', { class: 'doc-entete' },
      choix,
      el('button', { class: 'btn btn-small doc-nouveau', title: 'Nouveau document', onClick: nouveau }, '+'),
      titre,
      el('button', {
        class: 'btn btn-small',
        title: 'Exporter le document en PDF',
        onClick: async (e) => {
          const bouton = e.currentTarget;
          // Une formule en cours d'édition partirait dans le PDF avec son champ.
          refermerFormule();
          enregistrerMaintenant();
          bouton.disabled = true;
          try {
            const r = await api.app.renduPdf({ titre: doc.titre, corps: page.innerHTML });
            if (r?.ok) toast(r.message || 'PDF enregistré.');
            else if (r?.erreur) toast(`Export impossible : ${r.erreur}`, 'warn', 6000);
          } finally {
            bouton.disabled = false;
          }
        },
      }, '⇩ PDF'),
      el('button', {
        class: 'btn btn-small btn-danger',
        onClick: async () => {
          if (!await confirmDialog('Supprimer ce document ?', `« ${doc.titre || 'Sans titre'} » sera définitivement supprimé.`, { danger: true })) return;
          clearTimeout(minuteur);
          minuteur = null;
          S.data.documents = tous().filter((d) => d !== doc);
          save('documents');
          courant = tous()[0] || null;
          peindre();
        },
      }, 'Supprimer'));

    ajouter(centre, entete, barre, el('div', { class: 'doc-defile' }, page), dock, etat);
    majBarre();
  }

  peindre();
}
