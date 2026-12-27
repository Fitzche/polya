// Point d'entrée : amorçage, routeur, chrome de l'application.
import { boot, S, api, save, logActivity, feedGoals, dueCards, subscribe, emit, arbresActifs } from './state.js';
import { el, clear, toast, pad2, debounce, modal } from './ui.js';
import { fermerPleinEcran } from './components/plein-ecran.js';
import { boutonEspace, basculerEspace, appliquerEspace } from './components/espace.js';
import { statsPubliables, compteConfigure } from './classement.js';
import { poserIcones } from './icones.js';
import {
  synchroConfiguree, synchroniserAvecRetour, synchroEnCours, demarrerSynchroAutomatique, reglageSynchro,
} from './synchro-appareil.js';

import dashboard from './views/dashboard.js';
import arbre from './views/arbre.js';
import exercices from './views/exercices.js';
import revisions from './views/revisions.js';
import objectifs from './views/objectifs.js';
import positionnement from './views/positionnement.js';
import editeur from './views/editeur.js';
import banc from './views/banc.js';
import arbres from './views/arbres.js';
import mathraining from './views/mathraining.js';
import ressources from './views/ressources.js';
import statistiques from './views/statistiques.js';
import reglages from './views/reglages.js';
import recherche from './views/recherche.js';
import parcours from './views/parcours.js';
import mur from './views/mur.js';
import tescia from './views/tescia.js';
import problemes from './views/problemes.js';
import python from './views/python.js';
import carnet, { FENETRE_CARNET } from './views/carnet.js';
import documents from './views/documents.js';
import listes from './views/listes.js';
import planning, { nombreAConfirmer } from './views/planning.js';
import { brancherPont } from './pont-navigateur.js';
import { brancherAgenda } from './agenda.js';
import { positionDeReprise } from './parcours.js';

const VIEWS = {
  dashboard, arbre, parcours, mur, tescia, python, carnet, documents, listes, planning, exercices, revisions, objectifs,
  positionnement, editeur, banc, arbres, mathraining, ressources, statistiques, reglages, recherche, problemes,
};

const viewHost = document.getElementById('view');
const crumbs = document.getElementById('crumbs');

// La version web (téléphone, navigateur) ne propose ni l'arbre des savoirs ni
// les cours, et deux écrans n'y ont aucun moyen d'exister : Mathraining refuse
// les requêtes venues d'une autre page, et les ressources sont des fichiers de
// l'ordinateur. Le contenu, lui, reste chargé — les exercices et les révisions
// s'y rattachent. Ce sont les écrans qu'on retire, pas les données.
export const SUR_LE_WEB = api.plateforme === 'web';
// L'écran TeScIA y est, mais sans les sujets officiels : le site est public, il ne
// reçoit que les exercices écrits pour Polya (`tools/construire-web.js`).
const BUREAU_SEULEMENT = ['arbre', 'arbres', 'parcours', 'mathraining', 'ressources'];
const horsPortee = (route) => SUR_LE_WEB && BUREAU_SEULEMENT.includes(route);

export function navigate(route, param = null) {
  // Un lien vers une notion ou un cours, depuis un écran qui existe ici : on
  // le dit, plutôt que de renvoyer à l'accueil sans explication.
  if (horsPortee(route)) { toast('Cet écran se consulte sur l\'ordinateur.'); return; }
  // La fenêtre détachée du carnet ne montre que lui.
  if (FENETRE_CARNET && route !== 'carnet') return;
  const hash = param ? `#${route}/${encodeURIComponent(param)}` : `#${route}`;
  if (location.hash === hash) render();
  else location.hash = hash;
}

export function setCrumbs(parts) {
  clear(crumbs);
  parts.forEach((part, i) => {
    if (i) crumbs.append(el('span', { class: 'sep' }, '›'));
    if (part.route) {
      crumbs.append(el('a', { onClick: () => navigate(part.route, part.param) }, part.label));
    } else {
      crumbs.append(el('span', { class: i === parts.length - 1 ? 'current' : '' }, part.label));
    }
  });
}

// --- Raccourcis clavier ------------------------------------------------------

// Une lettre seule suffit, ce qui n'est possible que si l'on ignore toute frappe
// destinée à un champ : sans ce garde-fou, écrire « analyse » dans une note
// déclencherait cinq navigations.
const RACCOURCIS = [
  { touche: 'd', route: 'dashboard', libelle: 'Tableau de bord' },
  { touche: 'a', route: 'arbre', libelle: 'Arbre des savoirs' },
  { touche: 'c', route: 'planning', libelle: 'Planning (calendrier)' },
  { touche: 'e', route: 'exercices', libelle: 'Exercices' },
  { touche: 'r', route: 'revisions', libelle: 'Révisions' },
  { touche: 'o', route: 'objectifs', libelle: 'Objectifs' },
  { touche: 'p', route: 'positionnement', libelle: 'Test de positionnement' },
  { touche: 'l', route: 'editeur', libelle: 'Éditeur LaTeX' },
  { touche: 'm', route: 'mur', libelle: 'Mur' },
  { touche: 't', route: 'tescia', libelle: 'Entraînement TeScIA et Avenir' },
  { touche: 'b', route: 'banc', libelle: 'Banc d\'essai' },
  { touche: 's', route: 'statistiques', libelle: 'Statistiques' },
];

const AUTRES_RACCOURCIS = [
  ['Ctrl + K', 'Rechercher'],
  ['Ctrl + Maj + L', 'Élargir ou réduire l\'espace de travail'],
  ['F', 'Lire en plein écran (depuis l\'arbre)'],
  ['Échap', 'Fermer le plein écran, une fenêtre ou la recherche'],
  ['?', 'Afficher cette aide'],
];

const dansUnChamp = (cible) => !!cible && (
  cible.isContentEditable
  || ['INPUT', 'TEXTAREA', 'SELECT'].includes(cible.tagName)
);

function raccourcis(e, search) {
  if (e.ctrlKey || e.altKey || e.metaKey) return;
  if (dansUnChamp(e.target)) return;
  if (document.getElementById('modal-root')?.hidden === false) return;

  if (e.key === '?') { e.preventDefault(); aideRaccourcis(); return; }

  const found = RACCOURCIS.find((r) => r.touche === e.key.toLowerCase() && !horsPortee(r.route));
  if (found) {
    e.preventDefault();
    search.blur();
    navigate(found.route);
    return;
  }

  // « F » agit sur l'écran courant plutôt que de naviguer : c'est le bouton
  // « Plein écran » du panneau ouvert, s'il existe.
  if (e.key.toLowerCase() === 'f') {
    const bouton = [...document.querySelectorAll('#view button')]
      .find((b) => /Plein écran/.test(b.textContent));
    if (bouton) { e.preventDefault(); bouton.click(); }
  }
}

function aideRaccourcis() {
  const ligne = ([t, l]) => el('div', { class: 'row critere' },
    el('kbd', {}, t), el('span', { class: 'grow' }, l));
  modal('Raccourcis clavier',
    el('div', {},
      el('div', { class: 'faint', style: { marginBottom: '8px' } }, 'Navigation'),
      ...RACCOURCIS.filter((r) => !horsPortee(r.route)).map((r) => ligne([r.touche.toUpperCase(), r.libelle])),
      el('div', { class: 'faint', style: { margin: '14px 0 8px' } }, 'Actions'),
      ...AUTRES_RACCOURCIS.map(ligne),
      el('p', { class: 'faint', style: { marginTop: '14px' } },
        'Les raccourcis à une seule touche sont ignorés pendant la saisie dans un champ.')),
    { actions: [{ label: 'Fermer' }], width: '460px' });
}

function parseHash() {
  if (FENETRE_CARNET) return { route: 'carnet', param: null };
  const raw = location.hash.replace(/^#/, '') || 'dashboard';
  const [route, ...rest] = raw.split('/');
  const connue = VIEWS[route] && !horsPortee(route);
  return { route: connue ? route : 'dashboard', param: connue && rest.length ? decodeURIComponent(rest.join('/')) : null };
}

let currentRoute = null;

async function render() {
  const { route, param } = parseHash();
  // La lecture en plein écran est posée sur <body>, donc elle survivrait à un
  // changement d'écran et masquerait l'application avec un contenu périmé.
  fermerPleinEcran();
  currentRoute = route;
  for (const item of document.querySelectorAll('.nav-item, .bm-item[data-route]')) {
    item.classList.toggle('active', item.dataset.route === route);
  }
  const actifSecondaire = document.querySelector('#nav-secondaire .nav-item.active');
  if (actifSecondaire) {
    const sec = document.getElementById('nav-secondaire');
    if (sec.hidden) { sec.hidden = false; document.getElementById('nav-plus')?.setAttribute('aria-expanded', 'true'); }
  }
  // Sur téléphone, la barre latérale est un tiroir : choisir un écran le referme.
  document.body.classList.remove('tiroir-ouvert');
  const voile = document.getElementById('voile');
  if (voile) voile.hidden = true;
  clear(viewHost);
  viewHost.classList.remove('no-pad');
  viewHost.scrollTop = 0;
  try {
    await VIEWS[route]({ host: viewHost, param, navigate, setCrumbs });
  } catch (err) {
    console.error(err);
    viewHost.append(el('div', { class: 'card' },
      el('h2', {}, 'Erreur d\'affichage'),
      el('pre', { class: 'mono faint', text: String(err && err.stack || err) })));
  }
  refreshBadges();
}

function refreshBadges() {
  // Une entrée de navigation peut manquer — la version web en retire —, et son
  // badge avec elle.
  const badge = (id, n) => { const e = document.getElementById(id); if (e) e.textContent = n > 0 ? String(n) : ''; };
  badge('badge-revisions', dueCards().length);
  badge('badge-objectifs', S.data.goals.filter((g) => !g.done && (!g.due || g.due <= new Date().toISOString().slice(0, 10))).length);
  // Révisions et tâches passées, pas encore confirmées.
  badge('badge-planning', nombreAConfirmer());
  // Étapes restantes du parcours : la reprise doit se voir sans ouvrir l'écran.
  const p = S.data.parcours;
  const reste = p?.etapes?.length ? p.etapes.length - positionDeReprise(p, S.data.mastery, p.options?.seuil ?? 70) : 0;
  badge('badge-parcours', reste);
}

// --- Chronomètre de séance ---------------------------------------------------

const timer = { running: false, startedAt: null, elapsed: 0, label: '', nodeId: null, handle: null };

function timerText() {
  const total = Math.floor(timer.elapsed / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h ? `${h}:${pad2(m)}:${pad2(s)}` : `${pad2(m)}:${pad2(s)}`;
}

function tickTimer() {
  if (timer.running) timer.elapsed = Date.now() - timer.startedAt;
  const texte = timerText();
  document.getElementById('timer-display').textContent = texte;
  // Le chronomètre vit dans la barre latérale, que l'espace élargi escamote :
  // une séance lancée deviendrait invisible, donc facile à oublier en marche.
  // Ce second afficheur la garde sous les yeux, et ne se montre que dans ce cas.
  const mini = document.getElementById('timer-mini');
  if (mini) {
    mini.textContent = texte;
    mini.hidden = !timer.handle;
  }
}

export function startSession(label = 'Séance libre', nodeId = null) {
  timer.running = true;
  timer.startedAt = Date.now() - timer.elapsed;
  timer.label = label;
  timer.nodeId = nodeId;
  document.getElementById('timer-label').textContent = label;
  document.getElementById('timer-toggle').textContent = 'Pause';
  document.getElementById('timer-stop').disabled = false;
  if (!timer.handle) timer.handle = setInterval(tickTimer, 1000);
  tickTimer();
}

function pauseSession() {
  timer.running = false;
  document.getElementById('timer-toggle').textContent = 'Reprendre';
}

async function stopSession() {
  const minutes = Math.round(timer.elapsed / 60000);
  timer.running = false;
  timer.elapsed = 0;
  clearInterval(timer.handle);
  timer.handle = null;
  document.getElementById('timer-toggle').textContent = 'Démarrer';
  document.getElementById('timer-stop').disabled = true;
  document.getElementById('timer-label').textContent = 'Aucune séance';
  tickTimer();

  if (minutes < 1) { toast('Séance trop courte pour être enregistrée.', 'warn'); return; }
  S.data.sessions.push({
    id: `ses-${Date.now().toString(36)}`,
    label: timer.label,
    nodeId: timer.nodeId,
    minutes,
    endedAt: new Date().toISOString(),
  });
  save('sessions');
  const activity = logActivity('seance', { minutes, ref: timer.nodeId, label: timer.label });
  feedGoals(activity);
  toast(`Séance enregistrée : ${minutes} min.`);
  emit('session');
  if (currentRoute === 'dashboard') render();
  refreshBadges();
  envoiAutomatique();
}

// Publication automatique au classement, si et seulement si l'utilisateur a lié
// un compte **et** coché l'option. Un échec reste silencieux : le réseau ne doit
// pas venir interrompre une séance de travail qui vient de bien se terminer.
async function envoiAutomatique() {
  const compte = S.data.compte;
  if (!compte?.auto || !compteConfigure()) return;
  try {
    const { stats } = statsPubliables();
    const r = await api.classement.publier({
      adresse: compte.adresse, pseudo: compte.pseudo, cle: compte.cle, stats,
    });
    if (!r.ok) return;
    Object.assign(compte, {
      dernierEnvoi: new Date().toISOString(), dernierRang: r.rang, dernierTotal: r.total,
    });
    save('compte');
    if (r.rang) toast(`Classement mis à jour — rang ${r.rang} sur ${r.total}.`);
  } catch { /* hors ligne : on réessaiera au prochain envoi */ }
}

// --- Synchronisation : le bouton de la barre du haut ----------------------------
//
// Il dit d'un coup d'œil où l'on en est — pas configurée, à jour, en cours, en
// échec — et lance un échange. Pas configurée, il mène aux réglages.
function brancherSynchro() {
  const bouton = document.getElementById('btn-synchro');
  if (!bouton) return;
  // La fenêtre du carnet n'a pas de barre du haut : c'est la fenêtre
  // principale qui synchronise.
  if (FENETRE_CARNET) return;
  const peindre = async () => {
    const reglage = reglageSynchro();
    const prete = await synchroConfiguree();
    const enEchec = prete && reglage.erreur && (!reglage.dernier || reglage.erreur.date > reglage.dernier);
    bouton.classList.toggle('tourne', synchroEnCours());
    bouton.classList.toggle('alerte', !!enEchec);
    bouton.classList.toggle('eteint', !prete);
    bouton.title = !prete ? 'Synchronisation entre appareils — à configurer dans les Réglages'
      : synchroEnCours() ? 'Synchronisation en cours…'
        : enEchec ? `Dernière synchronisation en échec : ${reglage.erreur.message}`
          : 'Synchroniser mes appareils maintenant';
  };
  bouton.addEventListener('click', async () => {
    if (!await synchroConfiguree()) { navigate('reglages'); toast('La synchronisation se configure ici, dans « Synchronisation entre appareils ».', 'info', 5000); return; }
    await synchroniserAvecRetour();
  });
  subscribe((raison) => { if (raison === 'synchro:etat') peindre(); });
  peindre();
  demarrerSynchroAutomatique();
}

// --- Amorçage ---------------------------------------------------------------

async function main() {
  await boot();
  document.documentElement.dataset.plateforme = SUR_LE_WEB ? 'web' : 'bureau';
  document.body.classList.toggle('fenetre-carnet', FENETRE_CARNET);
  if (FENETRE_CARNET) document.title = 'Carnet — Polya';
  if (SUR_LE_WEB) {
    for (const item of document.querySelectorAll('.nav-item')) {
      if (BUREAU_SEULEMENT.includes(item.dataset.route)) item.remove();
    }
    document.getElementById('btn-sync')?.remove();
  }

  // Les entrées de navigation sont des <a> sans href : elles ne sont donc ni
  // focalisables au clavier ni annoncées comme des liens. On les déclare
  // explicitement, sans quoi l'application est inutilisable sans souris —
  // le halo de focus ajouté en CSS n'avait rien à mettre en évidence.
  poserIcones();
  for (const item of document.querySelectorAll('.nav-item, .bm-item[data-route]')) {
    item.setAttribute('role', 'link');
    item.setAttribute('tabindex', '0');
    item.addEventListener('click', () => navigate(item.dataset.route));
    item.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); navigate(item.dataset.route); }
    });
  }
  document.getElementById('nav')?.setAttribute('aria-label', 'Navigation principale');

  // Entrées secondaires repliées sous « Plus » : l'application se présente
  // comme un espace de travail, pas comme un sommaire. L'état est retenu.
  const plus = document.getElementById('nav-plus');
  const secondaire = document.getElementById('nav-secondaire');
  // Le chevron tourne par la feuille de style, sur `aria-expanded`.
  const deplierPlus = (ouvert) => {
    secondaire.hidden = !ouvert;
    plus.setAttribute('aria-expanded', ouvert ? 'true' : 'false');
  };
  deplierPlus(!!S.data.settings?.navPlusOuvert);
  plus.addEventListener('click', () => {
    const ouvert = secondaire.hidden;
    deplierPlus(ouvert);
    S.data.settings = { ...S.data.settings, navPlusOuvert: ouvert };
    save('settings');
  });

  // Tiroir de navigation des écrans étroits : le bouton de la barre du haut et
  // l'entrée « Menu » de la barre du bas l'ouvrent, le voile le referme.
  const tiroir = (ouvert) => {
    document.body.classList.toggle('tiroir-ouvert', ouvert);
    document.getElementById('voile').hidden = !ouvert;
  };
  document.getElementById('btn-menu').addEventListener('click', () => tiroir(!document.body.classList.contains('tiroir-ouvert')));
  document.getElementById('bm-menu').addEventListener('click', () => tiroir(true));
  document.getElementById('voile').addEventListener('click', () => tiroir(false));

  document.getElementById('timer-toggle').addEventListener('click', () => {
    if (timer.running) pauseSession();
    else startSession(timer.label || 'Séance libre', timer.nodeId);
  });
  document.getElementById('timer-stop').addEventListener('click', stopSession);

  const search = document.getElementById('global-search');
  search.addEventListener('input', debounce(() => {
    const q = search.value.trim();
    if (q.length >= 2) navigate('recherche', q);
    else if (currentRoute === 'recherche') navigate('dashboard');
  }, 260));

  document.getElementById('btn-sync')?.addEventListener('click', () => navigate('mathraining'));
  brancherSynchro();

  // Élargissement de l'espace de travail : le bouton se pose entre la recherche
  // et la synchronisation, et l'état enregistré est rétabli au démarrage.
  const actions = document.querySelector('.topbar-actions');
  actions?.insertBefore(boutonEspace(), document.getElementById('btn-synchro'));
  document.getElementById('timer-mini')?.addEventListener('click', () => basculerEspace(false));
  appliquerEspace();

  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey && e.key.toLowerCase() === 'k') { e.preventDefault(); search.focus(); search.select(); }
    // Combinaison à modificateurs, et non une lettre seule : le mode large sert
    // d'abord pendant la rédaction, donc il doit répondre depuis le champ de
    // saisie — là où les raccourcis à une touche sont justement neutralisés.
    if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'l') { e.preventDefault(); basculerEspace(); }
    if (e.key === 'Escape' && document.activeElement === search) search.blur();
    raccourcis(e, search);
  });

  window.addEventListener('hashchange', render);
  api.on('polya:navigate', (route) => navigate(route === 'seance' ? 'dashboard' : route));
  api.on('polya:espace', () => basculerEspace());
  subscribe(() => refreshBadges());
  // La fenêtre détachée du carnet ne tient pas le planning : une seule répond.
  if (!FENETRE_CARNET) { brancherPont(); brancherAgenda(); }
  // Des collections viennent d'arriver d'un autre appareil : l'écran affiché
  // est repeint sur les nouvelles données.
  subscribe((raison) => { if (raison === 'synchro') render(); });

  if (S.content.errors.length) {
    console.warn('Contenu : fichiers illisibles', S.content.errors);
    toast(`${S.content.errors.length} fichier(s) de contenu illisibles — voir Réglages.`, 'warn', 6000);
  }

  await render();

  // Première ouverture : la bibliothèque, pour choisir ses arbres — un profil
  // neuf n'en a aucun d'actif, le test de positionnement n'aurait rien à demander.
  if (!S.data.profile.onboarded) {
    S.data.profile.onboarded = true;
    save('profile');
    if (!SUR_LE_WEB && !FENETRE_CARNET) navigate('arbres');
  }
}

main().catch((err) => {
  console.error(err);
  document.getElementById('view').innerHTML =
    `<div class="card"><h2>Impossible de démarrer</h2><pre class="mono faint">${String(err && err.stack || err)}</pre></div>`;
});

export { render, timer };
