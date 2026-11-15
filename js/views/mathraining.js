import { el, clear, toast, formatDate, progressBar, modal } from '../ui.js';
import { S, api, save, logActivity, feedGoals } from '../state.js';

const STATE_TAG = { termine: 'accent', accessible: 'amber', verrouille: '', inconnu: '' };

export default function mathraining({ host, navigate, setCrumbs }) {
  setCrumbs([{ label: 'Mathraining' }]);
  const mr = S.data.mathraining || {};
  const zone = el('div', {});
  host.append(el('div', { class: 'row', style: { marginBottom: '14px' } },
    el('h1', { style: { margin: 0 } }, 'Mathraining'),
    el('span', { class: 'spacer' }),
    el('button', { class: 'btn', onClick: () => api.app.openExternal('https://www.mathraining.be/') }, 'Ouvrir le site')), zone);

  paint();

  async function paint() {
    // L'état de connexion demande un appel réseau : sans ce message, l'écran
    // reste vide pendant toute son attente et paraît cassé.
    clear(zone);
    zone.append(el('div', { class: 'card' },
      el('div', { class: 'row' },
        el('span', { class: 'tag' }, 'vérification…'),
        el('span', { class: 'muted' }, 'Interrogation de mathraining.be en cours.'))));

    const status = await api.mathraining.status().catch(() => ({ reachable: false, signedIn: false }));
    const hasCreds = await api.mathraining.hasCredentials();
    clear(zone);

    // --- Connexion
    const connCard = el('div', { class: 'card' });
    if (!status.reachable) {
      connCard.append(el('div', { class: 'row' },
        el('span', { class: 'tag rose' }, 'hors ligne'),
        el('span', { class: 'muted' }, 'Le site est injoignable. Vérifie ta connexion.')));
    } else if (status.signedIn) {
      connCard.append(el('div', { class: 'row' },
        el('span', { class: 'tag accent' }, 'connecté'),
        el('div', { class: 'grow' },
          el('div', { class: 'title' }, status.displayName || `Utilisateur ${status.userId}`),
          el('div', { class: 'faint' }, mr.lastSync ? `dernière synchro : ${formatDate(mr.lastSync)}` : 'jamais synchronisé')),
        el('button', { class: 'btn btn-primary', id: 'do-sync' }, '⟳ Synchroniser'),
        el('button', { class: 'btn', onClick: async () => { await api.mathraining.signOut(); toast('Session fermée.'); paint(); } }, 'Se déconnecter')));
    } else {
      const email = el('input', { type: 'email', placeholder: 'Adresse e-mail Mathraining' });
      const password = el('input', { type: 'password', placeholder: 'Mot de passe' });
      const remember = el('input', { type: 'checkbox' });
      remember.checked = true;

      const submit = async () => {
        if (!email.value || !password.value) return toast('Renseigne tes identifiants.', 'error');
        btn.disabled = true;
        btn.textContent = 'Connexion…';
        const res = await api.mathraining.signIn(email.value.trim(), password.value, remember.checked);
        btn.disabled = false;
        btn.textContent = 'Se connecter';
        if (res.ok) { toast('Connecté à Mathraining.'); paint(); }
        else toast(res.error || 'Échec de la connexion.', 'error', 5000);
      };
      const btn = el('button', { class: 'btn btn-primary', onClick: submit }, 'Se connecter');
      password.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });

      connCard.append(
        el('h3', {}, 'Connexion'),
        el('p', { class: 'faint' },
          'Les identifiants ne quittent jamais cette machine : ils sont envoyés directement à mathraining.be, '
          + 'et, si tu coches la case, stockés chiffrés par Windows (DPAPI) — seul ton compte Windows peut les relire.'),
        el('div', { class: 'grid grid-2' }, email, password),
        el('label', { class: 'row', style: { margin: '10px 0' } }, remember, el('span', {}, 'Retenir mes identifiants (chiffrés)')),
        el('div', { class: 'row' }, btn,
          el('button', { class: 'btn', onClick: async () => {
            const res = await api.mathraining.signInInteractive();
            if (res.ok) { toast('Connecté.'); paint(); } else toast('Connexion non aboutie.', 'warn');
          } }, 'Ouvrir la page de connexion'),
          hasCreds ? el('button', { class: 'btn btn-danger', onClick: async () => {
            await api.mathraining.forgetCredentials(); toast('Identifiants effacés.'); paint();
          } }, 'Oublier les identifiants enregistrés') : null));
    }
    zone.append(connCard);

    const syncBtn = connCard.querySelector('#do-sync');
    if (syncBtn) {
      syncBtn.addEventListener('click', async () => {
        syncBtn.disabled = true;
        syncBtn.textContent = 'Synchronisation…';
        const before = S.data.mathraining?.stats?.points ?? null;
        const res = await api.mathraining.sync();
        if (!res.ok) { toast(res.error || 'Échec de la synchronisation.', 'error', 5000); syncBtn.disabled = false; syncBtn.textContent = '⟳ Synchroniser'; return; }
        S.data.mathraining = {
          ...S.data.mathraining,
          account: res.account, lastSync: res.lastSync, stats: res.stats,
          chapters: res.chapters, diagnostics: res.diagnostics,
        };
        const gained = before !== null && res.stats.points !== null ? res.stats.points - before : 0;
        if (gained > 0) {
          const entry = logActivity('mathraining', { points: gained, label: `${gained} points gagnés sur Mathraining` });
          feedGoals(entry);
        }
        save('mathraining');
        toast(`Synchronisé : ${res.chapters.length} chapitres lus${gained > 0 ? `, +${gained} points` : ''}.`);
        paint();
      });
    }

    // --- Statistiques
    const stats = S.data.mathraining?.stats;
    if (stats) {
      zone.append(el('div', { class: 'grid grid-4', style: { marginTop: '14px' } },
        el('div', { class: 'stat violet' },
          el('div', { class: 'label' }, 'Points'),
          el('div', { class: 'value' }, stats.points != null ? String(stats.points) : '—'),
          el('div', { class: 'sub' }, stats.rank ? `rang ${stats.rank}` : '')),
        el('div', { class: 'stat accent' },
          el('div', { class: 'label' }, 'Chapitres terminés'),
          el('div', { class: 'value' }, `${stats.chaptersDone}`),
          el('div', { class: 'sub' }, `sur ${stats.chaptersTotal}`)),
        el('div', { class: 'stat blue' },
          el('div', { class: 'label' }, 'Exercices résolus'),
          el('div', { class: 'value' }, `${stats.exercisesSolved}`),
          el('div', { class: 'sub' }, `sur ${stats.exercisesTotal}`)),
        el('div', { class: 'stat amber' },
          el('div', { class: 'label' }, 'Avancement'),
          el('div', { class: 'value' }, stats.exercisesTotal ? `${Math.round(100 * stats.exercisesSolved / stats.exercisesTotal)}%` : '—'),
          el('div', { class: 'sub' }, 'des exercices du site'))));

      const secCard = el('div', { class: 'card', style: { marginTop: '14px' } },
        el('div', { class: 'card-title' }, el('h3', {}, 'Progression par section')));
      for (const s of stats.bySection) {
        secCard.append(el('div', { class: 'bar-row' },
          el('span', {}, s.name),
          el('div', { class: 'bar-track' }, el('div', { class: 'bar-fill', style: { width: `${s.total ? 100 * s.solved / s.total : 0}%` } })),
          el('span', { class: 'faint nowrap' }, `${s.solved}/${s.total}`)));
      }
      zone.append(secCard);
    }

    // --- Chapitres
    const chapters = S.data.mathraining?.chapters || [];
    if (chapters.length) {
      const bySection = new Map();
      for (const c of chapters) {
        if (!bySection.has(c.sectionName)) bySection.set(c.sectionName, []);
        bySection.get(c.sectionName).push(c);
      }
      const card = el('div', { class: 'card', style: { marginTop: '14px' } },
        el('div', { class: 'card-title' }, el('h3', {}, 'Chapitres')));
      for (const [section, list] of bySection) {
        card.append(el('h4', { style: { marginTop: '14px' } }, section));
        const table = el('table', { class: 'data' },
          el('thead', {}, el('tr', {},
            el('th', {}, 'Chapitre'), el('th', {}, 'Théorie'), el('th', {}, 'Exercices'), el('th', {}, 'État'), el('th', {}, ''))));
        const tbody = el('tbody', {});
        for (const c of list) {
          tbody.append(el('tr', {},
            el('td', {}, c.title),
            el('td', {}, String(c.theories.length)),
            el('td', {}, `${c.solvedCount}/${c.questionCount}`),
            el('td', {}, el('span', { class: `tag ${STATE_TAG[c.state] || ''}` }, c.state)),
            el('td', {}, el('button', { class: 'btn btn-small', onClick: () => api.mathraining.openChapter(c.id) }, 'Ouvrir'))));
        }
        table.append(tbody);
        card.append(table);
      }
      zone.append(card);
    } else if (status.signedIn) {
      zone.append(el('div', { class: 'empty' }, 'Lance une synchronisation pour récupérer ta progression.'));
    }

    // --- Diagnostic
    const diag = S.data.mathraining?.diagnostics;
    if (diag?.length) {
      zone.append(el('details', { class: 'reveal', style: { marginTop: '14px' } },
        el('summary', {}, 'Diagnostic de la dernière synchronisation'),
        el('div', { class: 'reveal-body' },
          el('p', { class: 'faint' }, 'Le site n\'expose pas d\'API : la lecture se fait par analyse des pages. '
            + 'Si un compteur reste vide, les pages brutes sont conservées dans data/mathraining-cache pour ajuster l\'analyse.'),
          el('pre', { class: 'mono faint', style: { whiteSpace: 'pre-wrap' }, text: JSON.stringify(diag, null, 2) }))));
    }
  }
}
