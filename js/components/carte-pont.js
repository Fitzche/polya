// Réglages : relier Polya au navigateur, et comment installer l'extension.

import { el, clear, toast } from '../ui.js';
import { S, api, saveNow, subscribe } from '../state.js';

export function cartePont() {
  const carte = el('div', { class: 'card', id: 'carte-pont' });

  const peindre = async () => {
    const etat = await api.pont.etat();
    const actif = el('input', { type: 'checkbox', checked: S.data.settings.pontNavigateur ? true : null });
    actif.addEventListener('change', async () => {
      S.data.settings = { ...S.data.settings, pontNavigateur: actif.checked };
      await saveNow('settings');
      const r = await api.pont.activer(actif.checked);
      if (r.erreur) toast(r.erreur, 'warn', 6000);
      peindre();
    });
    const quand = (iso) => new Date(iso).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' });
    const vu = etat.echanges.prevision;
    clear(carte);
    carte.append(
      el('h3', {}, 'Planning et Prévision'),
      el('p', { class: 'muted' }, 'Une petite extension pour Edge reporte ici le planning que tu affiches dans Prévision. Elle lit, et ne change rien là-bas.'),
      el('label', { class: 'banc-case' }, actif, ' Relier Polya au navigateur'),
      el('div', { class: 'faint', style: { marginTop: '10px' } }, etat.erreur ? etat.erreur
        : !etat.actif ? 'Liaison fermée.'
          : vu ? `Dernière lecture le ${quand(vu)}.`
            : etat.presente ? 'Extension reliée, rien lu pour l\'instant. Affiche ton planning dans Prévision, en vue 3 j ou Sem., et actualise la page.'
              : 'Liaison ouverte, l\'extension ne s\'est pas encore présentée.'),
      el('details', { class: 'reveal', open: etat.actif && !vu && !etat.presente ? true : null },
        el('summary', {}, 'Installer l\'extension dans Edge'),
        el('div', { class: 'reveal-body' },
          el('ol', { class: 'synchro-etapes' },
            el('li', {}, 'Dans Edge, ouvre l\'adresse ', el('strong', {}, 'edge://extensions'), '.'),
            el('li', {}, 'Active ', el('strong', {}, 'Mode développeur'), '.'),
            el('li', {}, 'Clique sur ', el('strong', {}, 'Charger l\'extension non empaquetée'), ' et choisis ce dossier : ',
              el('code', {}, etat.dossier), ' ', el('a', { onClick: () => api.pont.ouvrirDossier() }, 'Ouvrir le dossier')),
            el('li', {}, 'Affiche ton planning dans Prévision, en vue ', el('strong', {}, '3 j'), ' ou ', el('strong', {}, 'Sem.'), ' : les jours que tu ouvres sont reportés.')),
          el('p', { class: 'faint' }, 'Une seule fois suffit : les mises à jour de Polya mettent aussi l\'extension à jour. '
            + 'Elle ne retient que l\'intitulé, le jour et l\'horaire, et ne parle qu\'à Polya, sur cet ordinateur.'))));
  };

  // L'état change pendant qu'on regarde la carte : première prise de contact, lecture.
  const arreter = subscribe((raison) => {
    if (raison !== 'pont') return;
    if (carte.isConnected) peindre(); else arreter();
  });
  peindre();
  return carte;
}
