// Lecture en plein écran d'un cours ou d'une série d'exercices.
//
// Le panneau de détail de l'arbre fait 460 px de large : correct pour consulter
// une notion, intenable pour lire une fiche de quarante blocs ou traiter une
// série d'exercices. Cette vue reprend le même contenu dans une colonne de
// lecture centrée, avec un sommaire construit à la volée à partir des blocs.

import { el, clear } from '../ui.js';

let ouvert = null;   // une seule vue à la fois

export function fermerPleinEcran() {
  if (!ouvert) return;
  document.removeEventListener('keydown', ouvert.onKey);
  // Sans cette déconnexion, chaque ouverture laisserait un observateur actif sur
  // des nœuds détachés — invisible, mais cumulatif.
  ouvert.observer?.disconnect();
  ouvert.overlay.remove();
  document.body.classList.remove('plein-ecran-actif');
  ouvert = null;
}

/**
 * @param {object} o
 * @param {string} o.titre        titre affiché en tête
 * @param {string} [o.sousTitre]  fil d'Ariane ou contexte
 * @param {Node}   o.contenu      nœud déjà construit à afficher
 * @param {Array}  [o.actions]    boutons supplémentaires (nœuds)
 * @param {Array}  [o.onglets]    [{ key, label, count, render }] pour basculer sans sortir
 * @param {string} [o.actif]      clé de l'onglet initial
 */
export function ouvrirPleinEcran({ titre, sousTitre = '', contenu = null, actions = [], onglets = null, actif = null }) {
  fermerPleinEcran();

  const corps = el('div', { class: 'pe-corps' });
  // Une grille interne centrée : sans elle, la colonne de texte se retrouve
  // collée au sommaire avec tout le vide à gauche.
  const grille = el('div', { class: 'pe-grille' });
  const sommaire = el('nav', { class: 'pe-sommaire' });
  const colonne = el('div', { class: 'pe-colonne' });

  const barreOnglets = el('div', { class: 'pill-row' });
  let cle = actif || onglets?.[0]?.key || null;

  const peindre = () => {
    clear(colonne);
    if (onglets) {
      for (const btn of barreOnglets.children) btn.classList.toggle('on', btn.dataset.key === cle);
      const def = onglets.find((d) => d.key === cle);
      colonne.append(def ? def.render() : el('div', { class: 'empty' }, 'Rien à afficher.'));
    } else if (contenu) {
      colonne.append(contenu);
    }
    construireSommaire();
    corps.scrollTop = 0;
  };

  // Le sommaire est déduit des blocs rendus plutôt que des données : il reste
  // juste quel que soit le contenu affiché (cours, exercices, sous-notions).
  function construireSommaire() {
    ouvert?.observer?.disconnect();
    clear(sommaire);
    const titres = [...colonne.querySelectorAll('.callout-head, .ex-title, h3')];
    if (titres.length < 3) { sommaire.classList.add('vide'); return; }
    sommaire.classList.remove('vide');
    sommaire.append(el('div', { class: 'pe-sommaire-titre' }, 'Sommaire'));
    titres.forEach((h, i) => {
      const ancre = `pe-a-${i}`;
      h.id = ancre;
      // `dataset.sommaire` prime : quand un titre contient des formules, KaTeX
      // en duplique le texte dans une annotation MathML et textContent double.
      const libelle = h.dataset.sommaire || h.textContent.trim();
      const lien = el('a', { class: 'pe-lien', onClick: () => {
        h.scrollIntoView({ behavior: 'smooth', block: 'start' });
        for (const a of sommaire.querySelectorAll('.pe-lien')) a.classList.remove('actif');
        lien.classList.add('actif');
      } }, libelle);
      sommaire.append(lien);
    });

    // Surlignage du bloc courant pendant le défilement.
    const obs = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        const idx = titres.indexOf(e.target);
        if (idx < 0) continue;
        for (const a of sommaire.querySelectorAll('.pe-lien')) a.classList.remove('actif');
        sommaire.querySelectorAll('.pe-lien')[idx]?.classList.add('actif');
      }
    }, { root: corps, rootMargin: '0px 0px -75% 0px', threshold: 0 });
    for (const h of titres) obs.observe(h);
    if (ouvert) ouvert.observer = obs;
  }

  if (onglets) {
    for (const def of onglets) {
      barreOnglets.append(el('button', {
        class: 'pill', dataset: { key: def.key },
        onClick: () => { cle = def.key; peindre(); },
      }, def.label, def.count ? el('span', { class: 'faint' }, ` ${def.count}`) : null));
    }
  }

  const overlay = el('div', { class: 'plein-ecran' },
    el('header', { class: 'pe-tete' },
      el('div', { class: 'pe-titres' },
        sousTitre ? el('div', { class: 'faint' }, sousTitre) : null,
        el('h2', {}, titre)),
      el('span', { class: 'spacer' }),
      ...actions,
      el('button', { class: 'btn btn-small', onClick: fermerPleinEcran, title: 'Fermer (Échap)' }, '✕ Fermer')),
    onglets ? el('div', { class: 'pe-onglets' }, barreOnglets) : null,
    corps);

  grille.append(colonne, sommaire);
  corps.append(grille);

  const onKey = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); fermerPleinEcran(); }
  };

  ouvert = { overlay, onKey, observer: null };
  document.addEventListener('keydown', onKey);
  document.body.append(overlay);
  document.body.classList.add('plein-ecran-actif');
  peindre();
  return overlay;
}
