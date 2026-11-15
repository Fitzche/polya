// Rendu d'une fiche de cours.
//
// Une leçon rigoureuse se lit à deux vitesses : les **énoncés** — définitions,
// théorèmes, propriétés — qu'on doit pouvoir citer, et le **commentaire** —
// exemples, remarques, pièges — qui les éclaire sans les remplacer. Le rendu
// sépare donc nettement les deux : les énoncés sont numérotés, encadrés et
// détachés du fil ; le commentaire reste dans le corps du texte.
//
// La numérotation n'est pas décorative : elle rend la leçon citable
// (« par la propriété 4 »), ce qui est la première exigence d'un cours écrit.

import { el, prose, md } from '../ui.js';

const HEADS = {
  definition: 'Définition',
  theoreme: 'Théorème',
  propriete: 'Propriété',
  demonstration: 'Démonstration',
  methode: 'Méthode',
  piege: 'Piège classique',
  exemple: 'Exemple',
  remarque: 'Remarque',
  culture: 'Culture',
};

// Ce qui s'énonce et se cite reçoit un numéro ; le reste n'en a pas besoin.
const NUMEROTES = new Set(['definition', 'theoreme', 'propriete', 'methode']);
// Ce qui est un énoncé au sens fort : cadre marqué, fond propre.
const ENONCES = new Set(['definition', 'theoreme', 'propriete']);

const sansParagraphe = (t) => md(t).replace(/^<p>|<\/p>\s*$/g, '');

/**
 * @param {object} sheet         la fiche
 * @param {object} [o]
 * @param {boolean} [o.sommaire] afficher le plan quand la leçon est longue
 */
export function ficheView(sheet, { sommaire = true } = {}) {
  const wrap = el('div', { class: 'lecon' });
  if (!sheet) return wrap;

  if (sheet.resume) {
    wrap.append(el('div', { class: 'lecon-bref' },
      el('div', { class: 'lecon-bref-tete' }, 'En bref'),
      prose(sheet.resume)));
  }

  if (sheet.prerequis?.length) {
    wrap.append(el('div', { class: 'lecon-prerequis' },
      el('span', { class: 'faint' }, 'Prérequis : '),
      sheet.prerequis.join(' · ')));
  }

  const blocs = sheet.blocks || [];

  // Plan : seulement si la leçon est assez longue pour qu'on s'y perde.
  const numerotables = blocs.filter((b) => NUMEROTES.has(b.type));
  if (sommaire && numerotables.length >= 5) {
    const plan = el('ol', { class: 'lecon-plan-liste' });
    let k = 0;
    for (const b of blocs) {
      if (!NUMEROTES.has(b.type)) continue;
      k += 1;
      const n = k;
      plan.append(el('li', {},
        el('a', {
          onClick: () => wrap.querySelector(`[data-enonce="${n}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }),
        }, `${HEADS[b.type]} ${n}`),
        b.title ? el('span', { class: 'faint', html: ` — ${sansParagraphe(b.title)}` }) : null));
    }
    wrap.append(el('details', { class: 'lecon-plan', open: true },
      el('summary', {}, `Plan — ${numerotables.length} énoncés`), plan));
  }

  let numero = 0;
  for (const block of blocs) {
    if (block.type === 'texte') {
      wrap.append(el('div', { class: 'lecon-texte' }, prose(block.body)));
      continue;
    }

    if (block.type === 'demonstration') {
      // Repliée par défaut : on doit pouvoir chercher la preuve avant de la lire.
      const corps = el('div', { class: 'reveal-body' }, prose(block.body));
      corps.append(el('div', { class: 'lecon-cqfd' }, '∎'));
      wrap.append(el('details', { class: 'reveal lecon-preuve' },
        el('summary', {}, block.title ? `Démonstration — ${block.title}` : 'Démonstration'),
        corps));
      continue;
    }

    const estEnonce = ENONCES.has(block.type);
    const numerote = NUMEROTES.has(block.type);
    if (numerote) numero += 1;

    // Le libellé de type et le numéro restent en capitales ; le titre non —
    // la casse déformerait les formules qu'il contient souvent.
    const tete = el('div', { class: 'callout-head' },
      el('span', { class: 'callout-type' }, `${HEADS[block.type] || block.type}${numerote ? ` ${numero}` : ''}`));
    if (block.title) {
      tete.append(
        el('span', { class: 'callout-sep' }, '—'),
        el('span', { class: 'callout-titre', html: sansParagraphe(block.title) }),
      );
      // Texte lisible sans balises, pour le sommaire du plein écran : KaTeX
      // duplique le contenu dans une annotation MathML, donc textContent ment.
      tete.dataset.sommaire = `${HEADS[block.type] || block.type}${numerote ? ` ${numero}` : ''} — ${block.title.replace(/\$/g, '')}`;
    }

    const box = el('div', {
      class: `callout ${block.type}${estEnonce ? ' est-enonce' : ''}`,
      dataset: numerote ? { enonce: String(numero) } : {},
    }, tete);

    // Les hypothèses d'un théorème sont ce qu'on oublie en premier : elles
    // sortent du corps du texte et se lisent d'un coup d'œil.
    if (block.hypotheses) {
      box.append(el('div', { class: 'lecon-hypotheses' },
        el('span', { class: 'lecon-hypotheses-tete' }, 'Sous les hypothèses'),
        prose(block.hypotheses)));
    }
    box.append(prose(block.body));

    if (block.steps?.length) {
      box.append(el('ol', { class: 'lecon-etapes' }, block.steps.map((s) => el('li', { html: prose(s).innerHTML }))));
    }
    wrap.append(box);
  }

  if (sheet.liens?.length) {
    wrap.append(el('div', { class: 'card', style: { marginTop: '18px' } },
      el('div', { class: 'card-title' }, el('h3', {}, 'Pour aller plus loin')),
      el('ul', {}, sheet.liens.map((l) => el('li', {},
        el('a', { href: l.url, target: '_blank', rel: 'noreferrer' }, l.label),
        l.note ? el('span', { class: 'faint' }, ` — ${l.note}`) : null)))));
  }

  return wrap;
}
