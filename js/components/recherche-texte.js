// Rechercher / remplacer dans le champ de rédaction (Ctrl+F, Ctrl+H).
//
// La logique — occurrences, occurrence suivante, remplacement — est pure et
// testée sous Node. La barre en bas du fichier n'en est que l'habillage.
// Les remplacements passent par `execCommand('insertText')`, comme toutes les
// écritures de l'éditeur : c'est la seule qu'un Ctrl+Z sait défaire.

import { el } from '../ui.js';
import { remplacerSelection } from './latex.js';

// --- Logique -----------------------------------------------------------------

/**
 * Toutes les occurrences de `motif`, sous forme `{ debut, fin }`, dans l'ordre.
 * `casse` : respecter majuscules/minuscules ; `entier` : mot entier seulement.
 * Un motif vide ne trouve rien — sinon chaque position serait une occurrence.
 */
export function occurrences(texte, motif, { casse = false, entier = false } = {}) {
  if (!motif) return [];
  const t = casse ? texte : texte.toLowerCase();
  const m = casse ? motif : motif.toLowerCase();
  const estMot = (c) => c !== undefined && /[\p{L}\p{N}_]/u.test(c);
  const out = [];
  let i = t.indexOf(m);
  while (i >= 0) {
    const fin = i + m.length;
    if (!entier || (!estMot(texte[i - 1]) && !estMot(texte[fin]))) out.push({ debut: i, fin });
    // Les occurrences ne se chevauchent pas : « aa » dans « aaa » en donne une.
    i = t.indexOf(m, fin);
  }
  return out;
}

/**
 * Index de l'occurrence à atteindre depuis la position `pos` du curseur :
 * la première qui commence à `pos` ou après (en avant), la dernière qui se
 * termine avant `pos` (en arrière). On boucle aux extrémités, comme dans tout
 * éditeur. Renvoie -1 s'il n'y a rien.
 */
export function prochaine(occs, pos, arriere = false) {
  if (!occs.length) return -1;
  if (arriere) {
    for (let k = occs.length - 1; k >= 0; k -= 1) if (occs[k].fin <= pos) return k;
    return occs.length - 1;
  }
  for (let k = 0; k < occs.length; k += 1) if (occs[k].debut >= pos) return k;
  return 0;
}

/** Texte après remplacement de toutes les occurrences données. */
export function remplacerTout(texte, occs, remplacement) {
  let out = '';
  let pos = 0;
  for (const o of occs) {
    out += texte.slice(pos, o.debut) + remplacement;
    pos = o.fin;
  }
  return out + texte.slice(pos);
}

// --- Barre --------------------------------------------------------------------

/**
 * Construit la barre, cachée au départ. `onMarques(occs, courante)` est appelé
 * à chaque changement pour que l'éditeur surligne les occurrences.
 * Renvoie `{ element, ouvrir({ remplacer }), fermer, ouverte }`.
 */
export function barreRecherche(champ, { onMarques = () => {} } = {}) {
  const motif = el('input', { type: 'text', class: 'rt-motif', placeholder: 'Rechercher', spellcheck: 'false' });
  const remplacement = el('input', { type: 'text', class: 'rt-motif', placeholder: 'Remplacer par', spellcheck: 'false' });
  const compte = el('span', { class: 'rt-compte' }, '');
  const optCasse = el('button', { class: 'rt-opt', title: 'Respecter la casse', 'aria-pressed': 'false' }, 'Aa');
  const optEntier = el('button', { class: 'rt-opt', title: 'Mot entier', 'aria-pressed': 'false' }, '[ab]');

  let occs = [];
  let courante = -1;
  let ouverte = false;
  const options = () => ({
    casse: optCasse.getAttribute('aria-pressed') === 'true',
    entier: optEntier.getAttribute('aria-pressed') === 'true',
  });

  const montrer = () => {
    compte.textContent = !motif.value ? '' : occs.length ? `${courante + 1} / ${occs.length}` : 'aucune';
    compte.classList.toggle('vide', !!motif.value && !occs.length);
    onMarques(ouverte ? occs : [], courante);
  };

  // Sélectionne l'occurrence dans le champ pour qu'elle défile en vue, puis
  // rend le focus à la barre : on continue à taper sans avoir cliqué nulle part.
  const viser = (k) => {
    courante = k;
    if (k >= 0) {
      const o = occs[k];
      const actif = document.activeElement;
      champ.focus();
      champ.setSelectionRange(o.debut, o.fin);
      if (actif && actif !== champ) actif.focus();
    }
    montrer();
  };

  const recalculer = ({ depuis = champ.selectionStart, arriere = false } = {}) => {
    occs = occurrences(champ.value, motif.value, options());
    viser(prochaine(occs, depuis, arriere));
  };

  const suivante = () => {
    if (!occs.length) return recalculer();
    return viser((courante + 1) % occs.length);
  };
  const precedente = () => {
    if (!occs.length) return recalculer({ arriere: true });
    return viser((courante - 1 + occs.length) % occs.length);
  };

  const remplacerCourante = () => {
    if (courante < 0) return suivante();
    const o = occs[courante];
    remplacerSelection(champ, o.debut, o.fin, remplacement.value);
    // Le texte a bougé : on recalcule depuis la fin du remplacement, ce qui
    // vise naturellement l'occurrence suivante.
    recalculer({ depuis: o.debut + remplacement.value.length });
    if (document.activeElement === champ) remplacement.focus();
  };

  const remplacerToutes = () => {
    occs = occurrences(champ.value, motif.value, options());
    if (!occs.length) return montrer();
    const nb = occs.length;
    remplacerSelection(champ, 0, champ.value.length, remplacerTout(champ.value, occs, remplacement.value));
    recalculer({ depuis: 0 });
    compte.textContent = `${nb} remplacée(s)`;
    if (document.activeElement === champ) remplacement.focus();
  };

  const basculerOption = (bouton) => {
    bouton.setAttribute('aria-pressed', bouton.getAttribute('aria-pressed') === 'true' ? 'false' : 'true');
    recalculer();
    motif.focus();
  };
  optCasse.addEventListener('click', () => basculerOption(optCasse));
  optEntier.addEventListener('click', () => basculerOption(optEntier));

  const ligneRemplacer = el('div', { class: 'rt-ligne' },
    remplacement,
    el('button', { class: 'btn btn-small', onClick: remplacerCourante, title: 'Remplacer cette occurrence' }, 'Remplacer'),
    el('button', { class: 'btn btn-small', onClick: remplacerToutes, title: 'Remplacer toutes les occurrences' }, 'Tout'));

  const element = el('div', { class: 'rt-barre', hidden: true },
    el('div', { class: 'rt-ligne' },
      motif, compte, optCasse, optEntier,
      el('button', { class: 'btn btn-small', onClick: precedente, title: 'Précédente (Maj+Entrée)' }, '↑'),
      el('button', { class: 'btn btn-small', onClick: suivante, title: 'Suivante (Entrée)' }, '↓'),
      el('button', { class: 'btn btn-small', onClick: () => fermer(), title: 'Fermer (Échap)' }, '✕')),
    ligneRemplacer);

  function ouvrir({ remplacer = false } = {}) {
    ouverte = true;
    element.hidden = false;
    ligneRemplacer.hidden = !remplacer;
    // Une sélection dans le champ devient le motif : c'est ce qu'on cherche
    // neuf fois sur dix, et c'est ce que font tous les éditeurs.
    const sel = champ.value.slice(champ.selectionStart, champ.selectionEnd);
    if (sel && !sel.includes('\n')) motif.value = sel;
    recalculer({ depuis: champ.selectionStart });
    (remplacer && motif.value ? remplacement : motif).focus();
    motif.select();
  }

  function fermer() {
    ouverte = false;
    element.hidden = true;
    occs = [];
    courante = -1;
    montrer();
    champ.focus();
  }

  motif.addEventListener('input', () => recalculer());
  for (const entree of [motif, remplacement]) {
    entree.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); fermer(); return; }
      if (e.key === 'Enter') {
        e.preventDefault();
        if (entree === remplacement) remplacerCourante();
        else if (e.shiftKey) precedente();
        else suivante();
      }
    });
  }
  // Une frappe dans le champ invalide les positions : on recalcule sans
  // changer l'occurrence visée quand c'est possible.
  champ.addEventListener('input', () => {
    if (!ouverte) return;
    const avant = courante >= 0 ? occs[courante].debut : champ.selectionStart;
    occs = occurrences(champ.value, motif.value, options());
    courante = prochaine(occs, Math.min(avant, champ.selectionStart));
    montrer();
  });

  return { element, ouvrir, fermer, get ouverte() { return ouverte; } };
}
