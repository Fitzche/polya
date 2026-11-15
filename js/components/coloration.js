// Calque de coloration derrière le champ de rédaction.
//
// Un <textarea> ne sait pas colorer son texte. On pose donc derrière lui un
// <pre> qui répète le même texte, découpé en spans colorés, avec **exactement**
// la même police, les mêmes marges et le même retour à la ligne ; le champ
// lui-même écrit en transparent et ne garde que son curseur. Le calque suit le
// défilement du champ. Tant que les deux ont les mêmes métriques, ils se
// superposent au pixel — c'est la feuille de style qui porte cette garantie.
//
// La coloration vient de `colorer()` : même lecture que l'aperçu, donc ce qui
// est bleu ici est bien ce que MathJax lira comme une formule là-bas.

import { el } from '../ui.js';
import { colorer, fusionner } from './mathraining-texte.js';
import { decouperEnBlocs } from './apercu-blocs.js';

const echapper = (t) => t.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
// Une ligne vide finale n'est pas dessinée par un <pre> alors que le champ la
// montre : ce caractère invisible la fait exister, et les hauteurs de
// défilement restent égales.
const INVISIBLE = String.fromCharCode(0x200b);

/**
 * @param {HTMLTextAreaElement} champ
 * @returns {{ calque: HTMLElement, rafraichir(): void, marquer(occs, courante): void }}
 */
export function calqueColoration(champ) {
  const calque = el('pre', { class: 'ed-calque', 'aria-hidden': 'true' });
  const queue = el('span', { class: 'cl-queue' }, INVISIBLE);
  calque.append(queue);
  let marques = [];   // occurrences d'une recherche
  let paire = [];     // délimiteur sous le curseur et son partenaire
  let suggestions = []; // formules probables hors des $ (dollars automatiques)
  let demande = 0;
  // Le calque est tenu paragraphe par paragraphe, aux mêmes coupes que
  // l'aperçu. Tout refaire à chaque frappe demandait au navigateur de reprendre
  // des milliers de spans ; ici, seul le paragraphe où l'on écrit est repris.
  let blocs = [];     // [{ texte, cle, html, noeud }]

  // Les marques sont posées dans la source entière : on garde celles qui
  // touchent le bloc et on les ramène à ses coordonnées, de sorte que l'état
  // d'un bloc ne dépende que de lui — c'est ce qui permet de le reconnaître
  // inchangé quand on tape ailleurs.
  const marquesDuBloc = (debut, fin) => {
    const locales = [];
    for (const m of [...marques, ...paire, ...suggestions]) {
      if (m.fin <= debut || m.debut >= fin) continue;
      locales.push({
        debut: Math.max(0, m.debut - debut),
        fin: Math.min(fin - debut, m.fin - debut),
        classe: m.classe,
      });
    }
    return locales;
  };

  const htmlDuBloc = (texte, locales) => {
    const morceaux = fusionner(colorer(texte), locales);
    // Deux morceaux voisins de mêmes classes ne font qu'un span. Sans cette
    // fusion, `x^2+y^2` en produit cinq, et un rendu de 20 000 caractères en
    // demandait plus de sept mille — autant de nœuds à construire par frappe.
    let html = '';
    let i = 0;
    while (i < morceaux.length) {
      const classes = morceaux[i].classes.join(' ');
      let borne = morceaux[i].fin;
      let j = i + 1;
      while (j < morceaux.length && morceaux[j].debut === borne && morceaux[j].classes.join(' ') === classes) {
        borne = morceaux[j].fin;
        j += 1;
      }
      html += `<span class="${classes}">${echapper(texte.slice(morceaux[i].debut, borne))}</span>`;
      i = j;
    }
    return html;
  };

  const peindre = () => {
    demande = 0;
    const source = champ.value;
    const coupes = decouperEnBlocs(source);
    for (let i = 0; i < coupes.length; i += 1) {
      const texte = source.slice(coupes[i].debut, coupes[i].fin);
      const locales = marquesDuBloc(coupes[i].debut, coupes[i].fin);
      const cle = JSON.stringify(locales);
      const vieux = blocs[i];
      // Ni le texte du bloc ni ses marques n'ont changé : on ne le recolore
      // même pas. C'est ce qui rend le coût d'une frappe proportionnel au
      // paragraphe où l'on écrit, et non à la longueur du rendu.
      if (vieux && vieux.texte === texte && vieux.cle === cle) continue;
      const html = htmlDuBloc(texte, locales);
      if (vieux) {
        vieux.texte = texte;
        vieux.cle = cle;
        if (vieux.html !== html) { vieux.noeud.innerHTML = html; vieux.html = html; }
      } else {
        const noeud = el('span', { class: 'cl-bloc', html });
        blocs[i] = { texte, cle, html, noeud };
        calque.insertBefore(noeud, queue);
      }
    }
    for (const trop of blocs.splice(coupes.length)) trop.noeud.remove();
    calque.scrollTop = champ.scrollTop;
    calque.scrollLeft = champ.scrollLeft;
  };

  // Regroupé sur un tour de boucle : une rafale de frappes ne repeint qu'une
  // fois. Pas `requestAnimationFrame` : il ne se déclenche jamais tant que la
  // fenêtre est masquée ou réduite, et le calque resterait en retard d'une
  // saisie entière au retour.
  const rafraichir = () => {
    if (demande) return;
    demande = setTimeout(peindre, 0);
  };

  const marquer = (occs, courante = -1) => {
    marques = occs.map((o, k) => ({
      debut: o.debut, fin: o.fin, classe: k === courante ? 'cl-trouve cl-courante' : 'cl-trouve',
    }));
    rafraichir();
  };

  // Le couple de délimiteurs à surligner, ou null. On ne repeint que si
  // quelque chose change : le curseur bouge à chaque frappe, pas la paire.
  const marquerPaire = (couple) => {
    const suite = couple ? couple.map((d) => ({ debut: d.debut, fin: d.fin, classe: 'cl-paire' })) : [];
    if (JSON.stringify(suite) === JSON.stringify(paire)) return;
    paire = suite;
    rafraichir();
  };

  const marquerSuggestions = (plages) => {
    const suite = plages.map((p) => ({ debut: p.debut, fin: p.fin, classe: 'cl-suggere' }));
    if (JSON.stringify(suite) === JSON.stringify(suggestions)) return;
    suggestions = suite;
    rafraichir();
  };

  champ.addEventListener('input', rafraichir);
  champ.addEventListener('scroll', () => {
    calque.scrollTop = champ.scrollTop;
    calque.scrollLeft = champ.scrollLeft;
  });
  peindre();
  return { calque, rafraichir, marquer, marquerPaire, marquerSuggestions };
}
