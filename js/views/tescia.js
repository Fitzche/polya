// Entraînement TeScIA : composer une copie sur un sujet réel ou sur un exercice
// d'entraînement, la rendre, la noter, et repartir vers la leçon quand une
// question a raté.
//
// Trois écrans : la liste (un onglet pour les exercices d'entraînement, un pour
// les questions rapides — voir `tescia-rapide.js` —, un par concours pour les sujets officiels et leurs notes), la composition, et la correction — où, pour un exercice
// d'entraînement, chaque question a son corrigé, la fiche des notions qu'elle
// mobilise et trois exercices similaires à faire sur place, tous repliés. La
// copie en cours est enregistrée à chaque réponse : fermer l'application au
// milieu d'une épreuve ne perd rien.
//
// Les sujets du concours Avenir ne sont pas dans Polya : ils appartiennent au
// concours. L'élève a le PDF d'origine d'un côté (`voletEnonce`), et de l'autre
// une feuille-réponse numérotée comme lui. Un tel sujet se reconnaît à son
// champ `pdf` ; ses questions n'ont pas d'énoncé, seulement un intitulé qui
// dit de quoi elles parlent — montré à la correction, pas pendant l'épreuve —
// et une explication.

import { el, clear, prose, toast, formatDate, modal, confirmDialog, progressBar } from '../ui.js';
import { S, save, api, lesSujets, sujetTescia, exerciceEntrainement, node, ficheDe } from '../state.js';
import {
  corriger, corrigerQuestion, parExercice, parNotion, questionsDe, progression, dureeMinutes, penaliteQcm, baremeDe, BAREME,
} from '../components/tescia.js';
import { carteEntrainement, lesExercices, EPREUVES_ENT, NIVEAUX, pastilles } from './tescia-entrainement.js';
import { carteRapide, ecranRapide, serieRapideEnCours, nbRapides } from './tescia-rapide.js';

const LETTRES = ['A', 'B', 'C', 'D', 'E', 'F'];
const NATURE = {
  qcm: { court: 'M', titre: 'choix multiple' },
  brute: { court: 'L', titre: 'réponse brute' },
  redige: { court: 'R', titre: 'réponse rédigée' },
};

// Les concours dont Polya a les annales, et leurs épreuves. Un sujet sans champ
// `concours` est un sujet TeScIA. `origine` : d'où viennent les réponses — c'est
// ce qu'on répond à qui les conteste.
const CONCOURS = [
  {
    id: 'tescia',
    nom: 'TeScIA',
    onglet: 'Sujets TeScIA',
    dossier: 'tescia',
    series: [
      { id: 'MG', titre: 'Mathématiques générales', sous: 'épreuve 1' },
      { id: 'MGA', titre: 'Mathématiques générales avancées', sous: 'épreuve 2, option B' },
      { id: 'ME', titre: 'Mathématiques expertes', sous: 'épreuve 2, option A' },
    ],
    pied: 'Les réponses des QCM viennent des corrigés officiels de l\'AORES, case par case. '
      + 'Les réponses brutes (L) aussi, sauf pour 2026 : l\'AORES n\'a publié que le corrigé des QCM cette '
      + 'année-là, celles-là ont donc été établies puis vérifiées par le calcul. Quelques corrigés officiels '
      + 'contiennent une erreur : Polya compte alors juste la réponse exacte, et la correction le signale. '
      + 'Le barème, lui, est une convention de Polya. Si une réponse te paraît fausse, le bouton « Contester » '
      + 'de la correction te permet de la signaler.',
    origine: (q) => (q.type === 'qcm'
      ? 'Cette réponse est relevée sur le corrigé officiel de l\'AORES (la case noircie). '
        + 'Une erreur de relevé ou de transcription de l\'énoncé reste possible.'
      : 'Réponse relevée sur la feuille-réponse officielle de l\'AORES — sauf pour les sujets 2026, '
        + 'dont seul le corrigé des QCM a été publié : celles-là ont été établies puis vérifiées par le calcul.'),
  },
  {
    id: 'avenir',
    nom: 'Concours Avenir',
    onglet: 'Concours Avenir',
    dossier: 'avenir',
    series: [
      { id: 'actuel', titre: 'Programme actuel', sous: 'depuis 2021' },
      { id: 'ancien', titre: 'Ancien programme de terminale S', sous: 'jusqu\'en 2020 : quelques questions sortent du programme actuel' },
    ],
    pied: 'Ces sujets appartiennent au concours Avenir : Polya n\'en contient pas le texte. L\'énoncé est le PDF '
      + 'd\'origine, que tu récupères à la source et qui reste sur ton ordinateur. Les questions de Python sont '
      + 'retirées de la feuille-réponse. Chaque réponse a été établie en résolvant la question, puis comparée à la '
      + 'grille officielle ; les explications sont écrites pour Polya. Le barème est celui imprimé en tête de '
      + 'l\'épreuve ; la note sur 20 en est une conversion.',
    origine: (q, s) => (s.sansGrille
      ? 'Aucune grille officielle n\'a été trouvée pour cette session : la réponse a été établie en résolvant la question.'
      : 'La réponse a été établie en résolvant la question, puis comparée à la grille officielle du concours : elles concordent. '
        + 'Une erreur de report reste possible.'),
  },
];
const concoursDe = (s) => CONCOURS.find((c) => c.id === (s?.concours || 'tescia')) || CONCOURS[0];
const points = (x) => String(Math.round(x * 100) / 100).replace('.', ',').replace('-', '−');

// L'onglet ouvert, retenu d'une fois sur l'autre. Ouvrir un sujet ou un exercice
// le choisit aussi : en revenant à la liste, on retombe au même endroit.
const reglages = () => {
  if (!S.data.tesciaSerie || typeof S.data.tesciaSerie !== 'object') S.data.tesciaSerie = {};
  return S.data.tesciaSerie;
};
function choisirOnglet(id) {
  if (reglages().onglet === id) return;
  reglages().onglet = id;
  save('tesciaSerie');
}

const etatDe = (id) => {
  S.data.tescia = S.data.tescia || {};
  S.data.tescia[id] = S.data.tescia[id] || { encours: null, copies: [] };
  return S.data.tescia[id];
};
const enregistrer = () => save('tescia');

/** Le premier ancêtre qui défile vraiment — à défaut, la page. */
function defileurDe(noeud) {
  for (let p = noeud?.parentElement; p; p = p.parentElement) {
    if (p.scrollHeight > p.clientHeight && /(auto|scroll)/.test(getComputedStyle(p).overflowY)) return p;
  }
  return document.scrollingElement || document.documentElement;
}

export default function tescia({ host, param, navigate, setCrumbs }) {
  const zone = el('div', {});
  host.append(zone);

  // Ce qu'on compose : un sujet officiel, ou un exercice d'entraînement. Même
  // composition, même correction ; l'entraînement y ajoute ses corrigés, et ne
  // montre la réponse attendue qu'à la demande.
  const officiel = (idSujet) => ({
    s: sujetTescia(idSujet), cle: idSujet, ent: false,
    composer: `sujet/${idSujet}`, correction: `copie/${idSujet}`,
  });
  const entrainement = (nom) => {
    const s = exerciceEntrainement(nom);
    return { s, cle: s.id, ent: true, nom, composer: `exo/${nom}`, correction: `exo-copie/${nom}` };
  };

  const [route, id] = String(param || '').split('/');
  if (route === 'sujet' && sujetTescia(id)) composer(officiel(id));
  else if (route === 'copie' && sujetTescia(id)) corrigerCopie(officiel(id));
  else if (route === 'exo' && exerciceEntrainement(id)) composer(entrainement(id));
  else if (route === 'exo-copie' && exerciceEntrainement(id)) corrigerCopie(entrainement(id));
  else if (route === 'rapide' && (id === 'bilan' ? S.data.tesciaSerie?.rapide?.dernier?.reponses?.length : serieRapideEnCours())) {
    choisirOnglet('rapide');
    ecranRapide({ zone, param: id, navigate, setCrumbs });
  } else {
    if (route === 'rapide') choisirOnglet('rapide');
    liste();
  }

  // --- Écran 1 : les sujets
  function liste() {
    setCrumbs([{ label: 'TeScIA' }]);
    clear(zone);
    const sujets = lesSujets();
    const nbExercices = lesExercices().length;

    zone.append(el('div', { class: 'row', style: { marginBottom: '6px' } },
      el('h1', { style: { margin: 0 } }, 'Entraînement aux concours'),
      el('span', { class: 'spacer' }),
      el('button', { class: 'btn btn-small', onClick: aide }, '? Barème')));

    const nbCourtes = nbRapides();
    if (!sujets.length && !nbExercices && !nbCourtes) {
      zone.append(el('div', { class: 'empty' }, el('div', { class: 'big' }, '⏱'), el('h2', {}, 'Aucun sujet'),
        el('p', {}, 'Les sujets se rangent dans content/tescia/, un fichier par épreuve.')));
      return;
    }

    const presents = CONCOURS.filter((c) => sujets.some((s) => concoursDe(s) === c));
    const onglets = [
      nbExercices ? { id: 'exercices', texte: `Exercices d'entraînement (${nbExercices})` } : null,
      nbCourtes ? { id: 'rapide', texte: `Questions rapides (${nbCourtes})` } : null,
      ...presents.map((c) => ({ id: c.id, texte: `${c.onglet} (${sujets.filter((s) => concoursDe(s) === c).length})` })),
    ].filter(Boolean);
    const ouvert = (onglets.find((o) => o.id === reglages().onglet) || onglets[0]).id;
    zone.append(el('div', { class: 'pill-row tescia-onglets' }, onglets.map((o) => el('button', {
      class: `pill${o.id === ouvert ? ' on' : ''}`, dataset: { onglet: o.id },
      onClick: () => { choisirOnglet(o.id); liste(); },
    }, o.texte))));

    // S'entraîner sans consommer les annales : les exercices écrits pour Polya.
    if (ouvert === 'exercices' || ouvert === 'rapide') {
      zone.append((ouvert === 'rapide' ? carteRapide : carteEntrainement)({ navigate }));
      // La version web ne contient que ce qui est écrit pour Polya.
      if (!sujets.length) {
        zone.append(el('p', { class: 'faint', style: { marginTop: '14px' } }, 'Les sujets officiels des concours se composent dans l\'application pour ordinateur.'));
      }
      return;
    }

    // Les sujets officiels d'un concours, rangés par épreuve.
    const choisi = presents.find((c) => c.id === ouvert);

    // Les notes du concours affiché : elles ne se comparent pas d'un barème à l'autre.
    // Dans l'ordre où les copies ont été rendues, pas dans celui des sujets.
    const p = progression(sujets.filter((s) => concoursDe(s) === choisi).flatMap((s) => etatDe(s.id).copies)
      .sort((a, b) => String(a.date).localeCompare(String(b.date))));
    if (p.nombre) {
      zone.append(el('div', { class: 'card travail', style: { margin: '10px 0 14px' } },
        el('div', { class: 'card-title' }, el('h3', {}, `Tes notes — ${choisi.nom}`),
          el('span', { class: 'faint' }, `${p.nombre} copie(s)`)),
        el('div', { class: 'grid grid-4' },
          mesure(`${p.moyenne}/20`, 'moyenne'),
          mesure(`${p.meilleure}/20`, 'meilleure'),
          mesure(`${p.derniere}/20`, 'dernière'),
          mesure(p.evolution === null ? '—' : `${p.evolution > 0 ? '+' : ''}${p.evolution}`, 'évolution', 'depuis la première'))));
    }

    for (const serie of choisi.series) {
      const siens = sujets.filter((s) => concoursDe(s) === choisi && s.serie === serie.id);
      if (!siens.length) continue;
      zone.append(el('h3', { class: 'tescia-serie' }, serie.titre, el('span', { class: 'faint' }, ` — ${serie.sous}`)));
      zone.append(el('div', { class: 'grid grid-2' }, siens.map(carteSujet)));
    }

    zone.append(el('p', { class: 'faint', style: { marginTop: '14px' } }, choisi.pied));
  }

  function carteSujet(s) {
    const e = etatDe(s.id);
    const pr = progression(e.copies);
    const nb = questionsDe(s).length;
    const max = baremeDe(s)?.aTraiter;
    const enCours = e.encours && Object.keys(e.encours.reponses || {}).length;
    return el('div', { class: 'card' },
      el('div', { class: 'card-title' },
        el('h3', {}, s.titre),
        pr.derniere !== null ? el('span', { class: `tag ${pr.meilleure >= 12 ? 'accent' : ''}` }, `${pr.derniere}/20`) : el('span', { class: 'tag' }, 'jamais fait')),
      el('div', { class: 'faint' }, `${s.date} · ${s.duree} min · ${nb} questions${max && max < nb ? ` (${max} à traiter)` : ''} · ${s.exercices.length} ${s.pdf ? 'thèmes' : 'exercices'}`),
      pr.nombre > 1 ? el('div', { class: 'faint', style: { marginTop: '4px' } }, `${pr.nombre} copies · moyenne ${pr.moyenne}/20 · meilleure ${pr.meilleure}/20`) : null,
      el('div', { class: 'row', style: { marginTop: '10px', gap: '6px' } },
        el('button', { class: 'btn btn-small btn-primary', onClick: () => navigate('tescia', `sujet/${s.id}`) },
          enCours ? '➟ Reprendre la copie' : '▸ Composer'),
        e.copies.length ? el('button', { class: 'btn btn-small', onClick: () => navigate('tescia', `copie/${s.id}`) }, 'Dernière correction') : null,
        el('span', { class: 'spacer' }),
        e.copies.length ? el('button', {
          class: 'carte-bouton', title: 'Effacer l\'historique de ce sujet',
          onClick: async () => {
            if (!await confirmDialog('Effacer l\'historique ?', `${e.copies.length} copie(s) de « ${s.titre} ». Les énoncés ne sont pas touchés.`, { danger: true })) return;
            e.copies = [];
            enregistrer();
            liste();
          },
        }, '✕') : null));
  }

  // Déclarée par `function` et non par `const` : l'aiguillage de route, en tête
  // de la vue, appelle `liste()` et `corrigerCopie()` avant que le corps de la
  // fonction n'ait atteint cette ligne. Un `const` serait encore en zone morte
  // et la vue tomberait en « Cannot access 'mesure' before initialization » —
  // seulement une fois qu'une copie existe, d'où un bug invisible à profil neuf.
  function mesure(valeur, libelle, sous = null) {
    return el('div', { class: 'stat' },
      el('div', { class: 'label' }, libelle),
      el('div', { class: 'value' }, String(valeur)),
      sous ? el('div', { class: 'sub' }, sous) : null);
  }

  function aide() {
    modal('Barème', el('div', {},
      el('p', { class: 'muted' }, 'L\'énoncé officiel indique qu\'une réponse fausse à un QCM retire des points, '
        + 'et que cocher plusieurs cases donne zéro, mais il ne publie pas les coefficients. Le barème ci-dessous '
        + 'est donc une convention de Polya, choisie pour respecter cet esprit.'),
      el('div', { class: 'row critere' }, el('kbd', {}, 'M · juste'), el('span', { class: 'grow' }, `+${BAREME.qcmJuste} point`)),
      el('div', { class: 'row critere' }, el('kbd', {}, 'M · faux'), el('span', { class: 'grow' }, `−1/(n−1) point, soit ${penaliteQcm(5).toFixed(2)} pour 5 choix et ${penaliteQcm(3).toFixed(2)} pour 3 — répondre au hasard rapporte zéro en moyenne`)),
      el('div', { class: 'row critere' }, el('kbd', {}, 'M · blanc'), el('span', { class: 'grow' }, '0 — ne jamais répondre au hasard')),
      el('div', { class: 'row critere' }, el('kbd', {}, 'L'), el('span', { class: 'grow' }, '+1 si juste, 0 sinon. Une forme équivalente est acceptée : 1/2 vaut 0,5.')),
      el('div', { class: 'row critere' }, el('kbd', {}, 'R'), el('span', { class: 'grow' }, 'auto-évaluation de 0 à 1 : l\'application ne corrige pas une rédaction.')),
      el('p', { class: 'faint', style: { marginTop: '10px' } }, 'La note sur 20 se calcule sur le total du sujet, pas sur les seules questions traitées.'),
      lesSujets().some((s) => s.concours === 'avenir')
        ? el('p', { class: 'faint' }, 'Concours Avenir : c\'est le barème imprimé en tête de chaque épreuve, rappelé quand tu composes. '
          + 'Seules 45 questions sont à traiter ; la note sur 20 se calcule sur ces 45-là.') : null),
    { actions: [{ label: 'Fermer' }], width: '620px' });
  }

  // --- Écran 2 : composer
  function composer(src) {
    const { s } = src;
    const e = etatDe(src.cle);
    if (!e.encours) e.encours = { reponses: {}, auto: {}, debut: new Date().toISOString() };
    const c = e.encours;
    choisirOnglet(src.ent ? 'exercices' : concoursDe(s).id);
    setCrumbs([{ label: src.ent ? 'TeScIA' : concoursDe(s).nom, route: 'tescia' }, { label: s.titre }]);
    clear(zone);

    const questions = questionsDe(s);
    const bareme = baremeDe(s);
    const aCompter = questions.filter((q) => !q.neutralisee);
    const aTraiter = Math.min(bareme?.aTraiter || aCompter.length, aCompter.length);
    const compteur = el('span', { class: 'tag' });
    const majCompteur = () => {
      const n = aCompter.filter((q) => c.reponses[q.id] !== undefined && c.reponses[q.id] !== '').length;
      const enTrop = Math.max(0, n - aTraiter);
      compteur.textContent = enTrop ? `${n} / ${aTraiter} : ${enTrop} de trop` : `${n} / ${aTraiter} traitées`;
      compteur.classList.toggle('rose', enTrop > 0);
      compteur.title = enTrop ? `Seules les ${aTraiter} premières réponses comptent, dans l'ordre du sujet.` : '';
    };

    // Le temps écoulé, à côté de la durée de l'épreuve. L'horloge s'arrête quand
    // l'écran est quitté.
    const chrono = el('span', { class: 'tag' });
    const majChrono = () => {
      const min = dureeMinutes(c.debut);
      chrono.textContent = `⏱ ${min} / ${s.duree} min`;
      chrono.classList.toggle('rose', min > s.duree);
    };
    majChrono();
    const horloge = setInterval(() => { if (chrono.isConnected) majChrono(); else clearInterval(horloge); }, 15000);

    const entete = src.ent
      ? `${EPREUVES_ENT[s.epreuve]?.court || s.epreuve} · niveau ${NIVEAUX[s.niveau] || '?'} ${pastilles(s.niveau)} · ${s.duree} minutes visées · commencé ${formatDate(c.debut)}`
      : `${s.duree} minutes · commencé ${formatDate(c.debut)}`;
    zone.append(el('div', { class: 'row', style: { marginBottom: '4px' } },
      el('div', { class: 'grow' }, el('h1', { style: { margin: 0 } }, s.titre),
        el('div', { class: 'faint' }, entete)),
      chrono,
      compteur,
      el('button', {
        class: 'btn btn-danger btn-small',
        onClick: async () => {
          if (!await confirmDialog('Abandonner cette copie ?', 'Les réponses saisies seront perdues.', { danger: true })) return;
          e.encours = null;
          enregistrer();
          navigate('tescia');
        },
      }, 'Abandonner'),
      el('button', { class: 'btn btn-primary', onClick: () => rendre(src) }, '✓ Rendre la copie')));

    zone.append(el('p', { class: 'faint' },
      (bareme ? `Barème : ${points(bareme.juste)} point${bareme.juste > 1 ? 's' : ''} par réponse juste, ${points(bareme.faux)} par réponse fausse, 0 sans réponse. ` : '')
      + (aTraiter < aCompter.length ? `Traite ${aTraiter} questions au choix sur les ${aCompter.length} : au-delà, seules les ${aTraiter} premières comptent. ` : '')
      + 'Tes réponses sont enregistrées au fur et à mesure : tu peux fermer et reprendre. '
      + 'Ne réponds jamais au hasard à un QCM — une erreur coûte des points, une case vide n\'en coûte aucun.'));

    if (s.pdf) {
      const volet = voletEnonce(s);
      zone.append(el('div', { class: 'avec-enonce' }, volet.noeud, el('div', { class: 'feuille' },
        s.exercices.map((ex) => themeDeFeuille(ex, c, majCompteur, volet.aller)),
        el('div', { class: 'row', style: { justifyContent: 'center', margin: '16px 0 40px' } },
          el('button', { class: 'btn btn-primary', onClick: () => rendre(src) }, '✓ Rendre la copie')))));
      majCompteur();
      return;
    }

    for (const [i, ex] of s.exercices.entries()) {
      const bloc = el('div', { class: 'card tescia-exercice' });
      // Un exercice d'entraînement porte le titre de la page : inutile de le répéter.
      if (!src.ent) bloc.append(el('h2', { style: { marginTop: 0 } }, ex.titre));
      if (ex.enonce) bloc.append(prose(ex.enonce));
      for (const q of ex.questions) bloc.append(carteQuestion(q, c, majCompteur));
      zone.append(bloc);
      if (i === s.exercices.length - 1) {
        zone.append(el('div', { class: 'row', style: { justifyContent: 'center', margin: '16px 0 40px' } },
          el('button', { class: 'btn btn-primary', onClick: () => rendre(src) }, '✓ Rendre la copie')));
      }
    }
    majCompteur();
  }

  // La feuille-réponse d'un thème : un numéro, quatre lettres. Les questions
  // retirées gardent leur ligne, pour qu'on les saute dans le PDF.
  function themeDeFeuille(ex, c, apres, aller) {
    const lignes = [
      ...ex.questions.map((q) => ({ n: numeroDe(q), q })),
      ...(ex.retirees || []).map((r) => ({ n: r.n, motif: r.motif })),
    ].sort((a, b) => a.n - b.n);
    return el('div', { class: 'card feuille-theme' }, el('h3', {}, ex.titre), lignes.map(({ n, q, motif }) => {
      if (!q) {
        return el('div', { class: 'feuille-ligne retiree' }, el('span', { class: 'feuille-num' }, String(n)),
          el('span', { class: 'faint' }, `retirée — ${motif}`));
      }
      const lettres = LETTRES.slice(0, q.choix.length).map((lettre, k) => el('button', {
        class: 'feuille-lettre',
        title: `Question ${n}, réponse ${lettre}`,
        onClick: () => {
          if (c.reponses[q.id] === k) delete c.reponses[q.id]; else c.reponses[q.id] = k;
          peindre();
          enregistrer();
          apres();
        },
      }, lettre));
      const peindre = () => lettres.forEach((b, k) => b.classList.toggle('on', c.reponses[q.id] === k));
      peindre();
      return el('div', { class: 'feuille-ligne', dataset: { question: q.id } }, boutonNumero(q, aller), lettres,
        q.neutralisee ? el('span', { class: 'faint' }, 'neutralisée') : null);
    }));
  }

  function numeroDe(q) { return Number(String(q.id).replace(/\D/g, '')); }

  function boutonNumero(q, aller, classe = '') {
    return el('button', { class: `feuille-num ${classe}`, title: `Voir la question dans le sujet (page ${q.page})`, onClick: () => aller(q.page) },
      String(numeroDe(q)));
  }

  // Le PDF d'origine d'un sujet, affiché par le lecteur de Chromium. Tant qu'il
  // n'est pas là, de quoi l'obtenir : à la source, sur le disque, ou dans le
  // navigateur.
  function voletEnonce(s) {
    const noeud = el('div', { class: 'volet-enonce' });
    let cadre = null;
    let adresse = null;
    // Le lecteur ne suit pas un simple changement d'ancre : on recharge le
    // cadre à la page voulue. Le fichier est local, c'est immédiat.
    const aller = (page) => {
      if (!cadre) return;
      const neuf = el('iframe', { class: 'volet-cadre', title: `Énoncé — ${s.titre}`, src: `${adresse}#page=${page}&navpanes=0&view=FitH` });
      cadre.replaceWith(neuf);
      cadre = neuf;
    };
    const lancer = (action) => async (ev) => {
      const boutons = [...noeud.querySelectorAll('button')];
      const libelle = ev.currentTarget.textContent;
      const bouton = ev.currentTarget;
      boutons.forEach((b) => { b.disabled = true; });
      bouton.textContent = 'Un instant…';
      const r = await action();
      if (r?.ok) { peindre(r); return; }
      boutons.forEach((b) => { b.disabled = false; });
      bouton.textContent = libelle;
      if (!r?.annule) toast(r?.erreur || 'Échec.', 'error');
    };
    const peindre = (etat) => {
      clear(noeud);
      cadre = null;
      if (etat?.present) {
        adresse = etat.url;
        cadre = el('iframe', { class: 'volet-cadre', title: `Énoncé — ${s.titre}`, src: `${adresse}#navpanes=0&view=FitH` });
        noeud.append(cadre, el('div', { class: 'row tight volet-pied' },
          etat.conforme ? null : el('span', { class: 'tag amber', title: 'Le fichier n\'est pas celui d\'après lequel la feuille-réponse a été faite : vérifie que c\'est bien cette session et ce sujet.' }, 'PDF différent de celui attendu'),
          el('span', { class: 'spacer' }),
          etat.conforme ? null : el('button', { class: 'btn btn-small', onClick: lancer(() => api.annales.choisir(s.id)) }, 'Choisir un autre PDF'),
          el('button', { class: 'btn btn-small', onClick: async () => { const r = await api.annales.ouvrir(s.id); if (!r?.ok) toast(r?.erreur || 'Ouverture impossible.', 'error'); } }, 'Ouvrir dans mon lecteur PDF')));
        return;
      }
      const taille = `${s.pdf.pages} pages, ${(s.pdf.octets / 1048576).toFixed(1).replace('.', ',')} Mo`;
      noeud.append(el('div', { class: 'card volet-absent' },
        el('h3', {}, 'Il manque l\'énoncé'),
        el('p', { class: 'muted' }, 'Ce sujet appartient au concours Avenir : Polya n\'en contient pas le texte, seulement la feuille-réponse. '
          + `Récupère le PDF d'origine (${taille}) ; il restera dans tes ressources et s'affichera ici.`),
        el('div', { class: 'row' },
          el('button', { class: 'btn btn-primary', onClick: lancer(() => api.annales.telecharger(s.id)) }, '⇩ Télécharger le sujet'),
          el('button', { class: 'btn', onClick: lancer(() => api.annales.choisir(s.id)) }, 'Choisir un PDF sur mon disque'),
          el('button', { class: 'btn', onClick: () => api.app.openExternal(s.pdf.url) }, 'Ouvrir dans le navigateur')),
        el('p', { class: 'faint' }, `Adresse : ${s.pdf.url}`)));
    };
    api.annales.etat(s.id).then(peindre);
    return { noeud, aller };
  }

  function carteQuestion(q, c, apres) {
    const n = NATURE[q.type];
    const bloc = el('div', { class: `tescia-question tescia-${q.type}`, dataset: { question: q.id } });
    if (q.sousTitre) bloc.append(el('h3', { class: 'tescia-soustitre' }, prose(q.sousTitre)));
    bloc.append(el('div', { class: 'row tescia-tete' },
      el('span', { class: 'tescia-num', title: n.titre }, q.id),
      el('div', { class: 'grow' }, prose(q.enonce))));

    // Une question écartée par le jury : on le dit, pour ne pas la chercher. Une
    // question brute neutralisée l'est parce qu'elle est sans objet, ce qui
    // révélerait la réponse d'une autre : rien ne la distingue avant la correction.
    if (q.neutralisee && q.type === 'qcm') {
      bloc.append(el('p', { class: 'faint tescia-precision' }, 'Question neutralisée par le jury : elle ne compte pas.'));
    }

    if (q.type === 'qcm') {
      const choix = el('div', { class: 'tescia-choix' });
      (q.choix || []).forEach((texte, k) => {
        const b = el('button', {
          class: `tescia-choix-bouton${c.reponses[q.id] === k ? ' on' : ''}`,
          onClick: () => {
            // Recliquer sur sa réponse l'efface : une case vide ne coûte rien,
            // il faut donc pouvoir se dédire.
            if (c.reponses[q.id] === k) delete c.reponses[q.id];
            else c.reponses[q.id] = k;
            for (const [j, x] of [...choix.children].entries()) x.classList.toggle('on', c.reponses[q.id] === j);
            enregistrer();
            apres();
          },
        }, el('kbd', {}, LETTRES[k]), prose(texte));
        choix.append(b);
      });
      bloc.append(choix);
      return bloc;
    }

    if (q.type === 'brute') {
      const champ = el('input', { type: 'text', class: 'mono tescia-saisie', placeholder: 'résultat, sans justification' });
      champ.value = c.reponses[q.id] || '';
      champ.addEventListener('input', () => { c.reponses[q.id] = champ.value; enregistrer(); apres(); });
      bloc.append(champ);
      return bloc;
    }

    const zoneTexte = el('textarea', { class: 'mono tescia-redige', rows: '4', placeholder: 'ta rédaction' });
    zoneTexte.value = c.reponses[q.id] || '';
    zoneTexte.addEventListener('input', () => { c.reponses[q.id] = zoneTexte.value; enregistrer(); apres(); });
    bloc.append(zoneTexte);
    return bloc;
  }

  function rendre(src) {
    const { s } = src;
    const e = etatDe(src.cle);
    const c = e.encours;
    const res = corriger(s, c.reponses, c.auto);
    const max = baremeDe(s)?.aTraiter;
    const faites = res.traitees;
    const blancs = max ? Math.max(0, Math.min(max, res.questions) - faites) : res.compte.blanc;
    const suite = () => {
      e.copies.push({
        date: new Date().toISOString(),
        note20: res.note20,
        points: res.points,
        total: res.total,
        duree: dureeMinutes(c.debut),
        reponses: { ...c.reponses },
        auto: { ...c.auto },
      });
      e.encours = null;
      enregistrer();
      navigate('tescia', src.correction);
    };
    if (!blancs && !res.enTrop) return suite();
    modal('Rendre la copie ?', el('div', {},
      el('p', {}, `${faites + res.enTrop} question(s) traitée(s) sur ${max ? `les ${max} demandées` : res.questions}.`),
      res.enTrop
        ? el('p', { class: 'faint' }, `${res.enTrop} réponse(s) de trop : seules les ${max} premières compteront, dans l'ordre du sujet.`)
        : el('p', { class: 'faint' }, `${blancs} question(s) restent blanches. Elles ne retirent aucun point, mais n'en rapportent pas non plus.`)),
    { actions: [{ label: 'Continuer la copie' }, { label: 'Rendre', class: 'btn-primary', onClick: suite }] });
    return undefined;
  }

  // --- Écran 3 : la correction
  function corrigerCopie(src) {
    const { s } = src;
    const e = etatDe(src.cle);
    const copie = e.copies[e.copies.length - 1];
    if (!copie) return liste();
    choisirOnglet(src.ent ? 'exercices' : concoursDe(s).id);
    setCrumbs([{ label: src.ent ? 'TeScIA' : concoursDe(s).nom, route: 'tescia' }, { label: s.titre, route: 'tescia' }, { label: 'Correction' }]);
    clear(zone);

    const res = corriger(s, copie.reponses, copie.auto, copie.forcees);
    const pr = progression(e.copies);

    // Les corrigés sont repliés ; un bouton les ouvre tous. Un sujet officiel n'en
    // a que pour ses questions rédigées, et seulement si la rédaction est transcrite.
    const bareme = baremeDe(s);
    const deplier = src.ent || questionsDe(s).some((q) => q.corrige) ? el('button', {
      class: 'btn btn-small',
      onClick: () => {
        const tous = [...zone.querySelectorAll('details.tescia-corrige')];
        const ouvrir = tous.some((x) => !x.open);
        tous.forEach((x) => { x.open = ouvrir; });
        deplier.textContent = ouvrir ? 'Replier les corrigés' : 'Déplier les corrigés';
      },
    }, 'Déplier les corrigés') : null;

    zone.append(el('div', { class: 'row', style: { marginBottom: '10px' } },
      el('div', { class: 'grow' }, el('h1', { style: { margin: 0 } }, `${res.note20} / 20`),
        el('div', { class: 'faint' }, `${s.titre} · ${formatDate(copie.date)} · ${copie.duree} min${src.ent ? ` (visé : ${s.duree} min)` : ''}`)),
      el('button', { class: 'btn btn-small', onClick: () => navigate('tescia') }, src.ent ? 'Tous les exercices' : 'Tous les sujets'),
      deplier,
      el('button', { class: 'btn btn-small btn-primary', onClick: () => { e.encours = null; enregistrer(); navigate('tescia', src.composer); } }, '↻ Refaire')));

    zone.append(el('div', { class: 'grid grid-4', style: { marginBottom: '14px' } },
      mesure(res.compte.juste, 'justes'),
      mesure(res.compte.faux, 'fausses', `${bareme ? points(bareme.faux) : penaliteQcm(5).toFixed(2)} pt chacune`),
      mesure(res.compte.blanc, 'blanches', bareme?.aTraiter && bareme.aTraiter < res.questions ? `${bareme.aTraiter} à traiter sur ${res.questions}` : null),
      mesure(`${res.points} / ${res.total}`, 'points')));

    if (src.ent) {
      zone.append(el('p', { class: 'faint' },
        'Sous chaque question, tout est replié : la réponse attendue et le corrigé, la notion qu\'elle mobilise expliquée pour elle-même, '
        + 'puis trois exercices similaires à faire sur place. Cherche encore celles que tu as manquées avant d\'ouvrir le corrigé ; '
        + 'une question ratée n\'est marquée que là où tu as répondu.'));
    }

    if (res.enTrop) {
      zone.append(el('p', { class: 'faint' }, `${res.enTrop} réponse(s) de trop, non comptée(s) : seules les ${bareme.aTraiter} premières le sont, dans l'ordre du sujet.`));
    }
    if (s.note) zone.append(el('div', { class: 'card tescia-note' }, el('strong', {}, 'À savoir sur ce sujet'), prose(s.note)));

    if (pr.nombre > 1) {
      zone.append(el('div', { class: 'card', style: { marginBottom: '14px' } },
        el('div', { class: 'card-title' }, el('h3', {}, src.ent ? 'Tes copies sur cet exercice' : 'Tes copies sur ce sujet'), el('span', { class: 'faint' }, `moyenne ${pr.moyenne}/20`)),
        el('div', { class: 'tescia-historique' }, e.copies.map((x, i) => el('div', { class: 'tescia-barre', title: `${formatDate(x.date)} — ${x.note20}/20` },
          el('div', { class: 'tescia-barre-remplie', style: { height: `${Math.max(3, (x.note20 / 20) * 100)}%` } }),
          el('span', { class: 'faint' }, String(i + 1)))))));
    }

    // Par exercice — un exercice d'entraînement n'en a qu'un.
    if (!src.ent) {
      const exs = parExercice(s, res);
      const carteEx = el('div', { class: 'card', style: { marginBottom: '14px' } },
        el('div', { class: 'card-title' }, el('h3', {}, s.pdf ? 'Par thème' : 'Par exercice')));
      for (const x of exs) {
        carteEx.append(el('div', { style: { marginBottom: '8px' } },
          el('div', { class: 'row tight' },
            el('span', { class: 'grow' }, x.titre),
            el('span', { class: 'faint' }, `${x.juste} ✓ · ${x.faux} ✗ · ${x.blanc} blanches`),
            el('span', { class: 'tag' }, `${Math.round(x.points * 10) / 10}/${x.total}`)),
          progressBar(x.total ? Math.max(0, x.points) / x.total : 0)));
      }
      zone.append(carteEx);
    }

    // Par notion : ce qu'il faut réviser.
    const notions = parNotion(res).filter((n) => n.faux > 0);
    if (notions.length) {
      const carteN = el('div', { class: 'card', style: { marginBottom: '14px' } },
        el('div', { class: 'card-title' }, el('h3', {}, 'À revoir en priorité')));
      for (const n of notions.slice(0, 8)) {
        const noeud = node(n.notion);
        carteN.append(el('div', { class: 'row tight', style: { padding: '5px 0' } },
          el('span', { class: 'grow' }, noeud?.title || n.notion),
          el('span', { class: 'faint' }, `${n.juste}/${n.total}`),
          el('button', { class: 'btn btn-small bureau-seul', onClick: () => navigate('arbre', n.notion) }, '▤ La leçon')));
      }
      zone.append(carteN);
    }

    if (src.ent) {
      const carteF = notionsDeLExercice(s);
      if (carteF) zone.append(carteF);
    }

    // Le détail, question par question — à côté du PDF quand l'énoncé y est resté.
    const volet = s.pdf ? voletEnonce(s) : null;
    const detail = volet ? el('div', { class: 'feuille-corrigee' }) : zone;
    if (volet) zone.append(el('div', { class: 'avec-enonce correction' }, volet.noeud, detail));
    for (const [i, ex] of s.exercices.entries()) {
      const bloc = el('div', { class: 'card tescia-exercice' });
      if (!src.ent) bloc.append(el('h2', { style: { marginTop: 0 } }, ex.titre));
      else if (ex.enonce) bloc.append(el('details', { class: 'tescia-rappel-enonce' }, el('summary', {}, 'Énoncé de l\'exercice'), prose(ex.enonce)));
      for (const q of ex.questions) {
        const d = res.details.find((x) => x.question.id === q.id);
        bloc.append(carteCorrigee(q, d, copie, src, volet?.aller));
      }
      detail.append(bloc);
      if (i === s.exercices.length - 1) detail.append(el('div', { style: { height: '30px' } }));
    }
  }

  // Déclarée en fonction (et non en const) : l'aiguillage, plus haut, peut
  // peindre une correction avant que l'exécution n'atteigne ces lignes.
  function attendu(q) {
    return el('div', {}, el('span', { class: 'faint' }, 'Attendu : '), el('code', {}, String(q.reponse)),
      q.accepte?.length ? el('span', { class: 'faint' }, ` — aussi accepté : ${q.accepte.join(' · ')}`) : null);
  }

  // Ce que la transcription ajoute au sujet officiel : une question qui ne compte
  // pas, un corrigé publié que Polya ne suit pas, une coquille corrigée ou une
  // précision, et la rédaction d'une question R.
  function precisionsDe(q) {
    const out = [];
    if (q.neutralisee && !q.remarque) out.push(el('p', { class: 'faint tescia-precision' }, 'Question neutralisée : elle ne compte pas.'));
    if (q.officiel) {
      out.push(el('p', { class: 'tescia-precision' }, el('span', { class: 'tag amber' }, 'écart'),
        ' Le corrigé officiel donne : ', el('strong', {}, q.officiel), '. Polya ne le suit pas :'));
    }
    if (q.remarque) out.push(el('div', { class: 'tescia-precision tescia-remarque' }, prose(q.remarque)));
    if (q.type === 'qcm' && q.corrige) {
      out.push(el('details', { class: 'tescia-corrige', dataset: { question: q.id, cle: `corrige:${q.id}` } },
        el('summary', {}, 'Explication'), prose(q.corrige)));
    }
    if (q.type === 'redige' && q.corrige) {
      out.push(el('details', { class: 'tescia-corrige', dataset: { question: q.id, cle: `corrige:${q.id}` } },
        el('summary', {}, q.corrigePar === 'polya' ? 'Rédaction proposée par Polya' : 'Rédaction officielle'), prose(q.corrige)));
    }
    return out;
  }

  // Le corrigé d'une question d'entraînement, replié : la réponse attendue, puis
  // l'explication (pour une rédigée, la rédaction modèle qui sert à s'évaluer).
  function corrigeDe(q) {
    let tete = null;
    if (q.type === 'qcm') {
      tete = el('div', { class: 'tescia-attendu' }, el('span', { class: 'faint' }, 'Réponse attendue : '),
        el('strong', {}, LETTRES[q.reponse]), ' — ', prose((q.choix || [])[q.reponse] ?? ''));
    } else if (q.type === 'brute') tete = el('div', { class: 'tescia-attendu' }, attendu(q));
    return el('details', { class: 'tescia-corrige', dataset: { question: q.id, cle: `corrige:${q.id}` } },
      el('summary', {}, q.type === 'redige' ? 'Rédaction modèle' : 'Réponse attendue et corrigé'),
      tete, q.corrige ? prose(q.corrige) : el('p', { class: 'faint' }, 'Pas de corrigé pour cette question.'));
  }

  // Les fiches de notion d'un exercice d'entraînement : l'outil précis qu'une
  // question mobilise, expliqué pour lui-même (la leçon de l'arbre, elle, couvre
  // le chapitre). Sous chaque question, celles qui la concernent ; en tête de
  // correction, toutes, avec les questions qui s'en servent.
  function fichesDe(q, s) {
    const f = s.fiches || {};
    const cles = (q.fiches || []).filter((c) => f[c]);
    if (!cles.length) return null;
    return el('div', { class: 'tescia-fiches' }, cles.map((c) => el('details', { class: 'tescia-fiche', dataset: { cle: `fiche:${q.id}:${c}` } },
      el('summary', {}, el('span', { class: 'tescia-fiche-marque' }, 'Notion'), f[c].titre), prose(f[c].texte))));
  }

  function notionsDeLExercice(s) {
    const f = s.fiches || {};
    const cles = Object.keys(f);
    if (!cles.length) return null;
    const qs = questionsDe(s);
    return el('details', { class: 'card tescia-notions', dataset: { cle: 'notions' } },
      el('summary', {}, el('strong', {}, `Les ${cles.length} notions de l'exercice`),
        el('span', { class: 'faint' }, ' — chacune expliquée pour ce qu\'elle sert ici')),
      cles.map((c) => {
        const ou = qs.filter((q) => (q.fiches || []).includes(c)).map((q) => q.id);
        return el('details', { class: 'tescia-fiche', dataset: { cle: `fiche:*:${c}` } },
          el('summary', {}, el('span', { class: 'tescia-fiche-marque' }, ou.join(' · ')), f[c].titre), prose(f[c].texte));
      }));
  }

  // Trois exercices similaires par question, à faire tout de suite : la réponse
  // est vérifiée sur place, et le résultat gardé avec l'exercice (clé
  // `similaires` de son état), pour savoir ce qui est acquis.
  function similairesDe(q, src) {
    const liste = q.similaires || [];
    if (!liste.length) return null;
    const e = etatDe(src.cle);
    const resume = el('span', { class: 'faint' });
    const maj = () => {
      const n = liste.filter((x) => e.similaires?.[x.id]?.juste).length;
      resume.textContent = n ? ` · ${n}/${liste.length} réussi${n > 1 ? 's' : ''}` : '';
    };
    maj();
    return el('details', { class: 'tescia-similaires', dataset: { cle: `sim:${q.id}` } },
      el('summary', {}, `S'entraîner : ${liste.length} exercices similaires`, resume),
      liste.map((x) => miniExercice(x, src, maj)));
  }

  function miniExercice(x, src, maj) {
    const e = etatDe(src.cle);
    const etat = e.similaires?.[x.id];
    const bloc = el('div', { class: `tescia-mini${etat ? (etat.juste ? ' juste' : ' faux') : ''}`, dataset: { similaire: x.id } });
    const verdict = el('div', { class: 'tescia-mini-verdict' });
    const peindre = () => {
      const m = e.similaires?.[x.id];
      clear(verdict);
      if (!m) return;
      if (x.type === 'redige') verdict.append(el('span', { class: m.juste ? 'ok' : 'ko' }, m.juste ? '✓ Trouvé' : '✗ Pas trouvé — relis la solution, puis refais-le sans elle.'));
      else verdict.append(el('span', { class: m.juste ? 'ok' : 'ko' }, m.juste ? '✓ Juste' : '✗ Pas encore — réessaie, ou ouvre la solution.'));
    };
    const noter = (juste, reponse) => {
      e.similaires = e.similaires || {};
      const avant = e.similaires[x.id];
      e.similaires[x.id] = { juste, essais: (avant?.essais || 0) + 1, reponse, date: new Date().toISOString() };
      enregistrer();
      bloc.classList.toggle('juste', juste);
      bloc.classList.toggle('faux', !juste);
      peindre();
      maj();
    };
    bloc.append(el('div', { class: 'row tescia-tete' },
      el('span', { class: 'tescia-num' }, x.id),
      el('div', { class: 'grow' }, prose(x.enonce))));
    if (x.type === 'qcm') {
      const choix = el('div', { class: 'tescia-choix' });
      (x.choix || []).forEach((texte, k) => {
        const b = el('button', {
          class: 'tescia-choix-bouton',
          onClick: () => {
            const juste = corrigerQuestion(x, k).juste;
            b.classList.add(juste ? 'bon' : 'faux');
            noter(juste, k);
          },
        }, el('kbd', {}, LETTRES[k]), prose(texte));
        choix.append(b);
      });
      if (etat && Number.isInteger(etat.reponse)) choix.children[etat.reponse]?.classList.add(etat.juste ? 'bon' : 'faux');
      bloc.append(choix);
    } else if (x.type === 'brute') {
      const champ = el('input', { type: 'text', class: 'mono tescia-mini-champ', placeholder: 'ta réponse' });
      if (etat?.reponse) champ.value = etat.reponse;
      const verifier = () => {
        const v = champ.value.trim();
        if (v) noter(corrigerQuestion(x, v).juste, v);
      };
      champ.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') verifier(); });
      bloc.append(el('div', { class: 'row tescia-mini-saisie' }, champ, el('button', { class: 'btn btn-small', onClick: verifier }, 'Vérifier')));
    } else {
      bloc.append(el('div', { class: 'row tescia-mini-saisie' },
        el('span', { class: 'faint' }, 'Cherche-le, puis compare avec la solution :'),
        el('button', { class: 'btn btn-small', onClick: () => noter(true, null) }, 'Je l\'avais'),
        el('button', { class: 'btn btn-small', onClick: () => noter(false, null) }, 'Pas trouvé')));
    }
    bloc.append(verdict);
    peindre();
    let reponse = null;
    if (x.type === 'qcm') {
      reponse = el('div', { class: 'tescia-attendu' }, el('span', { class: 'faint' }, 'Réponse : '),
        el('strong', {}, LETTRES[x.reponse]), ' — ', prose((x.choix || [])[x.reponse] ?? ''));
    } else if (x.type === 'brute') {
      reponse = el('div', { class: 'tescia-attendu' }, el('span', { class: 'faint' }, 'Réponse : '), el('code', {}, String(x.reponse)));
    }
    bloc.append(el('details', { class: 'tescia-mini-solution', dataset: { cle: `sol:${x.id}` } },
      el('summary', {}, 'Solution'), reponse, prose(x.corrige)));
    return bloc;
  }

  function carteCorrigee(q, d, copie, src, aller = null) {
    const etat = d.neutralisee || d.enTrop ? 'neutre' : (!d.auto ? 'redige' : (!d.repondu ? 'blanc' : (d.juste ? 'juste' : 'faux')));
    const bloc = el('div', { class: `tescia-question tescia-corrigee ${etat}` });
    const marque = { juste: '✓', faux: '✗', blanc: '–', redige: '✎', neutre: '∅' }[etat];
    // Entraînement : la bonne réponse ne se montre qu'à la demande, dans le corrigé.
    const montrer = !src.ent;

    bloc.append(el('div', { class: 'row tescia-tete' },
      aller ? boutonNumero(q, aller, etat) : el('span', { class: `tescia-num ${etat}` }, `${marque} ${q.id}`),
      el('div', { class: 'grow' }, prose(q.enonce)),
      el('span', { class: 'faint nowrap' }, d.enTrop ? 'de trop' : `${d.points > 0 ? '+' : ''}${Math.round(d.points * 100) / 100}`)));

    if (aller) {
      const mienne = copie.reponses[q.id];
      bloc.append(el('div', { class: 'row tight feuille-lettres' }, LETTRES.slice(0, q.choix.length).map((lettre, k) => el('span', {
        class: `feuille-lettre${k === q.reponse ? ' bon' : ''}${mienne === k && k !== q.reponse ? ' faux' : ''}`,
      }, lettre)), el('span', { class: 'faint' }, mienne === undefined || mienne === null || mienne === '' ? 'sans réponse' : `ta réponse : ${LETTRES[mienne]}`)));
    } else if (q.type === 'qcm') {
      const mienne = copie.reponses[q.id];
      const choix = el('div', { class: 'tescia-choix corrige' });
      (q.choix || []).forEach((texte, k) => {
        const bon = k === q.reponse;
        const choisi = mienne === k;
        const classe = montrer ? `${bon ? ' bon' : ''}${choisi && !bon ? ' faux' : ''}` : (choisi ? (bon ? ' bon' : ' faux') : '');
        choix.append(el('div', { class: `tescia-choix-bouton${classe}` },
          el('kbd', {}, LETTRES[k]), prose(texte),
          choisi ? el('span', { class: 'faint nowrap' }, ' ← ta réponse') : null));
      });
      bloc.append(choix);
    } else if (q.type === 'brute') {
      bloc.append(el('div', { class: 'tescia-reponse' },
        el('div', {}, el('span', { class: 'faint' }, 'Ta réponse : '), el('code', {}, copie.reponses[q.id] || '—')),
        montrer && !d.neutralisee ? attendu(q) : null));
      // Une écriture juste que la comparaison n'a pas reconnue : l'élève la
      // fait compter, et peut revenir dessus. La note de la copie suit.
      if (d.repondu && (!d.juste || d.forcee)) {
        bloc.append(el('div', { class: 'row tight serie-forcer' },
          d.forcee ? el('span', { class: 'faint' }, 'Comptée juste à ta demande.') : null,
          el('button', {
            class: 'btn btn-small',
            title: d.forcee ? 'Revenir au verdict de la correction automatique'
              : 'Ta réponse est juste, écrite autrement que la réponse attendue',
            onClick: () => {
              copie.forcees = { ...(copie.forcees || {}) };
              if (d.forcee) delete copie.forcees[q.id]; else copie.forcees[q.id] = true;
              recalculer(copie, src);
            },
          }, d.forcee ? 'Annuler' : 'J\'avais bon quand même')));
      }
    } else {
      const note = copie.auto[q.id];
      const boutons = el('div', { class: 'row', style: { gap: '4px', marginTop: '6px' } },
        el('span', { class: 'faint' }, 'Auto-évaluation :'),
        ...[[0, 'Rien'], [0.5, 'À moitié'], [1, 'Juste']].map(([v, lib]) => el('button', {
          class: `btn btn-small${note === v ? ' btn-primary' : ''}`,
          onClick: () => {
            copie.auto[q.id] = v;
            recalculer(copie, src);
          },
        }, lib)));
      bloc.append(el('div', { class: 'tescia-reponse' },
        el('div', { class: 'faint' }, 'Ta rédaction :'),
        el('pre', { class: 'mono tescia-rendu' }, copie.reponses[q.id] || '—')), boutons);
    }

    if (!src.ent) bloc.append(...precisionsDe(q));
    if (src.ent) {
      bloc.append(corrigeDe(q));
      const f = fichesDe(q, src.s);
      if (f) bloc.append(f);
      const sim = similairesDe(q, src);
      if (sim) bloc.append(sim);
    }

    // Le cours est porté par le chapitre, pas par la feuille : on envoie sur le
    // nœud qui a vraiment une fiche, sinon le bouton ouvrirait un écran nu et
    // l'application prétendrait à tort que la leçon reste à écrire.
    const noeud = q.notion ? node(q.notion) : null;
    const porteur = q.notion ? ficheDe(q.notion) : null;
    const cible = porteur ? porteur.id : q.notion;
    bloc.append(el('div', { class: 'row', style: { marginTop: '8px', gap: '6px' } },
      noeud ? el('button', { class: 'btn btn-small bureau-seul', onClick: () => navigate('arbre', cible) },
        `▤ Leçon : ${porteur ? porteur.noeud.title : noeud.title}`) : el('span', { class: 'faint' }, 'notion non rattachée'),
      noeud && porteur && porteur.id !== q.notion
        ? el('span', { class: 'faint bureau-seul' }, `— ${noeud.title}`) : null,
      noeud && !porteur ? el('span', { class: 'faint bureau-seul' }, '(fiche à écrire)') : null,
      el('span', { class: 'spacer' }),
      el('button', {
        class: 'carte-bouton', title: 'Contester la réponse attendue',
        onClick: () => contester(q, src),
      }, '⚑')));
    return bloc;
  }

  // Une auto-évaluation ou une réponse comptée juste change la note enregistrée
  // de la copie : c'est elle que reprennent l'historique et la moyenne.
  // L'écran est repeint en entier : on garde la position de lecture et les
  // corrigés ouverts, sans quoi chaque clic renverrait en haut d'une copie de
  // soixante questions, corrigés refermés.
  function recalculer(copie, src) {
    const r = corriger(src.s, copie.reponses, copie.auto, copie.forcees);
    copie.note20 = r.note20;
    copie.points = r.points;
    enregistrer();
    const ouverts = new Set([...zone.querySelectorAll('details[data-cle][open]')].map((x) => x.dataset.cle));
    const defileur = defileurDe(zone);
    const haut = defileur.scrollTop;
    corrigerCopie(src);
    for (const x of zone.querySelectorAll('details[data-cle]')) if (ouverts.has(x.dataset.cle)) x.open = true;
    defileur.scrollTop = haut;
  }

  function contester(q, src) {
    const origine = src.ent
      ? 'Cet exercice a été écrit pour Polya ; la réponse attendue a été recalculée par un programme indépendant de l\'énoncé '
        + '(énumération exacte ou calcul numérique). Une erreur d\'énoncé, de choix ou de corrigé reste possible.'
      : (q.officiel
        ? `Le corrigé officiel donne « ${q.officiel} ». Polya s'en écarte : la raison est écrite sous la question.`
        : concoursDe(src.s).origine(q, src.s));
    const fichier = src.ent
      ? `Source : tools/entrainement/sources/${src.nom}.mjs, question ${q.id} — vérification : tools/entrainement/verifs/${src.nom}.mjs.`
      : `Fichier à corriger : content/${concoursDe(src.s).dossier}/${src.cle.toUpperCase()}.json, question ${q.id}.`;
    modal('Contester la réponse attendue', el('div', {},
      el('p', { class: 'muted' }, origine),
      el('p', {}, el('strong', {}, `${q.id} — `), 'réponse enregistrée : ',
        el('code', {}, q.neutralisee ? 'aucune (question neutralisée)' : (q.type === 'qcm' ? LETTRES[q.reponse] : String(q.reponse ?? '(rédigée)')))),
      el('p', { class: 'faint' }, fichier)),
    { actions: [{ label: 'Fermer' }], width: '560px' });
  }
}
