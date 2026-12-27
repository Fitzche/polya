import { el, clear, toast, formatDate, confirmDialog, modal } from '../ui.js';
import { S, api, save, saveNow, applyTheme, reloadContent, allNodes } from '../state.js';
import { statsPubliables } from '../classement.js';
import { normaliserDepot } from '../synchro.js';
import { cartePont } from '../components/carte-pont.js';
import { carteAgenda } from '../components/carte-agenda.js';
import {
  reglageSynchro, appareilParDefaut, synchroConfiguree, synchroniserAvecRetour, verifierSynchro, phraseBilan,
} from '../synchro-appareil.js';

// La version web n'a ni dossiers à ouvrir, ni raccourcis Windows, ni serveur de
// classement joignable : ces cartes n'y sont pas affichées.
const WEB = api.plateforme === 'web';

export default function reglages({ host, navigate, setCrumbs }) {
  setCrumbs([{ label: 'Réglages' }]);
  host.append(el('h1', {}, 'Réglages'));

  const field = (label, control, hint = null) => el('label', { class: 'field' },
    el('span', {}, label), control, hint ? el('div', { class: 'faint' }, hint) : null);

  // --- Profil
  const name = el('input', { type: 'text', placeholder: 'Ton prénom' });
  name.value = S.data.profile.name || '';
  name.addEventListener('input', () => { S.data.profile.name = name.value; save('profile'); });

  const level = el('select', {}, [
    ['2nde', 'Seconde'], ['1ere', 'Première'], ['tle-spe', 'Terminale spécialité'],
    ['tle-expertes', 'Terminale spé + maths expertes'], ['prepa1', 'Prépa 1re année'], ['prepa2', 'Prépa 2e année'],
  ].map(([v, t]) => el('option', { value: v, selected: S.data.profile.level === v }, t)));
  level.addEventListener('change', () => { S.data.profile.level = level.value; save('profile'); });

  const daily = el('input', { type: 'number', min: '5', max: '600', step: '5' });
  daily.value = String(S.data.profile.dailyGoalMinutes || 60);
  daily.addEventListener('change', () => { S.data.profile.dailyGoalMinutes = Number(daily.value) || 60; save('profile'); });

  const theme = el('select', {}, [['sombre', 'Sombre'], ['clair', 'Clair']]
    .map(([v, t]) => el('option', { value: v, selected: (S.data.profile.theme || 'sombre') === v }, t)));
  theme.addEventListener('change', () => { S.data.profile.theme = theme.value; save('profile'); applyTheme(); });

  host.append(el('div', { class: 'card' },
    el('h3', {}, 'Profil'),
    el('div', { class: 'grid grid-2' },
      field('Prénom', name),
      field('Niveau', level),
      field('Objectif quotidien (minutes)', daily),
      field('Thème', theme))));

  // --- Contenu
  const contentCard = el('div', { class: 'card' },
    el('h3', {}, 'Contenu pédagogique'),
    el('p', { class: 'faint' },
      `${S.content.index.size} notions · ${Object.keys(S.content.sheets).length} fiches · `
      + `${S.content.exercises.length} exercices · ${S.content.placement.length} questions de positionnement`),
    WEB ? null : el('div', { class: 'row' },
      el('button', { class: 'btn', onClick: async () => { await reloadContent(); toast('Contenu rechargé.'); navigate('reglages'); } }, 'Recharger le contenu'),
      el('button', { class: 'btn', onClick: async () => {
        const p = await api.app.paths();
        api.resources.open(p.contenuPerso);
      } }, 'Ouvrir le dossier contenu-perso')),
    WEB ? null : el('p', { class: 'faint' },
      'Tu peux ajouter tes propres notions, fiches et exercices en déposant des fichiers JSON dans '
      + 'data/contenu-perso/arbre, /fiches, /exercices ou /positionnement — même format que le contenu livré.'));

  if (S.content.errors?.length) {
    contentCard.append(el('div', { class: 'callout piege' },
      el('div', { class: 'callout-head' }, 'Fichiers illisibles'),
      el('ul', {}, S.content.errors.map((e) => el('li', {}, `${e.file} — ${e.message}`)))));
  }
  if (S.content.orphans?.length) {
    contentCard.append(el('div', { class: 'callout remarque' },
      el('div', { class: 'callout-head' }, 'Nœuds orphelins'),
      el('p', { class: 'faint' }, `Parent introuvable pour : ${S.content.orphans.join(', ')}`)));
  }
  host.append(contentCard);

  // --- Données
  const pathsBox = el('div', { class: 'mono faint' }, 'Chargement des chemins…');
  api.app.paths().then((p) => {
    clear(pathsBox);
    for (const [key, value] of Object.entries(p)) {
      pathsBox.append(el('div', { class: 'row tight' },
        el('span', { style: { width: '120px' } }, key),
        el('span', { class: 'grow', style: { flex: 1, wordBreak: 'break-all' } }, value),
        el('button', { class: 'btn btn-small', onClick: () => api.resources.open(value) }, 'Ouvrir')));
    }
  });

  host.append(carteSynchro(navigate));
  host.append(carteAgenda());
  if (!WEB) host.append(cartePont());
  if (!WEB) host.append(carteCarnet());
  if (!WEB) host.append(carteCompte());

  const poids = (o) => (o > 1024 * 1024
    ? `${(o / 1024 / 1024).toFixed(1).replace('.', ',')} Mo`
    : `${Math.max(1, Math.round(o / 1024))} Ko`);

  if (WEB) {
    host.append(el('div', { class: 'card' },
      el('h3', {}, 'Sauvegarde dans un fichier'),
      el('p', { class: 'muted' },
        'Tes données vivent dans ce navigateur. Un fichier de sauvegarde les met à l\'abri si tu vides '
        + 'le stockage du site ou changes de navigateur — la synchronisation, elle, les garde en plus sur ton dépôt.'),
      el('div', { class: 'row', style: { marginTop: '12px' } },
        el('button', {
          class: 'btn btn-primary',
          onClick: async () => { const x = await api.app.exportData(); if (x.ok) toast(`Sauvegarde téléchargée : ${x.fichier}`); },
        }, '⭳ Télécharger une sauvegarde'),
        el('button', {
          class: 'btn',
          onClick: async () => {
            if (!await confirmDialog('Restaurer une sauvegarde',
              'Les données de ce navigateur seront remplacées par celles du fichier.', { danger: true })) return;
            const x = await api.app.importData();
            if (x.erreur) return toast(`Échec : ${x.erreur}`, 'warn', 6000);
            if (!x.ok) return undefined;
            toast(`${x.collections} collection(s) restaurée(s).`);
            return setTimeout(() => api.app.restart(), 900);
          },
        }, '⭱ Restaurer'))));
  } else host.append(el('div', { class: 'card' },
    el('h3', {}, 'Sauvegarde et transfert'),
    el('p', { class: 'muted' },
      'Un fichier ', el('code', {}, '.polya'), ' contient tout : progression, maîtrise, révisions, '
      + 'objectifs, notes, brouillons de l\'éditeur et les fichiers déposés dans Ressources. '
      + 'C\'est ce qu\'il faut emporter pour changer de machine.'),
    el('div', { class: 'row', style: { marginTop: '12px' } },
      el('button', {
        class: 'btn btn-primary',
        onClick: async (e) => {
          const b = e.currentTarget;
          b.disabled = true;
          const r = await api.app.exportData();
          b.disabled = false;
          if (r.erreur) return toast(`Échec de la sauvegarde : ${r.erreur}`);
          if (!r.ok) return;
          toast(`Sauvegardé (${poids(r.octets)}) — ${r.fichiersDonnees} fichier(s) de données, `
            + `${r.fichiersRessources} ressource(s).`);
        },
      }, '⭳ Sauvegarder tout'),
      el('button', {
        class: 'btn',
        onClick: async () => {
          if (!await confirmDialog('Restaurer une sauvegarde',
            'Ta progression actuelle sera remplacée par celle du fichier. Une copie de '
            + 'l\'état présent est mise de côté avant, et l\'application redémarrera.',
            { danger: true })) return;
          const r = await api.app.importData();
          if (r.erreur) return toast(`Échec : ${r.erreur}`);
          if (!r.ok) return;
          const details = [`${r.cles} fichier(s) de données`];
          if (r.fichiersRessources) details.push(`${r.fichiersRessources} ressource(s)`);
          if (r.inconnues?.length) details.push(`ignoré : ${r.inconnues.join(', ')}`);
          modal('Sauvegarde restaurée', el('div', {},
            el('p', {}, details.join(' · ')),
            r.exporteLe ? el('p', { class: 'faint' }, `Sauvegarde du ${formatDate(r.exporteLe)}`) : null,
            el('p', { class: 'faint' }, `État précédent conservé dans ${r.refuge || 'les sauvegardes'}.`)),
          { actions: [{ label: 'Redémarrer maintenant', class: 'btn-primary', onClick: () => api.app.restart() }] });
        },
      }, '⭱ Restaurer une sauvegarde'),
      el('button', { class: 'btn', onClick: async () => { await api.store.backup(); toast('Instantané créé.'); } }, 'Instantané local')),
    el('p', { class: 'faint', style: { marginTop: '10px' } },
      'Un instantané local est une copie des seules données, gardée à côté de l\'application '
      + '(les 20 derniers). Il protège d\'une fausse manœuvre, pas d\'une perte de la machine.')));

  if (!WEB) host.append(el('div', { class: 'card' },
    el('h3', {}, 'Emplacement des fichiers'),
    pathsBox,
    el('div', { class: 'row', style: { marginTop: '12px' } },
      el('span', { class: 'spacer' }),
      el('button', { class: 'btn btn-danger', onClick: async () => {
        if (!await confirmDialog('Réinitialiser la progression',
          'Maîtrise, exercices, révisions, activité et objectifs seront effacés. Les ressources et notes sont conservées.', { danger: true })) return;
        S.data.mastery = {}; S.data.exercises = {}; S.data.reviews = {};
        S.data.activity = []; S.data.goals = []; S.data.sessions = [];
        S.data.placement = { runs: [] };
        S.data.profile.placementDone = false;
        for (const key of ['mastery', 'exercises', 'reviews', 'activity', 'goals', 'sessions', 'placement', 'profile']) await saveNow(key);
        toast('Progression réinitialisée.');
        location.reload();
      } }, 'Réinitialiser la progression'))));

  // --- Intégration Windows
  if (!WEB) host.append(el('div', { class: 'card' },
    el('h3', {}, 'Intégration Windows'),
    el('p', { class: 'faint' }, 'Crée un raccourci sur le Bureau et dans le menu Démarrer (épinglable à la barre des tâches).'),
    el('div', { class: 'row' },
      el('button', { class: 'btn btn-primary', onClick: async () => {
        const created = await api.app.createShortcuts();
        toast(`Raccourcis : ${created.join(' · ')}`, 'info', 6000);
      } }, 'Créer les raccourcis'),
      el('button', { class: 'btn', onClick: () => api.app.notify('Polya', 'Les notifications fonctionnent.') }, 'Tester une notification'))));

  // --- À propos
  const about = el('div', { class: 'card' }, el('h3', {}, 'À propos'), el('div', { class: 'faint' }, 'Chargement…'));
  api.app.version().then((v) => {
    clear(about);
    about.append(el('h3', {}, 'À propos'),
      el('p', { class: 'faint' }, v.electron
        ? `Polya ${v.app} · Electron ${v.electron} · Chromium ${v.chrome} · Node ${v.node}`
        : `Polya ${v.app} · version web (${v.construction || 'locale'})`),
      el('p', { class: 'faint' }, `Profil créé le ${formatDate(S.data.profile.createdAt)}.`));
  });
  host.append(about);
}

// --- Compte et classement -----------------------------------------------------
//
// Rien ne part d'ici tant que l'utilisateur n'a pas saisi une adresse et créé un
// compte, et l'écran montre exactement ce qui serait envoyé avant qu'il décide.

function carteCompte() {
  const carte = el('div', { class: 'card' });
  const peindre = () => {
    clear(carte);
    const compte = S.data.compte = S.data.compte || {
      pseudo: '', adresse: '', cle: '', auto: false, dernierEnvoi: null, dernierRang: null, dernierTotal: null,
    };
    const lie = !!(compte.adresse && compte.pseudo && compte.cle);

    const pseudo = el('input', { type: 'text', value: compte.pseudo, placeholder: 'ton pseudo', maxlength: '24' });
    const adresse = el('input', { type: 'text', value: compte.adresse, placeholder: 'exemple.fr:8787 ou http://192.168.1.20:8787' });
    if (lie) { pseudo.disabled = true; adresse.disabled = true; }

    const etat = el('div', { class: 'faint' });
    const majEtat = () => {
      clear(etat);
      if (!lie) return etat.append(el('span', {}, 'Aucun compte lié — rien n\'est envoyé.'));
      const bouts = [`Compte « ${compte.pseudo} » sur ${compte.adresse}`];
      if (compte.dernierEnvoi) bouts.push(`dernier envoi ${formatDate(compte.dernierEnvoi)}`);
      if (compte.dernierRang) bouts.push(`rang ${compte.dernierRang} sur ${compte.dernierTotal}`);
      etat.append(el('span', {}, bouts.join(' · ')));
    };

    const apercu = () => {
      const { details } = statsPubliables();
      return el('div', { class: 'envoi-apercu' }, details.map(([nom, valeur]) => el('div', { class: 'envoi-ligne' },
        el('span', { class: 'faint' }, nom), el('strong', {}, valeur))));
    };

    const creer = async () => {
      const nom = pseudo.value.trim();
      const url = adresse.value.trim();
      if (!nom || !url) return toast('Il faut un pseudo et une adresse.');
      const verif = await api.classement.verifierAdresse(url);
      if (!verif.ok) return toast(`Adresse refusée : ${verif.erreur}`);

      const ok = await confirmDialog('Créer le compte',
        `Polya va contacter ${verif.adresse} et y publier ton pseudo. `
        + 'Tes statistiques ne partiront qu\'ensuite, quand tu le demanderas.', { danger: false });
      if (!ok) return undefined;

      const cle = compte.cle || await api.classement.nouvelleCle();
      const r = await api.classement.inscrire({ adresse: verif.adresse, pseudo: nom, cle });
      if (!r.ok) return toast(`Échec : ${r.erreur}`);
      Object.assign(compte, { pseudo: r.pseudo, adresse: r.adresse, cle });
      await saveNow('compte');
      toast(r.repris ? 'Compte repris sur ce serveur.' : 'Compte créé.');
      peindre();
      return undefined;
    };

    const envoyer = async () => {
      const { stats } = statsPubliables();
      const r = await api.classement.publier({
        adresse: compte.adresse, pseudo: compte.pseudo, cle: compte.cle, stats,
      });
      if (!r.ok) return toast(`Échec de l'envoi : ${r.erreur}`);
      Object.assign(compte, {
        dernierEnvoi: new Date().toISOString(), dernierRang: r.rang, dernierTotal: r.total,
      });
      await saveNow('compte');
      toast(r.rang ? `Envoyé — rang ${r.rang} sur ${r.total}.` : 'Statistiques envoyées.');
      peindre();
      return undefined;
    };

    const auto = el('input', { type: 'checkbox', checked: compte.auto || null });
    auto.addEventListener('change', () => { compte.auto = auto.checked; save('compte'); });

    carte.append(
      el('h3', {}, 'Compte et classement'),
      el('p', { class: 'muted' },
        'Tu peux publier tes statistiques vers un serveur de classement, pour te comparer '
        + 'à d\'autres. C\'est facultatif, et rien n\'est envoyé tant que tu n\'as pas lié un compte.'),
      el('label', { class: 'field' }, el('span', {}, 'Pseudo'), pseudo),
      el('label', { class: 'field' }, el('span', {}, 'Adresse du serveur'), adresse,
        el('div', { class: 'faint' }, 'Celle que t\'a donnée la personne qui héberge le classement.')),
      etat,
      el('div', { class: 'row', style: { marginTop: '12px' } },
        lie ? null : el('button', { class: 'btn btn-primary', onClick: creer }, 'Créer le compte'),
        lie ? el('button', { class: 'btn btn-primary', onClick: envoyer }, '↥ Envoyer mes statistiques') : null,
        lie ? el('button', {
          class: 'btn',
          onClick: () => api.app.openExternal(compte.adresse),
        }, '↗ Voir le classement') : null,
        el('button', {
          class: 'btn',
          onClick: () => modal('Ce qui serait envoyé', el('div', {},
            apercu(),
            el('p', { class: 'faint', style: { marginTop: '12px' } },
              'Uniquement des totaux. Aucun nom de notion, aucune note, aucun brouillon, '
              + 'aucun texte que tu as écrit. Ton pseudo accompagne ces chiffres et sera '
              + 'visible de toute personne qui consulte le classement.')),
          { actions: [{ label: 'Fermer' }], width: '560px' }),
        }, '👁 Voir ce qui part'),
        el('span', { class: 'spacer' }),
        lie ? el('button', {
          class: 'btn btn-danger',
          onClick: async () => {
            if (!await confirmDialog('Délier le compte',
              'Polya cessera d\'envoyer quoi que ce soit. Les statistiques déjà publiées '
              + 'restent sur le serveur — c\'est à son hébergeur de les retirer.', { danger: true })) return;
            Object.assign(compte, { pseudo: '', adresse: '', cle: '', auto: false, dernierRang: null, dernierTotal: null });
            await saveNow('compte');
            peindre();
          },
        }, 'Délier') : null),
      lie ? el('label', { class: 'banc-case', style: { marginTop: '12px' } },
        auto, ' Envoyer aussi à la fin de chaque séance chronométrée') : '');
    majEtat();
  };
  peindre();
  return carte;
}

// --- Synchronisation entre appareils ---------------------------------------------
//
// Un dépôt GitHub privé sert de coffre. L'écran ne fait que trois choses :
// dire où est le coffre, confier le jeton qui l'ouvre, et lancer un échange.
// Le jeton saisi part aussitôt se faire chiffrer — il n'est jamais relu ni
// réaffiché, d'où le champ qui reste vide quand un jeton est déjà enregistré.

function carteSynchro(navigate) {
  const carte = el('div', { class: 'card', id: 'carte-synchro' });

  const peindre = async () => {
    const reglage = reglageSynchro();
    const jetonLa = await api.synchro.jetonPresent();
    const prete = await synchroConfiguree();
    clear(carte);

    const depot = el('input', { type: 'text', value: reglage.depot, placeholder: 'ton-pseudo/polya-donnees', spellcheck: 'false', autocapitalize: 'off' });
    const appareil = el('input', { type: 'text', value: reglage.appareil, placeholder: appareilParDefaut(), maxlength: '40' });
    const jeton = el('input', {
      type: 'password', autocomplete: 'off', spellcheck: 'false',
      placeholder: jetonLa ? 'Jeton enregistré — laisser vide pour le garder' : 'github_pat_…',
    });

    const etat = el('div', { class: 'faint', style: { marginTop: '10px' } });
    if (!prete) etat.textContent = 'Pas encore configurée — rien ne quitte cet appareil.';
    else if (reglage.erreur && (!reglage.dernier || reglage.erreur.date > reglage.dernier)) {
      etat.textContent = `Dernier essai en échec (${formatDate(reglage.erreur.date)}) : ${reglage.erreur.message}`;
      etat.style.color = 'var(--amber)';
    } else if (reglage.dernier) {
      etat.textContent = `Dernier échange le ${new Date(reglage.dernier).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' })}`
        + `${reglage.bilan ? ` — ${phraseBilan(reglage.bilan)}` : ''}.`;
    } else etat.textContent = 'Configurée, jamais encore synchronisée.';

    const enregistrer = async () => {
      const nom = normaliserDepot(depot.value);
      if (!nom) { toast('Le dépôt s\'écrit « proprietaire/depot » (ou colle son adresse GitHub).', 'warn', 6000); return false; }
      // Changer de dépôt, c'est repartir de zéro : les empreintes de l'ancien
      // n'auraient aucun sens pour le nouveau.
      if (nom !== reglage.depot) Object.assign(reglage, { bases: {}, dernier: null, bilan: null, erreur: null });
      reglage.depot = nom;
      reglage.appareil = appareil.value.trim();
      await saveNow('synchro');
      if (jeton.value.trim()) {
        const pose = await api.synchro.definirJeton(jeton.value);
        if (pose && pose.ok === false) { toast(`Jeton non enregistré : ${pose.erreur}`, 'warn', 7000); return false; }
      }
      return true;
    };

    const auto = el('input', { type: 'checkbox', checked: reglage.auto || null });
    auto.addEventListener('change', () => { reglageSynchro().auto = auto.checked; save('synchro'); });

    const ouvrir = (url) => () => api.app.openExternal(url);
    const notice = el('details', { class: 'reveal', open: prete ? null : true },
      el('summary', {}, 'Comment la mettre en place'),
      el('div', { class: 'reveal-body' },
        el('ol', { class: 'synchro-etapes' },
          el('li', {}, 'Crée sur GitHub un dépôt ', el('strong', {}, 'privé'), ' et vide, par exemple « polya-donnees ». ',
            el('a', { onClick: ouvrir('https://github.com/new') }, 'Créer un dépôt ↗')),
          el('li', {}, 'Crée un jeton d\'accès « fine-grained », limité à ', el('strong', {}, 'ce seul dépôt'),
            ', avec la permission ', el('strong', {}, 'Contents : Read and write'), '. ',
            el('a', { onClick: ouvrir('https://github.com/settings/personal-access-tokens/new') }, 'Créer un jeton ↗')),
          el('li', {}, 'Colle le nom du dépôt et le jeton ci-dessus, puis « Enregistrer et vérifier ».'),
          el('li', {}, 'Fais de même sur l\'autre appareil, avec le même dépôt. Un jeton par appareil est plus sûr : '
            + 'on peut en révoquer un sans toucher à l\'autre.')),
        el('p', { class: 'faint' }, WEB
          ? 'Dans un navigateur, le jeton est gardé dans le stockage du site, en clair : c\'est pour cela qu\'il doit être limité à ce seul dépôt.'
          : 'Sur cet ordinateur, le jeton est chiffré par Windows (DPAPI) : il n\'est lisible que par ton compte, sur cette machine.'),
        el('p', { class: 'faint' }, 'Sont synchronisés : progression, révisions et listes, carnet, documents, rendus, mur, objectifs, TeScIA. '
          + 'Restent sur l\'appareil : ses réglages, le compte de classement, les ressources fichiers et les arbres importés.')));

    carte.append(
      el('h3', {}, 'Synchronisation entre appareils'),
      el('p', { class: 'muted' },
        'Tes données sont rangées dans un dépôt GitHub privé qui t\'appartient, et chaque appareil s\'y met à jour. '
        + 'Si deux appareils ont modifié la même chose, la version la plus récente est gardée et l\'autre mise de côté.'),
      el('div', { class: 'grid grid-2' },
        el('label', { class: 'field' }, el('span', {}, 'Dépôt GitHub (privé)'), depot),
        el('label', { class: 'field' }, el('span', {}, 'Nom de cet appareil'), appareil)),
      el('label', { class: 'field' }, el('span', {}, 'Jeton d\'accès'), jeton),
      el('div', { class: 'row' },
        el('button', {
          class: 'btn',
          onClick: async (e) => {
            const b = e.currentTarget;
            b.disabled = true;
            try {
              if (!await enregistrer()) return;
              const acces = await verifierSynchro();
              if (!acces.prive) toast('Ce dépôt est public : la synchronisation le refusera. Passe-le en privé.', 'warn', 8000);
              else if (!acces.ecriture) toast('Accès en lecture seule : le jeton doit avoir « Contents : Read and write ».', 'warn', 8000);
              else toast(`Accès vérifié : dépôt privé « ${acces.depot} », écriture autorisée.`);
            } catch (err) {
              toast(`Vérification impossible : ${err.message}`, 'warn', 8000);
            } finally {
              b.disabled = false;
              peindre();
            }
          },
        }, 'Enregistrer et vérifier'),
        el('button', {
          class: 'btn btn-primary', disabled: prete ? null : true,
          onClick: async (e) => {
            const b = e.currentTarget;
            b.disabled = true;
            if (await enregistrer()) await synchroniserAvecRetour();
            peindre();
          },
        }, '⟳ Synchroniser maintenant'),
        el('span', { class: 'spacer' }),
        jetonLa ? el('button', {
          class: 'btn btn-danger',
          onClick: async () => {
            if (!await confirmDialog('Oublier le jeton',
              'Cet appareil ne pourra plus synchroniser tant qu\'un jeton n\'aura pas été saisi de nouveau. '
              + 'Tes données restent ici et sur le dépôt.', { danger: true })) return;
            await api.synchro.oublierJeton();
            peindre();
          },
        }, 'Oublier le jeton') : ''),
      el('label', { class: 'banc-case', style: { marginTop: '12px' } },
        auto, ' Synchroniser seule : à l\'ouverture, puis quand je quitte la fenêtre'),
      etat,
      notice);
  };

  peindre();
  return carte;
}

// --- Carnet : raccourci global ------------------------------------------------------------
//
// Le raccourci fait surgir le carnet même quand Polya n'est pas au premier plan.
// Windows peut le refuser — combinaison déjà prise par un autre logiciel — et
// on l'affiche tel qu'il est réellement, pas tel qu'on l'a demandé.

function carteCarnet() {
  const carte = el('div', { class: 'card' });
  const peindre = async () => {
    const r = await api.carnet.raccourci();
    clear(carte);
    const saisie = el('input', { type: 'text', class: 'mono', value: r.voulu, placeholder: r.defaut, spellcheck: 'false', style: { maxWidth: '260px' } });
    const etat = el('div', { class: 'faint', style: { marginTop: '8px' } });
    if (!r.voulu) etat.textContent = 'Raccourci désactivé.';
    else if (r.actif) etat.textContent = `Actif : ${r.actif} ouvre le carnet depuis n'importe quelle fenêtre, et le referme.`;
    else { etat.textContent = `« ${r.voulu} » n'a pas pu être pris : un autre logiciel l'utilise sans doute. Essaie une autre combinaison.`; etat.style.color = 'var(--amber)'; }
    const appliquer = async (valeur) => {
      const x = await api.carnet.definirRaccourci(valeur);
      if (!x.ok) { toast(`Raccourci refusé : ${x.erreur}.`, 'warn', 6000); return; }
      S.data.settings = { ...S.data.settings, carnetRaccourci: valeur };
      await saveNow('settings');
      peindre();
    };
    carte.append(
      el('h3', {}, 'Carnet'),
      el('p', { class: 'muted' }, 'Le carnet s\'ouvre dans sa propre fenêtre par un raccourci clavier global, pour noter quelque chose sans quitter ce que tu fais.'),
      el('div', { class: 'row' },
        saisie,
        el('button', { class: 'btn', onClick: () => appliquer(saisie.value.trim()) }, 'Appliquer'),
        el('button', { class: 'btn', onClick: () => appliquer(r.defaut) }, 'Par défaut'),
        el('button', { class: 'btn', onClick: () => appliquer('') }, 'Désactiver'),
        el('span', { class: 'spacer' }),
        el('button', { class: 'btn btn-primary', onClick: () => api.carnet.detacher() }, 'Ouvrir le carnet')),
      el('div', { class: 'faint', style: { marginTop: '8px' } }, 'Forme attendue : des touches reliées par « + », par exemple Control+Alt+N ou Alt+Shift+C.'),
      etat);
  };
  peindre();
  return carte;
}
