// Problèmes ouverts : ce que les mathématiques ne savent pas encore.
//
// On arrive sur les plus connus, énoncés visibles : l'écran se lit, il ne se
// déplie pas. Les cartes sont posées par paquets — quelques centaines de
// formules rendues d'un coup se sentiraient, surtout sur un téléphone.

import { el, clear, prose, debounce, formatDate } from '../ui.js';
import { lesProblemes } from '../state.js';
import { STATUTS, aPlat, filtrer, lienWiki } from '../components/problemes.js';

const PAQUET = 30;
// Gardé d'une visite à l'autre, le temps de la session : revenir d'un article
// ne doit pas faire perdre sa place.
const choix = { domaine: 'connus', statut: 'tous', texte: '' };

function carte(p) {
  const statut = STATUTS[p.statut || 'ouvert'];
  const lien = lienWiki(p);
  return el('article', { class: 'card pb-carte', dataset: { probleme: p.id } },
    el('div', { class: 'pb-tete' },
      el('h3', {}, p.nom),
      p.depuis ? el('span', { class: 'faint' }, String(p.depuis)) : null,
      el('span', { class: `tag ${statut.teinte}`.trim() }, statut.libelle)),
    prose(p.enonce, 'pb-enonce'),
    p.point ? prose(`**Où on en est.** ${p.point}`, 'pb-point') : null,
    el('div', { class: 'pb-pied' },
      el('span', { class: 'faint' }, p.nomDomaine),
      lien
        ? el('a', { href: lien.url, target: '_blank', rel: 'noopener noreferrer', class: 'pb-lien' }, lien.libelle)
        : el('span', { class: 'faint' }, 'Pas d\'article sur Wikipédia')));
}

export default function problemes({ host, param, setCrumbs }) {
  setCrumbs([{ label: 'Problèmes ouverts' }]);
  const domaines = lesProblemes();
  const tous = aPlat(domaines);

  host.append(el('h1', {}, 'Problèmes ouverts'));
  if (!tous.length) {
    host.append(el('div', { class: 'empty' }, 'La liste des problèmes est introuvable.'));
    return;
  }

  // Arrivée depuis la recherche globale : on montre le problème demandé.
  const vise = param ? tous.find((p) => p.id === param) : null;
  if (vise) Object.assign(choix, { domaine: vise.domaine, statut: 'tous', texte: vise.nom });

  const tombes = tous.filter((p) => p.statut === 'tombe').length;
  const releve = domaines.map((d) => d.releve).filter(Boolean).sort().pop();
  host.append(el('p', { class: 'muted pb-intro' },
    `${tous.length - tombes} problèmes de mathématiques sans solution établie, avec l'essentiel en quelques lignes`
    + (tombes ? `, et ${tombes} autres résolus récemment.` : '.')
    + (releve ? ` État relevé le ${formatDate(releve)} : les choses bougent vite, l'article lié peut en dire plus.` : '')));

  const champ = el('input', {
    type: 'search', class: 'pb-recherche', placeholder: 'Chercher un problème, un nom, un mot…', value: choix.texte,
    'aria-label': 'Chercher un problème',
  });
  const barreStatuts = el('div', { class: 'pill-row', role: 'group', 'aria-label': 'Statut' });
  const barreDomaines = el('div', { class: 'pill-row pb-domaines', role: 'group', 'aria-label': 'Domaine' });
  const bilan = el('div', { class: 'faint pb-bilan', 'aria-live': 'polite' });
  const liste = el('div', { class: 'pb-liste' });
  host.append(champ, barreDomaines, barreStatuts, bilan, liste);

  const pastille = (libelle, active, agir) => el('button', {
    type: 'button', class: `pill${active ? ' on' : ''}`, 'aria-pressed': String(active), onClick: agir,
  }, libelle);

  function peindre() {
    const cherche = !!choix.texte.trim();
    const compte = (reglage) => filtrer(tous, { ...choix, ...reglage }).length;

    // Sur téléphone cette ligne défile : la repeindre ne doit pas la ramener au début.
    const defile = barreDomaines.scrollLeft;
    clear(barreDomaines);
    const rayons = [['connus', 'Les plus connus'], ...domaines.map((d) => [d.id, d.titre]), ['tout', 'Tout']];
    for (const [id, titre] of rayons) {
      const n = filtrer(tous, { domaine: id, statut: choix.statut }).length;
      barreDomaines.append(pastille(`${titre} · ${n}`, !cherche && choix.domaine === id, () => {
        choix.domaine = id; choix.texte = ''; champ.value = ''; peindre();
      }));
    }
    barreDomaines.scrollLeft = defile;
    clear(barreStatuts);
    for (const [id, titre] of [['tous', 'Tous les statuts'], ...Object.entries(STATUTS).map(([k, s]) => [k, s.pluriel])]) {
      barreStatuts.append(pastille(`${titre} · ${compte({ statut: id })}`, choix.statut === id, () => {
        choix.statut = id; peindre();
      }));
    }

    const vus = filtrer(tous, choix);
    bilan.textContent = cherche
      ? `${vus.length} problème${vus.length > 1 ? 's' : ''} pour « ${choix.texte.trim()} », tous domaines confondus`
      : `${vus.length} problème${vus.length > 1 ? 's' : ''}`;
    clear(liste);
    if (!vus.length) { liste.append(el('div', { class: 'empty' }, 'Aucun problème ne correspond. Essaie un autre mot ou un autre statut.')); return; }
    let poses = 0;
    const suite = el('button', { type: 'button', class: 'btn pb-suite', onClick: () => poser() });
    function poser() {
      suite.remove();
      liste.append(...vus.slice(poses, poses + PAQUET).map(carte));
      poses = Math.min(vus.length, poses + PAQUET);
      if (poses < vus.length) { suite.textContent = `Afficher la suite (${vus.length - poses})`; liste.append(suite); }
    }
    poser();
  }

  champ.addEventListener('input', debounce(() => { choix.texte = champ.value; peindre(); }, 160));
  peindre();
}
