// Écrire une formule en LaTeX dans un document, comme dans l'éditeur LaTeX.
//
// Une formule d'un document est un `<span class="doc-formule" data-tex="…">`
// rendu par KaTeX. Pour l'écrire ou la reprendre, on la remplace sur place par
// un petit champ de saisie qui porte **tous les outils de l'éditeur LaTeX** :
// autocomplétion des commandes (`\fra` → `\frac{}{}`), parenthèses et
// accolades qui se ferment seules, accords clavier, clavier de symboles,
// Tab pour sortir d'un groupe, et un aperçu qui dit l'erreur de syntaxe.
//
// Le texte du champ est recopié dans `data-tex` à chaque frappe : la page peut
// donc être enregistrée à tout instant — `nettoyer()` ne garde que la source et
// jette le champ —, rien n'est perdu si l'on change d'écran en pleine saisie.
//
// On sort comme d'une formule `$…$` : en tapant le `$` qui la referme, ou par
// Entrée, Échap, une flèche au bord du champ, ou en cliquant ailleurs. Un `$`
// tapé dans un champ encore vide en fait une formule centrée, comme `$$`.

import { el, renderTeX, MACROS_POLYA } from '../ui.js';
import { S, save } from '../state.js';
import { icone } from '../icones.js';
import {
  autocompletionLatex, enveloppesLatex, accordsLatex, clavierLatex, remplacerSelection,
  APPELS, ACCORDS_DEFAUT,
} from './latex.js';
import { sautDelimiteur, erreurFormule } from './navigation-editeur.js';

const AIDE = 'Entrée ou $ pour valider · $ dans un champ vide : formule centrée';
const VIDE = '<span class="faint">Tape du LaTeX : x^2, \\frac{a}{b}, \\sqrt{x}, \\sum_{k=0}^{n}…</span>';

// Place le curseur de la page juste avant ou juste après la formule. Un élément
// non modifiable en bout de paragraphe n'offre aucune position où se poser :
// on lui donne alors une espace insécable à côté, comme le fait l'insertion.
function poserCurseur(span, cote) {
  const hote = span.closest('[contenteditable="true"]');
  if (!hote) return;
  hote.focus({ preventScroll: true });
  let voisin = cote === 'avant' ? span.previousSibling : span.nextSibling;
  let cree = false;
  if (!voisin || voisin.nodeType !== 3) {
    voisin = document.createTextNode('\u00a0');
    cree = true;
    if (cote === 'avant') span.before(voisin); else span.after(voisin);
  }
  const r = document.createRange();
  // Avant : au bout du texte qui pr\u00e9c\u00e8de. Apr\u00e8s : au d\u00e9but de celui qui suit \u2014
  // ou derri\u00e8re l'espace qu'on vient de poser, pour \u00e9crire \u00e0 sa suite.
  if (cote === 'avant') r.setStart(voisin, cree ? 0 : voisin.data.length);
  else r.setStart(voisin, cree ? 1 : 0);
  r.collapse(true);
  const s = window.getSelection();
  s.removeAllRanges();
  s.addRange(r);
}

/**
 * Ouvre l'édition d'une formule de la page.
 * @param {HTMLElement} span       le `span.doc-formule` à éditer (rendu ou neuf)
 * @param {object} o
 * @param {HTMLElement|null} o.dock  où poser le clavier de symboles, ou rien
 * @param {() => void} o.onChange    à chaque frappe (enregistrement différé)
 * @param {() => void} o.onFin       quand l'édition se referme
 * @returns {{ span, champ, fin(cote: 'avant'|'apres'|null): void }}
 */
export function editerFormule(span, { dock = null, onChange = () => {}, onFin = () => {} } = {}) {
  span.classList.add('doc-edition');
  span.setAttribute('contenteditable', 'false');
  span.textContent = '';

  const champ = el('textarea', {
    class: 'doc-tex', rows: '1', spellcheck: 'false', autocapitalize: 'off', autocomplete: 'off',
    'aria-label': 'Formule en LaTeX',
  });
  champ.value = span.dataset.tex || '';
  const apercu = el('div', { class: 'doc-tex-apercu' });
  const erreur = el('div', { class: 'doc-tex-erreur', hidden: true });
  const attente = el('span', { class: 'doc-tex-attente', hidden: true }, 'accord en cours…');
  const bascule = el('button', { type: 'button', class: 'doc-tex-bouton' });
  const retirer = el('button', { type: 'button', class: 'doc-tex-bouton', title: 'Retirer la formule', 'aria-label': 'Retirer la formule' }, icone('fermer', 12));
  const bulle = el('div', { class: 'doc-tex-bulle' },
    apercu, erreur,
    el('div', { class: 'doc-tex-pied' }, bascule, attente, el('span', { class: 'spacer' }), el('span', { class: 'faint doc-tex-aide' }, AIDE), retirer));
  span.append(champ, bulle);

  const estBloc = () => span.hasAttribute('data-bloc');

  function maj() {
    span.dataset.tex = champ.value;
    const bloc = estBloc();
    bascule.textContent = bloc ? '⇤ Centrée' : '↦ Dans le texte';
    bascule.title = bloc ? 'Remettre la formule dans la ligne de texte' : 'Centrer la formule sur sa propre ligne';
    // Le champ prend la taille de ce qu'il contient : une formule de trois
    // caractères n'a pas à ouvrir un trou de trente dans la phrase.
    // Dans la ligne, le champ ne revient jamais à la ligne : une formule coupée
    // en deux n'en montrerait que la fin. Les 20 px couvrent marges et bordure.
    const lignes = champ.value.split('\n');
    champ.rows = Math.min(8, lignes.length);
    champ.wrap = bloc ? 'soft' : 'off';
    champ.style.width = bloc ? '' : `calc(${Math.min(60, Math.max(4, ...lignes.map((l) => l.length + 1)))}ch + 20px)`;
    const tex = champ.value.trim();
    apercu.innerHTML = tex ? renderTeX(tex, bloc) : VIDE;
    const message = tex ? erreurFormule(tex, bloc, MACROS_POLYA) : null;
    erreur.hidden = !message;
    erreur.textContent = message ? `⚠ ${message}` : '';
  }

  // --- Les outils de l'éditeur LaTeX ---------------------------------------------
  //
  // L'ordre d'écoute compte : l'autocomplétion d'abord (Entrée et Tab y
  // choisissent une proposition quand sa liste est ouverte), puis nos touches de
  // sortie, puis les accords, et l'enveloppement en dernier — sinon le `$` de
  // fermeture serait doublé en `$$`, comme il l'est dans l'éditeur LaTeX.
  const nettoyages = [];
  nettoyages.push(autocompletionLatex(champ));

  let accordArme = false;
  let fini = false;
  let attenteBlur = null;

  function fin(cote = 'apres') {
    if (fini) return;
    fini = true;
    clearTimeout(attenteBlur);
    for (const n of nettoyages) { try { n?.(); } catch { /* déjà retiré */ } }
    clavier?.remove();
    const tex = champ.value.trim();
    span.classList.remove('doc-edition');
    if (!tex) {
      // Une formule laissée vide disparaît, et le curseur reste là où elle était.
      const hote = span.closest('[contenteditable="true"]');
      const r = document.createRange();
      r.setStartBefore(span);
      r.collapse(true);
      span.remove();
      if (cote && hote) {
        hote.focus({ preventScroll: true });
        const s = window.getSelection();
        s.removeAllRanges();
        s.addRange(r);
      }
    } else {
      span.dataset.tex = tex;
      span.innerHTML = renderTeX(tex, estBloc());
      if (cote) poserCurseur(span, cote);
    }
    onChange();
    onFin();
  }

  champ.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.isComposing || accordArme) return;
    const { selectionStart: debut, selectionEnd: finSel, value } = champ;
    const arreter = () => { e.preventDefault(); e.stopImmediatePropagation(); };
    const sansModif = !e.ctrlKey && !e.metaKey;

    if (e.key === '$' && sansModif) {
      arreter();
      // `\$` : un dollar dans la formule, pas sa fermeture.
      if (value[debut - 1] === '\\') { remplacerSelection(champ, debut, finSel, '$'); return; }
      if (!value.trim() && !estBloc()) { span.setAttribute('data-bloc', ''); maj(); onChange(); return; }
      fin('apres');
      return;
    }
    if (e.key === 'Enter' && !e.shiftKey && sansModif && !e.altKey) { arreter(); fin('apres'); return; }
    if (e.key === 'Escape') { arreter(); fin('apres'); return; }
    if (e.key === 'Backspace' && !value) { arreter(); fin('apres'); return; }
    if (e.key === 'ArrowRight' && !e.shiftKey && debut === finSel && debut === value.length) { arreter(); fin('apres'); return; }
    if (e.key === 'ArrowLeft' && !e.shiftKey && debut === finSel && debut === 0) { arreter(); fin('avant'); return; }
    if (e.key === 'Tab' && sansModif && !e.altKey) {
      // Comme dans l'éditeur LaTeX : Tab saute le prochain délimiteur fermant ;
      // s'il n'y en a plus, on sort de la formule.
      arreter();
      const cible = sautDelimiteur(value, e.shiftKey ? debut : finSel, e.shiftKey);
      if (cible !== null) champ.setSelectionRange(cible, cible);
      else if (!e.shiftKey) fin('apres');
    }
  });

  const lireAccords = () => ({
    appel: S.data.settings?.latexAppel || APPELS[0].id,
    table: S.data.settings?.latexAccords || ACCORDS_DEFAUT,
  });
  nettoyages.push(accordsLatex(champ, lireAccords, (arme) => { accordArme = arme; attente.hidden = !arme; }));
  nettoyages.push(enveloppesLatex(champ));

  champ.addEventListener('input', () => {
    // Un clavier de téléphone n'envoie pas toujours la touche `$` : elle arrive
    // ici, déjà écrite. On lui donne le même sens qu'au clavier.
    const pos = champ.selectionStart;
    if (champ.value[pos - 1] === '$' && champ.value[pos - 2] !== '\\') {
      const reste = champ.value.slice(0, pos - 1) + champ.value.slice(pos);
      champ.value = reste;
      if (!reste.trim() && !estBloc()) { span.setAttribute('data-bloc', ''); maj(); onChange(); return; }
      fin('apres');
      return;
    }
    maj();
    onChange();
  });

  // Cliquer ailleurs referme la formule. Pas tout de suite : choisir une
  // proposition de l'autocomplétion commence aussi par quitter le champ, puis
  // lui rend le focus — on ne referme que s'il ne l'a pas retrouvé.
  champ.addEventListener('blur', () => {
    clearTimeout(attenteBlur);
    attenteBlur = setTimeout(() => { if (document.activeElement !== champ) fin(null); }, 200);
  });
  champ.addEventListener('focus', () => clearTimeout(attenteBlur));

  bascule.addEventListener('mousedown', (e) => { e.preventDefault(); span.toggleAttribute('data-bloc'); maj(); onChange(); });
  retirer.addEventListener('mousedown', (e) => { e.preventDefault(); champ.value = ''; fin('apres'); });
  // Un clic dans l'aperçu ne doit ni refermer la formule ni toucher à la page.
  bulle.addEventListener('mousedown', (e) => { if (e.target === bulle || apercu.contains(e.target)) e.preventDefault(); });

  // Le clavier de symboles de l'éditeur LaTeX, le temps de l'édition. Son état
  // replié est le même réglage que là-bas.
  let clavier = null;
  if (dock) {
    clavier = clavierLatex(champ, {
      replie: S.data.settings?.latexClavierReplie || false,
      onReplier: (ferme) => { S.data.settings = { ...S.data.settings, latexClavierReplie: ferme }; save('settings'); },
    });
    dock.append(clavier);
  }

  maj();
  champ.focus();
  champ.setSelectionRange(champ.value.length, champ.value.length);
  return { span, champ, fin };
}
