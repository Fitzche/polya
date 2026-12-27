// Réglages : l'emploi du temps de Pronote, par son export iCal.

import { el, clear, toast, modal, todayISO } from '../ui.js';
import { S, api } from '../state.js';
import { lireEmploiDuTemps, reporterEmploiDuTemps, actualiserEmploiDuTemps, noterReleve } from '../agenda.js';

const jourLisible = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' });

/** Montre ce qui a été lu avant de l'ajouter. Rend vrai si l'utilisateur accepte. */
function apercu(lu) {
  return new Promise((resoudre) => {
    const matieres = [...new Set(lu.elements.map((e) => e.titre))].sort((a, b) => a.localeCompare(b, 'fr'));
    modal('Cours trouvés', el('div', {},
      el('p', {}, `${lu.elements.length} cours, du ${jourLisible(lu.elements[0].date)} au ${jourLisible(lu.elements.at(-1).date)}.`),
      el('p', { class: 'muted' }, matieres.join(' · ')),
      lu.enVacances ? el('p', { class: 'faint' }, `${lu.enVacances} cours pendant les vacances laissé${lu.enVacances > 1 ? 's' : ''} de côté.`) : null,
      lu.ignores ? el('p', { class: 'faint' }, `${lu.ignores} évènement${lu.ignores > 1 ? 's' : ''} sans horaire fixe laissé${lu.ignores > 1 ? 's' : ''} de côté.`) : null), {
      actions: [
        { label: 'Annuler', onClick: () => resoudre(false) },
        { label: 'Ajouter au planning', class: 'btn-primary', onClick: () => resoudre(true) },
      ],
      onClose: () => resoudre(false),
    });
  });
}

/** Lit, montre, reporte. Rend faux si rien n'a été ajouté. */
async function proposer(texte) {
  let lu;
  try { lu = lireEmploiDuTemps(texte); } catch (e) { toast(e.message, 'warn', 6000); return false; }
  if (!lu.elements.length && lu.enVacances) { toast('Tous les cours de ce fichier tombent pendant les vacances : rien à ajouter.', 'warn', 6000); return false; }
  if (!lu.elements.length) { toast(`Aucun cours entre le ${jourLisible(todayISO())} et les quatre semaines qui suivent.`, 'warn', 6000); return false; }
  if (!(await apercu(lu))) return false;
  const b = await reporterEmploiDuTemps(lu);
  toast(`${b.ajoutes} cours ajoutés, ${b.modifies} modifiés.`, 'ok');
  return true;
}

export function carteAgenda() {
  const carte = el('div', { class: 'card', id: 'carte-agenda' });

  const peindre = async () => {
    const enregistre = api.agenda ? await api.agenda.present() : false;
    const suivi = S.data.settings.agenda || {};
    const fichier = el('input', { type: 'file', accept: '.ics,text/calendar', hidden: true });
    fichier.addEventListener('change', async () => {
      const f = fichier.files[0];
      fichier.value = '';
      if (f) await proposer(await f.text());
    });
    const lien = el('input', { type: 'text', placeholder: 'https://… ou webcal://…', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Lien iCal', style: { flex: 1 } });
    const enregistrer = async () => {
      const r = await api.agenda.relever(lien.value || ' ');
      if (r.erreur) { toast(r.erreur, 'warn', 6000); return; }
      if (!(await proposer(r.texte))) return;
      const d = await api.agenda.definir(lien.value);
      if (!d.ok) { toast(d.erreur, 'warn', 6000); return; }
      await noterReleve();
      peindre();
    };
    clear(carte);
    carte.append(...[
      el('h3', {}, 'Emploi du temps Pronote'),
      el('p', { class: 'muted' }, 'Pronote peut donner ton emploi du temps au format iCal. Polya en reprend la matière, l\'horaire et les cours annulés, sur quatre semaines, sauf pendant les vacances. '
        + 'Le nom des professeurs et les salles sont laissés de côté.'),
      el('div', { class: 'row' },
        el('button', { class: 'btn', onClick: () => fichier.click() }, 'Importer un fichier .ics'), fichier),
      api.agenda && !enregistre ? el('div', { class: 'row', style: { marginTop: '10px' } }, lien,
        el('button', { class: 'btn', onClick: enregistrer }, 'Suivre ce lien')) : null,
      enregistre ? el('div', { class: 'row', style: { marginTop: '10px' } },
        el('span', { class: 'faint', style: { flex: 1 } }, suivi.erreur ? suivi.erreur
          : `Lien suivi${suivi.dernier ? `, relevé le ${new Date(suivi.dernier).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' })}` : ''}.`),
        el('button', { class: 'btn btn-small', onClick: async () => { const r = await actualiserEmploiDuTemps(); toast(r.erreur || 'Emploi du temps à jour.', r.erreur ? 'warn' : 'ok'); peindre(); } }, 'Mettre à jour'),
        el('button', { class: 'btn btn-small', onClick: async () => { await api.agenda.oublier(); peindre(); } }, 'Oublier le lien')) : null,
      el('details', { class: 'reveal', style: { marginTop: '10px' } },
        el('summary', {}, 'Où trouver l\'export dans Pronote'),
        el('div', { class: 'reveal-body' },
          el('p', {}, 'Ouvre ton emploi du temps dans Pronote et cherche le bouton iCal. Il donne un fichier, à importer ici, ou un lien qui reste à jour.'),
          el('p', { class: 'faint' }, 'Pas de bouton ? C\'est l\'établissement qui choisit de l\'activer : il faut le lui demander. '
            + 'Le lien ouvre ton emploi du temps à qui le possède : ne le partage pas. Ici, il est chiffré et reste sur cet ordinateur.'))),
    ].filter(Boolean));
  };

  peindre();
  return carte;
}
