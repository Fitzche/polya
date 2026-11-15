// Aide à la saisie LaTeX : dictionnaire de commandes, autocomplétion attachable
// à n'importe quel champ, et palette de symboles.
//
// La cible est le LaTeX accepté par Mathraining, c'est-à-dire du MathJax
// standard : $…$ en ligne, $$…$$ hors ligne, et les commandes usuelles de
// `amsmath`. On n'expose donc ni environnement de document, ni paquet, ni
// commande de mise en page — rien qui serait refusé une fois collé là-bas.

import { el } from '../ui.js';

// `insere` décrit ce qu'on écrit ; `|` marque la position finale du curseur.
export const COMMANDES = [
  // --- Structures
  { c: '\\frac', i: '\\frac{|}{}', d: 'fraction', g: 'structure' },
  { c: '\\dfrac', i: '\\dfrac{|}{}', d: 'fraction en grand', g: 'structure' },
  { c: '\\sqrt', i: '\\sqrt{|}', d: 'racine carrée', g: 'structure' },
  { c: '\\sqrt[n]', i: '\\sqrt[|]{}', d: 'racine n-ième', g: 'structure' },
  { c: '\\sum', i: '\\sum_{|}^{}', d: 'somme', g: 'structure' },
  { c: '\\prod', i: '\\prod_{|}^{}', d: 'produit', g: 'structure' },
  { c: '\\int', i: '\\int_{|}^{}', d: 'intégrale', g: 'structure' },
  { c: '\\lim', i: '\\lim_{| \\to }', d: 'limite', g: 'structure' },
  { c: '\\binom', i: '\\binom{|}{}', d: 'coefficient binomial', g: 'structure' },
  { c: '\\overline', i: '\\overline{|}', d: 'barre au-dessus', g: 'structure' },
  { c: '\\underbrace', i: '\\underbrace{|}_{}', d: 'accolade dessous', g: 'structure' },
  { c: '\\vec', i: '\\vec{|}', d: 'vecteur', g: 'structure' },
  { c: '\\widehat', i: '\\widehat{|}', d: 'chapeau large', g: 'structure' },
  { c: '\\mathrm', i: '\\mathrm{|}', d: 'romain (unités, d de dx)', g: 'structure' },
  { c: '\\text', i: '\\text{|}', d: 'texte dans une formule', g: 'structure' },
  { c: '\\left(', i: '\\left(|\\right)', d: 'parenthèses ajustées', g: 'structure' },
  { c: '\\left[', i: '\\left[|\\right]', d: 'crochets ajustés', g: 'structure' },
  { c: '\\left\\{', i: '\\left\\{|\\right\\}', d: 'accolades ajustées', g: 'structure' },
  { c: '\\left|', i: '\\left|,|\\right|', d: 'valeur absolue', g: 'structure' },

  // --- Environnements (acceptés par MathJax, donc par Mathraining)
  { c: '\\begin{cases}', i: '\\begin{cases}\n  | \\\\\n  \n\\end{cases}', d: 'système d\'équations', g: 'environnement' },
  { c: '\\begin{pmatrix}', i: '\\begin{pmatrix}\n  | & \\\\\n   & \n\\end{pmatrix}', d: 'matrice (parenthèses)', g: 'environnement' },
  { c: '\\begin{vmatrix}', i: '\\begin{vmatrix}\n  | & \\\\\n   & \n\\end{vmatrix}', d: 'déterminant', g: 'environnement' },
  { c: '\\begin{align}', i: '\\begin{align}\n  | &= \\\\\n   &= \n\\end{align}', d: 'calculs alignés sur le =', g: 'environnement' },
  { c: '\\begin{array}', i: '\\begin{array}{cc}\n  | & \\\\\n\\end{array}', d: 'tableau', g: 'environnement' },

  // --- Relations
  { c: '\\leqslant', i: '\\leqslant ', d: '⩽ (usage français)', g: 'relation' },
  { c: '\\geqslant', i: '\\geqslant ', d: '⩾ (usage français)', g: 'relation' },
  { c: '\\leq', i: '\\leq ', d: '≤', g: 'relation' },
  { c: '\\geq', i: '\\geq ', d: '≥', g: 'relation' },
  { c: '\\neq', i: '\\neq ', d: '≠', g: 'relation' },
  { c: '\\equiv', i: '\\equiv ', d: '≡ (congruence)', g: 'relation' },
  { c: '\\approx', i: '\\approx ', d: '≈', g: 'relation' },
  { c: '\\sim', i: '\\sim ', d: '∼ (équivalent)', g: 'relation' },
  { c: '\\propto', i: '\\propto ', d: '∝', g: 'relation' },
  { c: '\\mid', i: '\\mid ', d: '| (divise)', g: 'relation' },
  { c: '\\nmid', i: '\\nmid ', d: '∤ (ne divise pas)', g: 'relation' },

  // --- Logique et ensembles
  { c: '\\in', i: '\\in ', d: '∈', g: 'ensemble' },
  { c: '\\notin', i: '\\notin ', d: '∉', g: 'ensemble' },
  { c: '\\subset', i: '\\subset ', d: '⊂', g: 'ensemble' },
  { c: '\\cup', i: '\\cup ', d: '∪', g: 'ensemble' },
  { c: '\\cap', i: '\\cap ', d: '∩', g: 'ensemble' },
  { c: '\\setminus', i: '\\setminus ', d: '∖ (privé de)', g: 'ensemble' },
  { c: '\\varnothing', i: '\\varnothing ', d: '∅', g: 'ensemble' },
  { c: '\\mathbb{N}', i: '\\mathbb{N}', d: 'ℕ', g: 'ensemble' },
  { c: '\\mathbb{Z}', i: '\\mathbb{Z}', d: 'ℤ', g: 'ensemble' },
  { c: '\\mathbb{Q}', i: '\\mathbb{Q}', d: 'ℚ', g: 'ensemble' },
  { c: '\\mathbb{R}', i: '\\mathbb{R}', d: 'ℝ', g: 'ensemble' },
  { c: '\\mathbb{C}', i: '\\mathbb{C}', d: 'ℂ', g: 'ensemble' },
  { c: '\\forall', i: '\\forall ', d: '∀', g: 'logique' },
  { c: '\\exists', i: '\\exists ', d: '∃', g: 'logique' },
  { c: '\\Rightarrow', i: '\\Rightarrow ', d: '⟹', g: 'logique' },
  { c: '\\Leftrightarrow', i: '\\Leftrightarrow ', d: '⟺', g: 'logique' },
  { c: '\\implies', i: '\\implies ', d: '⟹ (espacé)', g: 'logique' },
  { c: '\\iff', i: '\\iff ', d: '⟺ (espacé)', g: 'logique' },
  { c: '\\to', i: '\\to ', d: '→', g: 'logique' },
  { c: '\\mapsto', i: '\\mapsto ', d: '↦', g: 'logique' },

  // --- Opérateurs
  { c: '\\times', i: '\\times ', d: '×', g: 'operateur' },
  { c: '\\cdot', i: '\\cdot ', d: '·', g: 'operateur' },
  { c: '\\div', i: '\\div ', d: '÷', g: 'operateur' },
  { c: '\\pm', i: '\\pm ', d: '±', g: 'operateur' },
  { c: '\\infty', i: '\\infty ', d: '∞', g: 'operateur' },
  { c: '\\partial', i: '\\partial ', d: '∂', g: 'operateur' },
  { c: '\\nabla', i: '\\nabla ', d: '∇', g: 'operateur' },
  { c: '\\circ', i: '\\circ ', d: '∘ (composée)', g: 'operateur' },
  { c: '\\oplus', i: '\\oplus ', d: '⊕ (somme directe)', g: 'operateur' },
  { c: '\\perp', i: '\\perp ', d: '⊥', g: 'operateur' },
  { c: '\\ldots', i: '\\ldots ', d: '… (sur la ligne)', g: 'operateur' },
  { c: '\\cdots', i: '\\cdots ', d: '⋯ (centrés)', g: 'operateur' },

  // --- Fonctions
  { c: '\\ln', i: '\\ln ', d: 'logarithme népérien', g: 'fonction' },
  { c: '\\log', i: '\\log ', d: 'logarithme', g: 'fonction' },
  { c: '\\exp', i: '\\exp ', d: 'exponentielle', g: 'fonction' },
  { c: '\\cos', i: '\\cos ', d: 'cosinus', g: 'fonction' },
  { c: '\\sin', i: '\\sin ', d: 'sinus', g: 'fonction' },
  { c: '\\tan', i: '\\tan ', d: 'tangente', g: 'fonction' },
  { c: '\\arctan', i: '\\arctan ', d: 'arc tangente', g: 'fonction' },
  { c: '\\gcd', i: '\\gcd ', d: 'PGCD', g: 'fonction' },
  { c: '\\min', i: '\\min ', d: 'minimum', g: 'fonction' },
  { c: '\\max', i: '\\max ', d: 'maximum', g: 'fonction' },
  { c: '\\deg', i: '\\deg ', d: 'degré', g: 'fonction' },
  { c: '\\dim', i: '\\dim ', d: 'dimension', g: 'fonction' },
  { c: '\\ker', i: '\\ker ', d: 'noyau', g: 'fonction' },
  { c: '\\operatorname', i: '\\operatorname{|}', d: 'opérateur personnalisé', g: 'fonction' },

  // --- Lettres grecques
  ...['alpha', 'beta', 'gamma', 'delta', 'epsilon', 'varepsilon', 'zeta', 'eta', 'theta',
    'lambda', 'mu', 'nu', 'xi', 'pi', 'rho', 'sigma', 'tau', 'phi', 'varphi', 'chi', 'psi', 'omega',
  ].map((g) => ({ c: `\\${g}`, i: `\\${g} `, d: 'lettre grecque', g: 'grec' })),
  ...['Gamma', 'Delta', 'Theta', 'Lambda', 'Xi', 'Pi', 'Sigma', 'Phi', 'Psi', 'Omega',
  ].map((g) => ({ c: `\\${g}`, i: `\\${g} `, d: 'grecque capitale', g: 'grec' })),
];

// --- Autocomplétion ----------------------------------------------------------

// Le mot en cours de frappe : une contre-oblique suivie de lettres, terminée au
// curseur. On ne propose rien si l'on n'est pas dans une commande.
function motCourant(champ) {
  const pos = champ.selectionStart;
  const avant = champ.value.slice(0, pos);
  const m = avant.match(/\\[A-Za-z]*$/);
  if (!m) return null;
  return { texte: m[0], debut: pos - m[0].length, fin: pos };
}

/**
 * Attache une autocomplétion LaTeX à un `<input>` ou `<textarea>`.
 * Renvoie une fonction de détachement.
 */
export function autocompletionLatex(champ, { max = 8 } = {}) {
  // La liste est posée sur <body> : dans un panneau à `overflow: auto`, un
  // positionnement relatif au champ serait rogné par le conteneur. En
  // contrepartie elle survit à la destruction de son champ, d'où ce balayage :
  // sans lui, chaque repeinte de l'écran laissait une liste orpheline, et
  // `querySelector('.ac-liste')` finissait par désigner un vestige invisible.
  for (const vieille of document.querySelectorAll('.ac-liste')) {
    if (!vieille.__champ || !vieille.__champ.isConnected) vieille.remove();
  }

  const liste = el('div', { class: 'ac-liste', hidden: true });
  liste.__champ = champ;
  document.body.append(liste);

  let choix = [];
  let index = 0;

  const fermer = () => { liste.hidden = true; choix = []; };

  const placer = () => {
    const r = champ.getBoundingClientRect();
    liste.style.left = `${r.left}px`;
    liste.style.width = `${Math.max(280, Math.min(r.width, 420))}px`;
    // Sous le champ, sauf s'il n'y a pas la place : alors au-dessus.
    const dessous = window.innerHeight - r.bottom;
    if (dessous > 190) { liste.style.top = `${r.bottom + 4}px`; liste.style.bottom = 'auto'; }
    else { liste.style.bottom = `${window.innerHeight - r.top + 4}px`; liste.style.top = 'auto'; }
  };

  const peindre = () => {
    liste.textContent = '';
    choix.forEach((cmd, i) => {
      liste.append(el('div', {
        class: `ac-item${i === index ? ' actif' : ''}`,
        onClick: () => appliquer(i),
      },
      el('code', {}, cmd.c),
      el('span', { class: 'ac-desc' }, cmd.d)));
    });
    liste.hidden = !choix.length;
    if (choix.length) placer();
  };

  const appliquer = (i) => {
    const cmd = choix[i];
    const mot = motCourant(champ);
    if (!cmd || !mot) return fermer();
    const insertion = cmd.i.replace('|', '');
    const curseur = cmd.i.indexOf('|');
    const avant = champ.value.slice(0, mot.debut);
    const apres = champ.value.slice(mot.fin);
    champ.value = avant + insertion + apres;
    const pos = mot.debut + (curseur >= 0 ? curseur : insertion.length);
    champ.setSelectionRange(pos, pos);
    champ.focus();
    champ.dispatchEvent(new Event('input', { bubbles: true }));
    fermer();
  };

  const onInput = () => {
    const mot = motCourant(champ);
    if (!mot || mot.texte.length < 2) return fermer();
    const q = mot.texte.toLowerCase();
    choix = COMMANDES.filter((c) => c.c.toLowerCase().startsWith(q)).slice(0, max);
    index = 0;
    peindre();
  };

  const onKey = (e) => {
    if (liste.hidden) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); index = (index + 1) % choix.length; peindre(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); index = (index - 1 + choix.length) % choix.length; peindre(); }
    else if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); appliquer(index); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); fermer(); }
  };

  // La liste est placée en coordonnées de fenêtre : tout défilement qui
  // **déplace le champ** la laisse en l'air, et il faut alors la refermer. Mais
  // seulement celui-là : fermer sur n'importe quel défilement du document était
  // trop large — l'aperçu, voisin du champ, se recale sur la formule en cours à
  // chaque rafraîchissement, et refermait la proposition qui venait d'apparaître.
  const surDefilement = (e) => {
    const cible = e.target;
    if (cible === document || cible === window || (cible && cible.contains && cible.contains(champ))) fermer();
  };

  champ.addEventListener('input', onInput);
  champ.addEventListener('keydown', onKey);
  champ.addEventListener('blur', () => setTimeout(fermer, 150));
  window.addEventListener('scroll', surDefilement, true);

  return () => {
    champ.removeEventListener('input', onInput);
    champ.removeEventListener('keydown', onKey);
    window.removeEventListener('scroll', surDefilement, true);
    liste.remove();
  };
}

// --- Insertion depuis une palette -------------------------------------------

// Écrit `texte` à la place de l'intervalle [debut, fin).
//
// On passe par `execCommand` quand c'est possible : c'est la seule écriture
// qu'un Ctrl+Z sait défaire dans un `<textarea>`. Assigner `champ.value` vide
// la pile d'annulation du navigateur, ce qui est très pénible dans un éditeur.
// L'API est dépréciée mais Chromium l'implémente toujours, et le repli reste
// correct — juste sans annulation.
export function remplacerSelection(champ, debut, fin, texte) {
  champ.focus();
  champ.setSelectionRange(debut, fin);
  let insere = false;
  try { insere = document.execCommand('insertText', false, texte); } catch { insere = false; }
  if (insere) return; // `execCommand` émet déjà l'évènement `input`.
  champ.value = champ.value.slice(0, debut) + texte + champ.value.slice(fin);
  champ.dispatchEvent(new Event('input', { bubbles: true }));
}

// Marque de curseur explicite. Le `|` reste le marqueur documenté et celui des
// accords déjà enregistrés, mais il est aussi un caractère LaTeX à part entière :
// dans `\left||\right|`, `indexOf('|')` tombait sur la barre de `\left|` et posait
// le curseur devant elle au lieu d'entre les deux barres. Les fragments qui
// contiennent une barre littérale utilisent donc ce marqueur-ci.
export const CURSEUR = '‸';

/**
 * Calcul pur de l'insertion : où poser le curseur dans le fragment.
 * Séparé du DOM pour être testable.
 * - sans sélection : le curseur va sur la marque, qui disparaît ;
 * - avec sélection : elle prend la place de la marque et le curseur va au bout,
 *   de sorte qu'on enchaîne sur la suite de la formule.
 */
export function fragmentInsere(fragment, selection = '') {
  const marqueur = fragment.includes(CURSEUR) ? CURSEUR : '|';
  const marque = fragment.indexOf(marqueur);
  if (marque < 0) return { texte: fragment, curseur: fragment.length };
  if (selection) {
    const texte = fragment.replace(marqueur, selection);
    return { texte, curseur: texte.length };
  }
  return { texte: fragment.replace(marqueur, ''), curseur: marque };
}

// Insère un fragment à la position du curseur, en entourant la sélection si
// le fragment porte une marque et que du texte est sélectionné.
export function insererLatex(champ, fragment) {
  const debut = champ.selectionStart;
  const fin = champ.selectionEnd;
  const { texte, curseur } = fragmentInsere(fragment, champ.value.slice(debut, fin));

  remplacerSelection(champ, debut, fin, texte);
  const pos = debut + curseur;
  champ.setSelectionRange(pos, pos);
}

// --- Entourer la sélection ---------------------------------------------------

// Touche pressée → couple de délimiteurs. La touche fermante donne le même
// résultat que l'ouvrante : on ne veut pas avoir à réfléchir à laquelle taper.
export const PAIRES = {
  $: ['$', '$'],
  '(': ['(', ')'], ')': ['(', ')'],
  '[': ['[', ']'], ']': ['[', ']'],
  '{': ['{', '}'], '}': ['{', '}'],
  '|': ['|', '|'],
};

/**
 * Calcul pur de l'enveloppement, séparé du DOM pour être testable.
 * Renvoie `null` si la touche n'est pas un délimiteur ou s'il n'y a pas de
 * sélection — dans ce cas la frappe doit suivre son cours normal.
 * La sélection renvoyée couvre le texte **délimiteurs compris**, de sorte
 * qu'un second enveloppement se fasse par-dessus : `x+1` puis `(` puis `$`
 * donne `$(x+1)$`. Garder la sélection sur l'intérieur — ce que font les
 * éditeurs de code — produirait ici `($x+1$)`, où les parenthèses tombent
 * hors du mode mathématique.
 */
export function envelopper(valeur, debut, fin, touche) {
  const paire = PAIRES[touche];
  if (!paire || debut === fin || debut == null || fin == null) return null;
  const [ouvre, ferme] = paire;
  const interieur = valeur.slice(debut, fin);
  return {
    texte: ouvre + interieur + ferme,
    debut,
    fin: fin + ouvre.length + ferme.length,
  };
}

// --- Appariement automatique (sans sélection) --------------------------------

// Ouvrante → fermante. `|` en est **volontairement absent** : la barre sert
// aussi de séparateur (`\begin{array}{c|c}`, `\mid`, `\{x \mid P(x)\}`) et la
// doubler à chaque frappe gênerait plus qu'elle n'aiderait. Elle garde
// l'enveloppement d'une sélection, qui est explicite.
export const PAIRES_AUTO = { '(': ')', '[': ']', '{': '}', $: '$' };
const FERMANTES = new Set([')', ']', '}']);

// Opérateurs qui attendent un argument entre accolades. Taper « _ » écrit donc
// « _{} », curseur dedans : c'est la frappe naturelle de `x_{n}`, et elle
// enchaîne avec le franchissement — `_` n `}` `^` 2 `}` donne `x_{n}^{2}` sans
// jamais déplacer le curseur à la main.
export const ARGUMENTS = { _: '_{}', '^': '^{}' };

/**
 * Frappe d'un délimiteur **sans sélection**. Calcul pur.
 * Renvoie `{ texte, curseur }` — `texte` s'insère à la position du curseur et
 * `curseur` est le décalage final — ou `null` si la frappe doit suivre son
 * cours normal.
 */
export function autoPaire(valeur, pos, touche) {
  if (pos == null) return null;
  const suivant = valeur[pos];

  // Fermante tapée devant sa jumelle : on la franchit au lieu d'en ajouter une
  // seconde. Sans cela, écrire « (voir plus haut) » laisserait « (voir plus haut)) ».
  if (FERMANTES.has(touche)) return suivant === touche ? { texte: '', curseur: 1 } : null;

  if (touche === '$') {
    // Déjà au milieu d'un `$$…$$` : on n'empile pas davantage.
    // Le test sur `pos` est explicite : `slice(pos - 2, …)` compterait depuis la
    // fin de la chaîne si `pos` valait 0 ou 1.
    if (pos >= 2 && valeur.slice(pos - 2, pos) === '$$' && valeur.slice(pos, pos + 2) === '$$') return null;
    // Depuis `$‸$`, insérer `$$` donne `$$‸$$` : le passage de la formule en
    // ligne à la formule hors ligne se fait donc en tapant `$` deux fois.
    return { texte: '$$', curseur: 1 };
  }

  const arg = ARGUMENTS[touche];
  if (arg) {
    // `\_` et `\^` sont des caractères échappés : on laisse la frappe passer.
    if (valeur[pos - 1] === '\\') return null;
    return { texte: arg, curseur: 2 };
  }

  const ferme = PAIRES_AUTO[touche];
  return ferme ? { texte: touche + ferme, curseur: 1 } : null;
}

/** Retour arrière entre deux délimiteurs vides : les deux partent ensemble. */
export function reculPaire(valeur, pos) {
  if (!pos) return null;
  const ouvre = valeur[pos - 1];
  return PAIRES_AUTO[ouvre] === valeur[pos] ? { debut: pos - 1, fin: pos + 1 } : null;
}

/** Branche l'enveloppement et l'appariement sur un champ. Renvoie un détacheur. */
export function enveloppesLatex(champ) {
  const onKey = (e) => {
    if (e.defaultPrevented) return;
    // AltGr vaut Ctrl+Alt sous Windows, et c'est par lui que passent `[`, `{`
    // et `|` sur un clavier AZERTY : on ne peut donc pas écarter « Ctrl enfoncé »
    // tout court, seulement un Ctrl sans Alt.
    if (e.metaKey || (e.ctrlKey && !e.altKey)) return;
    const debut = champ.selectionStart;
    const fin = champ.selectionEnd;

    if (e.key === 'Backspace' && debut === fin) {
      const r = reculPaire(champ.value, debut);
      if (!r) return;
      e.preventDefault();
      remplacerSelection(champ, r.debut, r.fin, '');
      champ.setSelectionRange(r.debut, r.debut);
      return;
    }

    // Avec sélection : on entoure. Sans : on apparie et on pose le curseur
    // entre les deux délimiteurs.
    if (debut !== fin) {
      const r = envelopper(champ.value, debut, fin, e.key);
      if (!r) return;
      e.preventDefault();
      remplacerSelection(champ, debut, fin, r.texte);
      champ.setSelectionRange(r.debut, r.fin);
      return;
    }

    const p = autoPaire(champ.value, debut, e.key);
    if (!p) return;
    e.preventDefault();
    if (p.texte) remplacerSelection(champ, debut, debut, p.texte);
    const pos = debut + p.curseur;
    champ.setSelectionRange(pos, pos);
  };
  champ.addEventListener('keydown', onKey);
  return () => champ.removeEventListener('keydown', onKey);
}

// --- Accords clavier (touche d'appel puis lettre) -----------------------------

// On procède en deux temps — une touche d'appel, puis une lettre **sans aucun
// modificateur** — précisément pour ne marcher sur aucun raccourci de Windows,
// du navigateur ou de l'application. Un Ctrl+R direct rechargerait la fenêtre ;
// « appel puis R » n'existe nulle part ailleurs.
//
// Seule la touche d'appel peut entrer en conflit, d'où la liste fermée
// ci-dessous : Alt+Espace est exclu (menu système Windows), Ctrl+Espace est
// signalé car il bascule la méthode de saisie quand plusieurs langues de
// clavier sont installées.
export const APPELS = [
  { id: 'ctrl+space', label: 'Ctrl + Espace', note: 'à éviter si tu as plusieurs langues de clavier installées (Windows y bascule la saisie)' },
  { id: 'ctrl+shift+space', label: 'Ctrl + Maj + Espace', note: 'aucun conflit connu' },
  { id: 'ctrl+shift+k', label: 'Ctrl + Maj + K', note: 'aucun conflit connu' },
];

// Accords par défaut : `touche → [fragment, nom]`. La casse compte, ce qui
// laisse les majuscules aux ensembles sans encombrer les minuscules.
export const ACCORDS_DEFAUT = {
  f: ['\\frac{|}{}', 'fraction'],
  r: ['\\sqrt{|}', 'racine carrée'],
  n: ['\\sqrt[|]{}', 'racine n-ième'],
  s: ['\\sum_{k=|}^{n} ', 'somme'],
  p: ['\\prod_{k=|}^{n} ', 'produit'],
  i: ['\\int_{|}^{} ', 'intégrale'],
  l: ['\\lim_{n \\to |\\infty} ', 'limite'],
  b: ['\\binom{|}{}', 'coefficient binomial'],
  v: ['\\vec{|}', 'vecteur'],
  o: ['\\overline{|}', 'barre au-dessus'],
  d: ['\\mathrm{d}|', 'd droit (dx)'],
  t: ['\\text{|}', 'texte dans une formule'],
  e: ['\\in ', 'appartient'],
  a: ['\\forall ', 'pour tout'],
  x: ['\\exists ', 'il existe'],
  y: ['$$\\begin{cases}\n  | \\\\\n  \n\\end{cases}$$', 'système'],
  m: ['$$\\begin{pmatrix}\n  | & \\\\\n   & \n\\end{pmatrix}$$', 'matrice'],
  g: ['$$\\begin{align}\n  | &= \\\\\n   &= \n\\end{align}$$', 'calcul aligné'],
  N: ['\\mathbb{N}', 'entiers naturels'],
  Z: ['\\mathbb{Z}', 'entiers relatifs'],
  Q: ['\\mathbb{Q}', 'rationnels'],
  R: ['\\mathbb{R}', 'réels'],
  C: ['\\mathbb{C}', 'complexes'],
};

/** Vrai si l'évènement correspond à la touche d'appel décrite par `appel`. */
export function estAppel(e, appel) {
  const morceaux = String(appel || '').toLowerCase().split('+');
  const touche = morceaux[morceaux.length - 1];
  if (!e.ctrlKey || e.altKey || e.metaKey) return false;
  if (e.shiftKey !== morceaux.includes('shift')) return false;
  // `code` plutôt que `key` : indépendant de la disposition du clavier.
  return touche === 'space' ? e.code === 'Space' : e.code === `Key${touche.toUpperCase()}`;
}

/** Résout la seconde touche d'un accord : exacte d'abord, puis à la casse près. */
export function resoudreAccord(table, touche) {
  if (!touche || [...touche].length !== 1) return null;
  return table[touche] || table[touche.toLowerCase()] || null;
}

/**
 * Branche les accords sur un champ.
 * `lire()` renvoie `{ appel, table }` à chaque frappe, pour que les
 * modifications faites dans les réglages s'appliquent sans rebrancher.
 * `onEtat(armé, touche)` sert à afficher l'indicateur d'attente.
 */
export function accordsLatex(champ, lire, onEtat = () => {}) {
  let arme = false;
  let minuteur = null;

  const desarmer = () => {
    if (!arme) return;
    arme = false;
    clearTimeout(minuteur);
    onEtat(false, null);
  };

  const onKey = (e) => {
    if (e.defaultPrevented) return;
    const { appel, table } = lire();

    if (!arme) {
      if (!estAppel(e, appel)) return;
      e.preventDefault();
      arme = true;
      onEtat(true, null);
      // Une attente qui ne s'éteint jamais finirait par avaler une frappe
      // légitime bien plus tard.
      minuteur = setTimeout(desarmer, 4000);
      return;
    }

    // Second temps : on laisse passer les modificateurs seuls, sinon l'accord
    // s'annulerait dès qu'on appuie sur Maj pour taper une majuscule.
    if (['Shift', 'Control', 'Alt', 'AltGraph', 'Meta'].includes(e.key)) return;
    const entree = e.key === 'Escape' ? null : resoudreAccord(table, e.key);
    desarmer();
    // Une lettre sans accord n'est pas avalée : elle s'écrit normalement.
    // Sinon une attente déclenchée par erreur mangerait la frappe suivante.
    if (!entree) { if (e.key === 'Escape') e.preventDefault(); return; }
    e.preventDefault();
    insererLatex(champ, entree[0]);
  };

  champ.addEventListener('keydown', onKey);
  champ.addEventListener('blur', desarmer);
  return () => {
    champ.removeEventListener('keydown', onKey);
    champ.removeEventListener('blur', desarmer);
    clearTimeout(minuteur);
  };
}

// --- Clavier de symboles -----------------------------------------------------

// Chaque touche est `[glyphe, fragment, légende]`. On affiche le **symbole tel
// qu'il apparaîtra**, pas son nom de commande : c'est ce qui distingue un
// clavier d'une liste de raccourcis. On ne cherche pas l'exhaustivité — la
// palette complète est dans COMMANDES, atteignable à l'autocomplétion — mais
// les symboles qu'on tape vraiment tous les jours.
export const CLAVIER = [
  ['Base', [
    ['a⁄b', '\\frac{|}{}', 'fraction'],
    ['√', '\\sqrt{|}', 'racine carrée'],
    ['xⁿ', '^{|}', 'exposant'],
    ['xₙ', '_{|}', 'indice'],
    ['×', '\\times ', 'multiplié'],
    ['·', '\\cdot ', 'point médian'],
    ['÷', '\\div ', 'divisé'],
    ['±', '\\pm ', 'plus ou moins'],
    ['≠', '\\neq ', 'différent'],
    ['⩽', '\\leqslant ', 'inférieur ou égal'],
    ['⩾', '\\geqslant ', 'supérieur ou égal'],
    ['≈', '\\approx ', 'environ égal'],
    ['∞', '\\infty ', 'infini'],
    ['…', '\\ldots ', 'points de suspension'],
    ['( )', '\\left(|\\right)', 'parenthèses ajustées'],
    // Marqueur explicite : le fragment contient déjà des barres littérales.
    ['| |', '\\left|‸\\right|', 'valeur absolue'],
    ['$ $', '$|$', 'formule en ligne'],
    ['$$ $$', '$$|$$', 'formule hors ligne'],
  ]],
  ['Opérateurs', [
    ['∑', '\\sum_{k=|}^{n} ', 'somme'],
    ['∏', '\\prod_{k=|}^{n} ', 'produit'],
    ['∫', '\\int_{|}^{} ', 'intégrale'],
    ['lim', '\\lim_{n \\to |\\infty} ', 'limite'],
    ['ⁿ√', '\\sqrt[|]{}', 'racine n-ième'],
    ['(ⁿₖ)', '\\binom{|}{}', 'coefficient binomial'],
    ['∂', '\\partial ', 'dérivée partielle'],
    ['∇', '\\nabla ', 'gradient'],
    ['∘', '\\circ ', 'composée'],
    ['!', '!', 'factorielle'],
    ['d', '\\mathrm{d}|', 'd droit (dx)'],
    ['x̄', '\\overline{|}', 'barre au-dessus'],
    ['x⃗', '\\vec{|}', 'vecteur'],
    ['x̂', '\\widehat{|}', 'chapeau'],
  ]],
  ['Relations', [
    ['≡', '\\equiv ', 'congru'],
    ['∼', '\\sim ', 'équivalent'],
    ['∝', '\\propto ', 'proportionnel'],
    ['∣', '\\mid ', 'divise'],
    ['∤', '\\nmid ', 'ne divise pas'],
    ['⟹', '\\Rightarrow ', 'implique'],
    ['⟺', '\\iff ', 'équivaut à'],
    ['→', '\\to ', 'tend vers'],
    ['↦', '\\mapsto ', 'application'],
    ['∀', '\\forall ', 'pour tout'],
    ['∃', '\\exists ', 'il existe'],
    ['⊥', '\\perp ', 'orthogonal'],
    ['≪', '\\ll ', 'très inférieur'],
    ['≫', '\\gg ', 'très supérieur'],
  ]],
  ['Ensembles', [
    ['∈', '\\in ', 'appartient'],
    ['∉', '\\notin ', 'n\'appartient pas'],
    ['⊂', '\\subset ', 'inclus'],
    ['∪', '\\cup ', 'union'],
    ['∩', '\\cap ', 'intersection'],
    ['∖', '\\setminus ', 'privé de'],
    ['∅', '\\varnothing ', 'ensemble vide'],
    ['⊕', '\\oplus ', 'somme directe'],
    ['ℕ', '\\mathbb{N}', 'entiers naturels'],
    ['ℤ', '\\mathbb{Z}', 'entiers relatifs'],
    ['ℚ', '\\mathbb{Q}', 'rationnels'],
    ['ℝ', '\\mathbb{R}', 'réels'],
    ['ℂ', '\\mathbb{C}', 'complexes'],
    ['{ }', '\\left\\{|\\right\\}', 'accolades ajustées'],
  ]],
  ['Grec', [
    ['α', '\\alpha ', 'alpha'], ['β', '\\beta ', 'bêta'], ['γ', '\\gamma ', 'gamma'],
    ['δ', '\\delta ', 'delta'], ['ε', '\\varepsilon ', 'epsilon'], ['ζ', '\\zeta ', 'zêta'],
    ['η', '\\eta ', 'êta'], ['θ', '\\theta ', 'thêta'], ['λ', '\\lambda ', 'lambda'],
    ['μ', '\\mu ', 'mu'], ['ν', '\\nu ', 'nu'], ['ξ', '\\xi ', 'xi'],
    ['π', '\\pi ', 'pi'], ['ρ', '\\rho ', 'rhô'], ['σ', '\\sigma ', 'sigma'],
    ['τ', '\\tau ', 'tau'], ['φ', '\\varphi ', 'phi'], ['χ', '\\chi ', 'chi'],
    ['ψ', '\\psi ', 'psi'], ['ω', '\\omega ', 'oméga'],
    ['Γ', '\\Gamma ', 'Gamma'], ['Δ', '\\Delta ', 'Delta'], ['Θ', '\\Theta ', 'Thêta'],
    ['Λ', '\\Lambda ', 'Lambda'], ['Π', '\\Pi ', 'Pi'], ['Σ', '\\Sigma ', 'Sigma'],
    ['Φ', '\\Phi ', 'Phi'], ['Ψ', '\\Psi ', 'Psi'], ['Ω', '\\Omega ', 'Oméga'],
  ]],
  ['Blocs', [
    ['{ système', '$$\\begin{cases}\n  | \\\\\n  \n\\end{cases}$$', 'système d\'équations'],
    ['( matrice )', '$$\\begin{pmatrix}\n  | & \\\\\n   & \n\\end{pmatrix}$$', 'matrice'],
    ['| dét |', '$$\\begin{vmatrix}\n  | & \\\\\n   & \n\\end{vmatrix}$$', 'déterminant'],
    ['≡ aligné', '$$\\begin{align}\n  | &= \\\\\n   &= \n\\end{align}$$', 'calculs alignés sur le ='],
    ['⌐ tableau', '$$\\begin{array}{cc}\n  | & \\\\\n\\end{array}$$', 'tableau'],
    ['⏟', '\\underbrace{|}_{}', 'accolade dessous'],
    ['abc', '\\text{|}', 'texte dans une formule'],
    ['op', '\\operatorname{|}', 'opérateur nommé'],
  ]],
];

/**
 * Construit le clavier de symboles pour un champ donné.
 * L'onglet actif est mémorisé dans `S.data.settings` par l'appelant si besoin ;
 * ici on se contente de le garder pendant la vie du composant.
 */
export function clavierLatex(champ, { actif = 'Base', replie = false, onReplier = () => {} } = {}) {
  const onglets = el('div', { class: 'clavier-onglets pill-row' });
  const touches = el('div', { class: 'clavier-touches' });
  // Repli : sur un portable, rendre les 80 lignes de rédaction visibles d'un
  // coup vaut mieux que garder les symboles sous les yeux.
  const replier = el('button', { class: 'btn btn-small clavier-replier' });
  const entete = el('div', { class: 'clavier-entete' }, onglets, replier);
  const racine = el('div', { class: 'clavier' }, entete, touches);
  let courant = actif;
  let ferme = replie;

  const majReplier = () => {
    racine.classList.toggle('replie', ferme);
    replier.textContent = ferme ? '▴ Afficher le clavier' : '▾ Masquer le clavier';
    replier.title = ferme ? 'Réafficher les touches de symboles' : 'Gagner de la place pour la rédaction';
  };
  replier.addEventListener('click', () => { ferme = !ferme; majReplier(); onReplier(ferme); champ.focus(); });

  const peindre = () => {
    for (const b of onglets.children) b.classList.toggle('on', b.dataset.nom === courant);
    touches.textContent = '';
    const groupe = CLAVIER.find(([nom]) => nom === courant) || CLAVIER[0];
    for (const [glyphe, fragment, legende] of groupe[1]) {
      touches.append(el('button', {
        // Les touches « Blocs » portent un libellé et non un symbole : deux
        // colonnes, sinon le texte déborde de la cellule.
        class: [...glyphe].length > 3 ? 'touche large' : 'touche',
        title: `${legende} — ${fragment.replace('|', '▮').replace(/\n/g, '⏎')}`,
        // `mousedown` plutôt que `click` : sans cela le champ perd le focus au
        // premier temps du clic et l'insertion partirait au mauvais endroit.
        onMousedown: (e) => { e.preventDefault(); insererLatex(champ, fragment); },
      }, glyphe));
    }
  };

  for (const [nom] of CLAVIER) {
    onglets.append(el('button', {
      class: 'pill', dataset: { nom },
      onClick: () => { courant = nom; peindre(); },
    }, nom));
  }
  peindre();
  majReplier();
  return racine;
}

// --- Contrôle de syntaxe -----------------------------------------------------

// Diagnostic léger : accolades et délimiteurs déséquilibrés, environnements non
// refermés. Ne remplace pas KaTeX, mais localise l'erreur avant qu'il ne rende
// un bloc rouge sans indication.
export function verifierLatex(source) {
  const problemes = [];
  const compte = (ouvre, ferme, nom) => {
    const a = (source.match(ouvre) || []).length;
    const b = (source.match(ferme) || []).length;
    if (a !== b) problemes.push(`${nom} : ${a} ouvrante(s) pour ${b} fermante(s)`);
  };
  compte(/(?<!\\)\{/g, /(?<!\\)\}/g, 'accolades');
  compte(/\\left/g, /\\right/g, '\\left / \\right');
  compte(/\\begin\{/g, /\\end\{/g, '\\begin / \\end');

  const dollars = (source.match(/(?<!\\)\$\$/g) || []).length;
  if (dollars % 2) problemes.push('délimiteurs $$ en nombre impair');
  const simples = (source.replace(/\$\$/g, '').match(/(?<!\\)\$/g) || []).length;
  if (simples % 2) problemes.push('délimiteurs $ en nombre impair');

  return problemes;
}
