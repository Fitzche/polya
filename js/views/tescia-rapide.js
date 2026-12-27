// TeScIA — questions rapides.
//
// L'entraînement des jours où l'on n'a pas une demi-heure : des questions
// isolées (content/tescia-rapide/), de trente secondes à deux minutes chacune,
// posées une à une et corrigées aussitôt. On choisit une **durée**, pas un
// nombre de questions. Chaque correction commence par le réflexe — l'idée à
// avoir en voyant la question —, puis donne le corrigé.
//
// Trois morceaux : la carte de départ (`carteRapide`, un onglet de l'écran
// TeScIA), la série et son bilan (`ecranRapide`). Le tirage, l'historique et le
// bilan sont des fonctions pures, dans `components/tescia.js`. L'état vit dans
// `S.data.tesciaSerie.rapide`, à part de l'ancien historique des séries.

import { el, clear, prose, toast, confirmDialog, progressBar } from '../ui.js';
import { S, save, lesRapides, node, ficheDe } from '../state.js';
import {
  reservoirRapide, choisirParDuree, noterReponse, requalifierReponse, bilanSerie, etatReservoir, corrigerQuestion,
} from '../components/tescia.js';
import { FILTRES } from './tescia-entrainement.js';

const LETTRES = ['A', 'B', 'C', 'D', 'E', 'F'];
const DUREES = [5, 10, 15, 20];
const PAR_DEFAUT = { duree: 10, mode: 'priorite', theme: '' };
const SERIES_GARDEES = 30;

function etat() {
  if (!S.data.tesciaSerie || typeof S.data.tesciaSerie !== 'object') S.data.tesciaSerie = {};
  const global = S.data.tesciaSerie;
  if (!FILTRES[global.filtreExercices]) global.filtreExercices = 'tout';
  if (!global.rapide || typeof global.rapide !== 'object') global.rapide = {};
  const t = global.rapide;
  if (!t.historique || typeof t.historique !== 'object') t.historique = {};
  if (!Array.isArray(t.series)) t.series = [];
  if (!('encours' in t)) t.encours = null;
  t.options = { ...PAR_DEFAUT, ...(t.options || {}) };
  if (!DUREES.includes(t.options.duree)) t.options.duree = PAR_DEFAUT.duree;
  return t;
}
const enregistrer = () => save('tesciaSerie');

const filtreChoisi = () => FILTRES[S.data.tesciaSerie?.filtreExercices] || FILTRES.tout;
const poolDe = (theme = '') => reservoirRapide(lesRapides(), { epreuves: filtreChoisi().epreuves, theme });
/** Toutes les questions par clé : une série enregistrée par ses clés y retrouve ses énoncés. */
const index = () => new Map(reservoirRapide(lesRapides()).map((e) => [e.cle, e]));

const enCoursDe = (t) => (t.encours && t.encours.cles?.length && t.encours.index < t.encours.cles.length ? t.encours : null);
export const serieRapideEnCours = () => !!enCoursDe(etat());
export const nbRapides = () => lesRapides().reduce((n, s) => n + s.questions.length, 0);

function demarrer(cles, options) {
  etat().encours = { cles, index: 0, reponses: [], options, debut: new Date().toISOString() };
  enregistrer();
}

/** Tire une série selon des réglages, ou dit pourquoi il n'y en a pas. */
function lancer(options, navigate) {
  const t = etat();
  const serie = choisirParDuree(poolDe(options.theme), { secondes: options.duree * 60, mode: options.mode }, t.historique);
  if (!serie.length) {
    toast(options.mode === 'ratees' ? 'Aucune question à revoir avec ces réglages.' : 'Aucune question ne correspond à ces réglages.', 'warn', 5000);
    return;
  }
  demarrer(serie.map((e) => e.cle), { ...options });
  navigate('tescia', 'rapide');
}

const secondes = (s) => (s < 60 ? `${s} s` : `${Math.floor(s / 60)} min${s % 60 ? ` ${String(s % 60).padStart(2, '0')}` : ''}`);
const pluriel = (n, mot) => `${n} ${mot}${n > 1 ? 's' : ''}`;

// --- La carte de départ ---------------------------------------------------------------

export function carteRapide({ navigate }) {
  const carte = el('div', { class: 'card serie-depart rapide-depart' });

  const peindre = () => {
    clear(carte);
    const t = etat();
    const o = t.options;
    const tout = poolDe();
    // Le thème retenu peut ne pas exister dans l'épreuve qu'on vient de choisir.
    if (o.theme && !tout.some((e) => e.theme === o.theme)) o.theme = '';
    const pool = o.theme ? tout.filter((e) => e.theme === o.theme) : tout;
    const bilan = etatReservoir(tout, t.historique);
    const aRevoir = pool.filter((e) => ['faux', 'passe'].includes(t.historique[e.cle]?.dernier)).length;
    const enCours = enCoursDe(t);

    const changer = (fn) => { fn(); enregistrer(); peindre(); };
    const liste = (valeurs, valeur, poser) => {
      const s = el('select', {}, valeurs.map(([v, texte]) => el('option', { value: v, selected: v === valeur || null }, texte)));
      s.addEventListener('change', () => changer(() => poser(s.value)));
      return s;
    };
    const themes = lesRapides().map((s) => [s.id, s.titre, tout.filter((e) => e.theme === s.id)]).filter((x) => x[2].length);

    carte.append(...[
      el('div', { class: 'card-title' },
        el('h3', {}, 'Questions rapides'),
        el('span', { class: 'faint' }, `${bilan.vues} / ${bilan.total} vues`)),
      el('p', { class: 'muted', style: { marginTop: 0 } },
        'Pour quand tu n\'as pas une demi-heure : des questions courtes, une à une, corrigées aussitôt. Elles font travailler les réflexes '
        + '— reconnaître la bonne idée — et les connaissances. Celles que tu rates ou que tu passes reviennent en premier.'),
      el('div', { class: 'field rapide-duree' }, el('span', {}, 'Temps disponible'),
        el('div', { class: 'pill-row rapide-durees' }, DUREES.map((d) => el('button', {
          class: `pill${o.duree === d ? ' on' : ''}`, dataset: { duree: String(d) }, 'aria-pressed': o.duree === d ? 'true' : 'false',
          onClick: () => changer(() => { o.duree = d; }),
        }, `${d} min`)))),
      el('div', { class: 'serie-options' },
        el('label', { class: 'field' }, el('span', {}, 'Épreuve'),
          liste(Object.entries(FILTRES).map(([v, f]) => [v, v === 'tout' ? 'Toutes' : f.libelle]), S.data.tesciaSerie.filtreExercices,
            (v) => { S.data.tesciaSerie.filtreExercices = v; })),
        el('label', { class: 'field' }, el('span', {}, 'Thème'),
          liste([['', `Tous les thèmes (${tout.length})`], ...themes.map(([id, titre, q]) => [id, `${titre} (${q.length})`])], o.theme,
            (v) => { o.theme = v; })),
        el('label', { class: 'field' }, el('span', {}, 'Ordre'),
          liste([['priorite', 'À revoir et nouvelles d\'abord'], ['hasard', 'Au hasard'], ['ratees', `Seulement à revoir (${aRevoir})`]], o.mode,
            (v) => { o.mode = v; }))),
      el('div', { class: 'row', style: { marginTop: '4px' } },
        el('button', {
          class: `btn ${enCours ? '' : 'btn-primary'}`,
          onClick: async () => {
            if (enCours && !await confirmDialog('Commencer une nouvelle série ?',
              `La série en cours (${enCours.index}/${enCours.cles.length}) sera abandonnée. Tes réponses déjà données restent comptées.`)) return;
            lancer(o, navigate);
          },
        }, `▸ Commencer ${o.duree} min`),
        enCours ? el('button', { class: 'btn btn-primary', onClick: () => navigate('tescia', 'rapide') },
          `➟ Reprendre (${enCours.index}/${enCours.cles.length})`) : null,
        el('span', { class: 'spacer' }),
        t.dernier?.reponses?.length ? el('button', { class: 'btn btn-small', onClick: () => navigate('tescia', 'rapide/bilan') }, 'Dernier bilan') : null),
    ].filter(Boolean));

    // Où l'on en est, thème par thème ; toucher un thème le choisit.
    carte.append(el('div', { class: 'exos-groupe faint' }, 'Réussies la dernière fois'),
      el('div', { class: 'rapide-themes' }, themes.map(([id, titre, q]) => {
        const e = etatReservoir(q, t.historique);
        return el('button', {
          class: `rapide-theme${o.theme === id ? ' on' : ''}`, 'aria-pressed': o.theme === id ? 'true' : 'false',
          title: o.theme === id ? 'Revenir à tous les thèmes' : `Ne tirer que dans « ${titre} »`,
          onClick: () => changer(() => { o.theme = o.theme === id ? '' : id; }),
        }, el('span', { class: 'grow' }, titre), el('span', { class: 'faint nowrap' }, `${e.reussies} / ${e.total}`),
        progressBar(e.total ? e.reussies / e.total : 0));
      })));
  };

  peindre();
  return carte;
}

// --- La série et son bilan ----------------------------------------------------------------

export function ecranRapide({ zone, param, navigate, setCrumbs }) {
  const t = etat();
  const parCle = index();
  let ecoute = null;
  let horloge = null;

  const ecouter = (fn) => {
    if (ecoute) document.removeEventListener('keydown', ecoute);
    ecoute = fn ? (e) => {
      if (!zone.isConnected) { document.removeEventListener('keydown', ecoute); return; }
      if (e.ctrlKey || e.altKey || e.metaKey) return;
      fn(e);
    } : null;
    if (ecoute) document.addEventListener('keydown', ecoute);
  };
  const arreterHorloge = () => { clearInterval(horloge); horloge = null; };

  if (param === 'bilan') { afficherBilan(); return; }
  const c = t.encours;
  if (c.index >= c.cles.length) { finir(); return; }
  poser();

  function bandeau() {
    const { compte } = bilanSerie(c.reponses);
    return el('div', { class: 'rapide-bandeau' },
      el('div', { class: 'row', style: { marginBottom: '6px' } },
        el('h1', { class: 'grow', style: { margin: 0 } }, 'Questions rapides'),
        el('span', { class: 'tag' }, `${c.reponses.length} / ${c.cles.length}`),
        el('span', { class: 'tag accent' }, `${compte.juste} ✓`),
        el('span', { class: 'tag rose' }, `${compte.faux + compte.passe} ✗`),
        el('button', {
          class: 'btn btn-small',
          onClick: () => { if (c.reponses.length) finir(); else { t.encours = null; enregistrer(); navigate('tescia'); } },
        }, c.reponses.length ? 'Terminer ici' : 'Quitter')),
      progressBar(c.reponses.length / c.cles.length));
  }

  function carteQuestion(entree, temps) {
    const q = entree.question;
    return el('div', { class: 'card serie-question', dataset: { cle: entree.cle } },
      el('div', { class: 'row tight serie-source' },
        el('span', { class: 'tag' }, entree.themeTitre),
        el('span', { class: 'spacer' }),
        temps),
      el('div', { class: 'serie-enonce' }, prose(q.enonce)));
  }

  function poser() {
    setCrumbs([{ label: 'TeScIA', route: 'tescia' }, { label: 'Questions rapides' }]);
    clear(zone);
    // Une question retirée du contenu depuis le tirage : on la passe sans la compter.
    while (c.index < c.cles.length && !parCle.has(c.cles[c.index])) c.cles.splice(c.index, 1);
    if (c.index >= c.cles.length) { if (c.reponses.length) finir(); else { t.encours = null; enregistrer(); navigate('tescia'); } return; }
    const entree = parCle.get(c.cles[c.index]);
    const q = entree.question;

    const debut = Date.now();
    const chrono = el('span', { class: 'tag rapide-chrono', title: 'Temps passé / temps visé. Le dépasser n\'enlève rien.' });
    const majChrono = () => {
      const s = Math.round((Date.now() - debut) / 1000);
      chrono.textContent = `⏱ ${secondes(s)} / ${secondes(q.temps)}`;
      chrono.classList.toggle('rose', s > q.temps);
    };
    majChrono();
    arreterHorloge();
    horloge = setInterval(() => { if (chrono.isConnected) majChrono(); else arreterHorloge(); }, 1000);

    const carte = carteQuestion(entree, chrono);
    zone.append(bandeau(), carte);

    let choisi = null;
    let saisie = null;
    const envoyer = (valeur) => repondre(entree, valeur, Math.round((Date.now() - debut) / 1000));
    const valider = el('button', { class: 'btn btn-primary', disabled: true, onClick: () => envoyer(q.type === 'qcm' ? choisi : saisie.value) }, 'Valider');
    const passer = el('button', { class: 'btn', title: 'Voir la correction ; la question reviendra', onClick: () => envoyer(null) }, 'Je ne sais pas');

    if (q.type === 'qcm') {
      const choix = el('div', { class: 'tescia-choix' });
      const peindreChoix = () => { [...choix.children].forEach((b, k) => b.classList.toggle('on', choisi === k)); valider.disabled = choisi === null; };
      q.choix.forEach((texte, k) => choix.append(el('button', {
        class: 'tescia-choix-bouton', onClick: () => { choisi = choisi === k ? null : k; peindreChoix(); },
      }, el('kbd', {}, LETTRES[k]), prose(texte))));
      carte.append(choix);
      ecouter((e) => {
        const k = /^[1-6]$/.test(e.key) ? Number(e.key) - 1 : LETTRES.indexOf(e.key.toUpperCase());
        if (k >= 0 && k < q.choix.length) {
          // Arrêtée ici : A, B, C, D et E sont aussi des raccourcis de l'application.
          e.preventDefault();
          e.stopPropagation();
          choisi = k;
          peindreChoix();
        } else if (e.key === 'Enter' && choisi !== null) {
          e.preventDefault();
          envoyer(choisi);
        }
      });
    } else {
      saisie = el('input', {
        type: 'text', class: 'mono serie-saisie', placeholder: '12, -3/4, sqrt(2), ln(6)…', 'aria-label': 'Ta réponse',
        autocomplete: 'off', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', enterkeyhint: 'go',
      });
      saisie.addEventListener('input', () => { valider.disabled = !saisie.value.trim(); });
      saisie.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' || !saisie.value.trim()) return;
        e.preventDefault();
        // Arrêtée ici : la correction écoute « Entrée » sur le document, que cette
        // même frappe atteindrait en remontant — elle serait sautée sans être lue.
        e.stopPropagation();
        envoyer(saisie.value);
      });
      carte.append(saisie);
      ecouter(null);
      setTimeout(() => saisie.focus(), 40);
    }
    carte.append(el('div', { class: 'row serie-actions' }, passer, el('span', { class: 'spacer' }), valider));
    // La correction d'avant pouvait être défilée jusqu'en bas.
    zone.firstChild.scrollIntoView({ block: 'nearest' });
  }

  function repondre(entree, valeur, temps) {
    arreterHorloge();
    const q = entree.question;
    const r = corrigerQuestion(q, valeur);
    const reponse = {
      cle: entree.cle, sujet: entree.sujet, notion: q.notion || null,
      resultat: !r.repondu ? 'passe' : (r.juste ? 'juste' : 'faux'),
      // Ici pas de points négatifs : une question juste compte 1, le reste 0.
      points: r.juste ? 1 : 0, max: 1, valeur, temps, vise: q.temps,
    };
    c.reponses.push(reponse);
    c.index += 1;
    t.historique = noterReponse(t.historique, entree.cle, reponse.resultat);
    enregistrer();
    corriger(entree, reponse);
  }

  // Compter juste une réponse brute refusée, ou annuler. `reponse` est l'objet de
  // `c.reponses` : le bandeau et le bilan suivent.
  function forcer(entree, reponse, oui) {
    const r = corrigerQuestion(entree.question, reponse.valeur, { forcee: oui });
    const avant = reponse.resultat;
    reponse.resultat = r.juste ? 'juste' : 'faux';
    reponse.points = r.juste ? 1 : 0;
    if (r.forcee) reponse.forcee = true; else delete reponse.forcee;
    t.historique = requalifierReponse(t.historique, entree.cle, avant, reponse.resultat);
    enregistrer();
    corriger(entree, reponse);
  }

  function corriger(entree, reponse) {
    clear(zone);
    const q = entree.question;
    const carte = carteQuestion(entree, el('span', { class: `tag${reponse.temps > q.temps ? ' rose' : ''}` },
      `⏱ ${secondes(reponse.temps)} / ${secondes(q.temps)}`));
    zone.append(bandeau(), carte);

    const verdict = {
      juste: reponse.forcee ? '✓ Juste (comptée à ta demande)' : '✓ Juste',
      faux: '✗ Faux',
      passe: '– Passée : elle reviendra',
    }[reponse.resultat];
    const derniere = c.index >= c.cles.length;
    const suivante = () => (derniere ? finir() : poser());

    if (q.type === 'qcm') {
      carte.append(el('div', { class: 'tescia-choix corrige' }, q.choix.map((texte, k) => {
        const bon = k === q.reponse;
        const mien = reponse.valeur === k;
        return el('div', { class: `tescia-choix-bouton${bon ? ' bon' : ''}${mien && !bon ? ' faux' : ''}` },
          el('kbd', {}, LETTRES[k]), prose(texte), mien ? el('span', { class: 'faint nowrap' }, '← toi') : null);
      })));
    } else {
      carte.append(el('div', { class: 'serie-attendu' },
        reponse.valeur !== null ? el('div', {}, el('span', { class: 'faint' }, 'Ta réponse : '), el('code', {}, String(reponse.valeur))) : null,
        el('div', {}, el('span', { class: 'faint' }, 'Attendu : '), el('code', {}, String(q.reponse)))));
      // La comparaison refuse une écriture qu'elle ne sait pas ramener à l'attendue.
      if (reponse.resultat === 'faux' || reponse.forcee) {
        carte.append(el('div', { class: 'row tight serie-forcer' }, el('button', {
          class: 'btn btn-small',
          title: reponse.forcee ? 'Revenir au verdict de la correction automatique' : 'Ta réponse est juste, écrite autrement que la réponse attendue',
          onClick: () => forcer(entree, reponse, !reponse.forcee),
        }, reponse.forcee ? 'Annuler' : 'J\'avais bon quand même')));
      }
    }

    // Juste, on peut enchaîner aussitôt ; sinon, le bouton vient après l'explication.
    const bouton = el('button', { class: 'btn btn-primary', onClick: suivante }, derniere ? 'Voir le bilan' : 'Suivante');
    const juste = reponse.resultat === 'juste';
    const suite = el('div', {},
      el('div', { class: `row serie-verdict ${reponse.resultat}` },
        el('strong', {}, verdict), el('span', { class: 'spacer' }), juste ? bouton : null),
      explication(q),
      juste ? null : el('div', { class: 'row serie-actions' }, boutonLecon(q), el('span', { class: 'spacer' }), bouton));
    carte.append(suite);
    suite.scrollIntoView({ block: 'nearest' });
    ecouter((e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      suivante();
    });
  }

  function explication(q) {
    return el('div', { class: 'rapide-explication' },
      el('div', { class: 'rapide-reflexe' }, el('div', { class: 'rapide-etiquette' }, 'Le réflexe'), prose(q.reflexe)),
      el('div', { class: 'rapide-corrige' }, el('div', { class: 'rapide-etiquette' }, 'Corrigé'), prose(q.corrige)));
  }

  function boutonLecon(q) {
    const n = node(q.notion);
    if (!n) return null;
    const porteur = ficheDe(q.notion);
    return el('button', { class: 'btn btn-small bureau-seul', onClick: () => navigate('arbre', porteur ? porteur.id : q.notion) },
      `▤ Leçon : ${porteur ? porteur.noeud.title : n.title}`);
  }

  function finir() {
    ecouter(null);
    arreterHorloge();
    const b = bilanSerie(c.reponses);
    const date = new Date().toISOString();
    t.series.unshift({ date, debut: c.debut, options: c.options, posees: c.reponses.length, prevues: c.cles.length, compte: b.compte });
    t.series = t.series.slice(0, SERIES_GARDEES);
    // Le détail de la dernière série seulement : c'est lui que montre le bilan.
    t.dernier = { reponses: c.reponses, options: c.options, date };
    t.encours = null;
    enregistrer();
    navigate('tescia', 'rapide/bilan');
  }

  function afficherBilan() {
    setCrumbs([{ label: 'TeScIA', route: 'tescia' }, { label: 'Questions rapides' }, { label: 'Bilan' }]);
    clear(zone);
    const d = t.dernier;
    const { compte } = bilanSerie(d.reponses);
    const n = d.reponses.length;
    const manquees = d.reponses.filter((r) => r.resultat !== 'juste' && parCle.has(r.cle));
    const passe = d.reponses.reduce((s, r) => s + (r.temps || 0), 0);
    const dansLesTemps = d.reponses.filter((r) => r.resultat === 'juste' && r.temps <= r.vise).length;

    zone.append(
      el('div', { class: 'row', style: { marginBottom: '10px' } },
        el('div', { class: 'grow' },
          el('h1', { style: { margin: 0 } }, `${compte.juste} juste${compte.juste > 1 ? 's' : ''} sur ${n}`),
          el('div', { class: 'faint' }, [
            compte.faux ? pluriel(compte.faux, 'fausse') : null,
            compte.passe ? pluriel(compte.passe, 'passée') : null,
            compte.juste ? `${dansLesTemps} dans le temps visé` : null,
            `${secondes(Math.round(passe / n))} par question`,
          ].filter(Boolean).join(' · ')))),
      el('div', { class: 'row', style: { marginBottom: '14px' } },
        el('button', { class: 'btn btn-primary', onClick: () => lancer({ ...PAR_DEFAUT, ...d.options }, navigate) }, '▸ Encore une série'),
        manquees.length ? el('button', {
          class: 'btn', onClick: () => { demarrer(manquees.map((r) => r.cle), d.options); navigate('tescia', 'rapide'); },
        }, manquees.length > 1 ? `↻ Refaire les ${manquees.length} manquées` : '↻ Refaire la question manquée') : null,
        el('button', { class: 'btn', onClick: () => navigate('tescia') }, 'Retour')));

    if (!manquees.length) {
      zone.append(el('div', { class: 'card' }, el('p', { style: { margin: 0 } }, 'Rien à revoir dans cette série.')));
      return;
    }
    zone.append(el('div', { class: 'card rapide-bilan' },
      el('div', { class: 'card-title' }, el('h3', {}, 'Réflexes à retenir')),
      manquees.map((r) => {
        const e = parCle.get(r.cle);
        const q = e.question;
        return el('div', { class: 'rapide-manquee' },
          el('div', { class: 'faint' }, e.themeTitre, r.resultat === 'passe' ? ' · passée' : ''),
          prose(q.reflexe),
          el('details', {}, el('summary', {}, 'Revoir la question'),
            prose(q.enonce),
            el('div', { class: 'serie-attendu' }, el('span', { class: 'faint' }, 'Attendu : '),
              q.type === 'qcm' ? prose(q.choix[q.reponse]) : el('code', {}, String(q.reponse))),
            el('div', { class: 'rapide-corrige' }, el('div', { class: 'rapide-etiquette' }, 'Corrigé'), prose(q.corrige))));
      })));
  }
}

