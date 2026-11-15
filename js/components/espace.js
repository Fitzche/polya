// Élargissement de l'espace de travail.
//
// Rédiger une solution ou traiter une série d'exercices demande de la largeur.
// La barre latérale (246 px) et la liste des rendus (240 px) servent à naviguer :
// utiles pour choisir sur quoi travailler, inutiles une fois qu'on écrit. Ce
// basculement les escamote et rend leur place au contenu — sur un écran de
// 1400 px, l'éditeur passe de deux colonnes de 430 px à deux colonnes de 670.
//
// La barre du haut, elle, **reste** : c'est elle qui porte le bouton du retour.
// Un mode qui masquerait son propre interrupteur serait un piège, et rien ne
// dirait à l'utilisateur comment en sortir.

import { S, save } from '../state.js';
import { el } from '../ui.js';
import { icone } from '../icones.js';

export const estLarge = () => !!S.data.settings?.espaceLarge;

export function appliquerEspace() {
  document.body.classList.toggle('espace-large', estLarge());
  majBouton();
}

/** @param {boolean|null} force  état voulu, ou `null` pour basculer. */
export function basculerEspace(force = null) {
  const suite = force === null ? !estLarge() : !!force;
  if (suite === estLarge()) return suite;
  // Comme les accords de l'éditeur : rien n'est écrit tant qu'on n'y touche pas.
  S.data.settings = { ...S.data.settings, espaceLarge: suite };
  save('settings');
  appliquerEspace();
  return suite;
}

let bouton = null;

function majBouton() {
  if (!bouton) return;
  const large = estLarge();
  if (!bouton.firstChild) bouton.append(icone('agrandir'));
  bouton.title = large
    ? 'Rétablir la barre latérale  (Ctrl + Maj + L)'
    : 'Élargir l\'espace de travail  (Ctrl + Maj + L)';
  bouton.setAttribute('aria-label', bouton.title);
  bouton.setAttribute('aria-pressed', large ? 'true' : 'false');
  bouton.classList.toggle('on', large);
}

export function boutonEspace() {
  bouton = el('button', { class: 'btn btn-ghost btn-icone btn-espace', onClick: () => basculerEspace() });
  majBouton();
  return bouton;
}
