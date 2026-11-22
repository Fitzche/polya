// TeScIA — questions en série.
//
// Des questions tirées de tous les sujets, posées une à une et corrigées
// aussitôt, avec le barème de l'épreuve. C'est l'entraînement d'un quart
// d'heure, là où une copie entière en demande trois. Chaque question garde son
// historique : une série suivante revient d'abord sur celles qu'on a ratées,
// puis sur celles qu'on n'a jamais vues.
//
// Deux morceaux : la carte de départ, posée en tête de la liste des sujets
// (`carteSerie`), et l'écran de la série elle-même (`ecranSerie`), qui sert
// aussi son bilan. La logique — tirage, historique, bilan — est pure, dans
// `components/tescia.js`.

import { el, clear, prose, toast, confirmDialog, progressBar } from '../ui.js';
import { S, save, lesSujets, node, ficheDe } from '../state.js';
import {
  reservoir, choisirSerie, noterReponse, bilanSerie, etatReservoir, corrigerQuestion, penaliteQcm,
} from '../components/tescia.js';

const LETTRES = ['A', 'B', 'C', 'D', 'E', 'F'];
const PAR_DEFAUT = { epreuve: 'toutes', natures: 'qcm-brute', nombre: 20, mode: 'priorite', theme: '' };
const SERIES_GARDEES = 30;

function etat() {
  const t = S.data.tesciaSerie && typeof S.data.tesciaSerie === 'object' ? S.data.tesciaSerie : {};
  S.data.tesciaSerie = t;
  if (!t.historique || typeof t.historique !== 'object') t.historique = {};
  if (!Array.isArray(t.series)) t.series = [];
  if (!('encours' in t)) t.encours = null;
  t.options = { ...PAR_DEFAUT, ...(t.options || {}) };
  return t;
}
const enregistrer = () => save('tesciaSerie');

// Le thème d'une question : le domaine de sa notion dans l'arbre (« Analyse »,
// « Probabilités »…), soit le deuxième maillon de son chemin.
function themeDe(notion) {
  const n = notion ? node(notion) : null;
  return n?.path?.[1] || '';
}

function poolDe(o) {
  return reservoir(lesSujets(), {
    natures: o.natures === 'qcm' ? ['qcm'] : ['qcm', 'brute'],
    series: o.epreuve === 'toutes' ? null : [o.epreuve],
    filtre: o.theme ? (e) => themeDe(e.question.notion) === o.theme : null,
  });
}

// Toutes les questions qu'une série a pu tirer, par clé : c'est ainsi qu'une
// série en cours, enregistrée par ses seules clés, retrouve ses questions.
function index() {
  return new Map(reservoir(lesSujets(), { natures: ['qcm', 'brute'] }).map((e) => [e.cle, e]));
}

const courtDe = (e) => `${e.serie} ${e.annee}`;

function demarrer(cles, options) {
  const t = etat();
  t.encours = { cles, index: 0, reponses: [], options, debut: new Date().toISOString() };
  enregistrer();
}

/** La leçon d'une notion : le chapitre qui porte la fiche, sinon la notion elle-même. */
function lecon(notion) {
  if (!notion) return null;
  const n = node(notion);
  if (!n) return null;
  const porteur = ficheDe(notion);
  return { id: porteur ? porteur.id : notion, titre: porteur ? porteur.noeud.title : n.title };
}

// --- La carte de départ, sur la liste des sujets --------------------------------------

export function carteSerie({ navigate }) {
  const t = etat();
  const carte = el('div', { class: 'card serie-depart' });

  const peindre = () => {
    clear(carte);
    const o = t.options;
    const tout = reservoir(lesSujets(), { natures: ['qcm', 'brute'] });
    const bilan = etatReservoir(tout, t.historique);

    const choix = (cle, valeurs) => {
      const select = el('select', {},
        valeurs.map(([v, libelle]) => el('option', { value: String(v), selected: String(o[cle]) === String(v) || null }, libelle)));
      select.addEventListener('change', () => {
        o[cle] = cle === 'nombre' ? Number(select.value) : select.value;
        enregistrer();
        peindre();
      });
      return select;
    };

    // Les thèmes présents dans les sujets, avec leur nombre de questions.
    const themes = new Map();
    for (const e of tout) {
      const th = themeDe(e.question.notion);
      if (th) themes.set(th, (themes.get(th) || 0) + 1);
    }
    const listeThemes = [['', 'Tous les thèmes'],
      ...[...themes.entries()].sort((a, b) => b[1] - a[1]).map(([id, n]) => [id, `${node(id)?.title || id} (${n})`])];

    const pool = poolDe(o);
    const ratees = pool.filter((e) => t.historique[e.cle]?.dernier === 'faux').length;
    const enCours = t.encours && t.encours.index < t.encours.cles.length ? t.encours : null;

    // `append` natif écrirait « null » pour un élément absent : on les filtre.
    carte.append(...[
      el('div', { class: 'card-title' },
        el('h3', {}, 'Questions en série'),
        el('span', { class: 'faint' }, `${bilan.vues} / ${bilan.total} déjà vues`)),
      el('p', { class: 'muted', style: { marginTop: 0 } },
        'Des questions tirées de tous les sujets, posées une à une et corrigées aussitôt avec le barème de l\'épreuve. '
        + 'Les questions ratées reviennent en priorité, puis celles que tu n\'as jamais vues.'),
      bilan.vues ? el('div', { class: 'row tight', style: { marginBottom: '12px' } },
        el('span', { class: 'tag accent' }, `${bilan.reussies} réussie(s) la dernière fois`),
        bilan.aRevoir ? el('span', { class: 'tag rose' }, `${bilan.aRevoir} à revoir`) : null,
        el('div', { class: 'grow' }, progressBar(bilan.total ? bilan.reussies / bilan.total : 0))) : null,
      el('div', { class: 'serie-options' },
        el('label', { class: 'field' }, el('span', {}, 'Épreuve'),
          choix('epreuve', [['toutes', 'Les deux'], ['MG', 'Maths générales'], ['ME', 'Maths expertes']])),
        el('label', { class: 'field' }, el('span', {}, 'Questions'),
          choix('natures', [['qcm-brute', 'QCM et réponses brutes'], ['qcm', 'QCM seulement']])),
        el('label', { class: 'field' }, el('span', {}, 'Nombre'),
          choix('nombre', [[10, '10 questions'], [20, '20 questions'], [40, '40 questions']])),
        el('label', { class: 'field' }, el('span', {}, 'Ordre'),
          choix('mode', [['priorite', 'Ratées et nouvelles d\'abord'], ['hasard', 'Au hasard'], ['ratees', `Seulement les ratées (${ratees})`]])),
        el('label', { class: 'field' }, el('span', {}, 'Thème'), choix('theme', listeThemes))),
      el('div', { class: 'row', style: { marginTop: '4px' } },
        el('button', {
          class: `btn ${enCours ? '' : 'btn-primary'}`,
          onClick: async () => {
            if (enCours && !await confirmDialog('Commencer une nouvelle série ?',
              `La série en cours (${enCours.index}/${enCours.cles.length}) sera abandonnée. Les réponses déjà données restent dans l'historique.`)) return;
            const serie = choisirSerie(pool, { nombre: o.nombre, mode: o.mode }, t.historique);
            if (!serie.length) {
              toast(o.mode === 'ratees' ? 'Aucune question ratée avec ces réglages : bravo, ou change de réglages.' : 'Aucune question ne correspond à ces réglages.', 'warn', 5000);
              return;
            }
            demarrer(serie.map((e) => e.cle), { ...o });
            navigate('tescia', 'serie');
          },
        }, `▸ Commencer — ${Math.min(o.nombre, o.mode === 'ratees' ? ratees : pool.length)} question(s)`),
        enCours ? el('button', { class: 'btn btn-primary', onClick: () => navigate('tescia', 'serie') },
          `➟ Reprendre la série (${enCours.index}/${enCours.cles.length})`) : null,
        el('span', { class: 'spacer' }),
        t.series.length ? el('button', { class: 'btn btn-small', onClick: () => navigate('tescia', 'serie/bilan') }, 'Dernier bilan') : null),
    ].filter(Boolean));
  };

  peindre();
  return carte;
}

// --- La série -------------------------------------------------------------------------------

export function ecranSerie({ zone, param, navigate, setCrumbs }) {
  const t = etat();
  const parCle = index();
  let ecoute = null;

  const ecouter = (fn) => {
    if (ecoute) document.removeEventListener('keydown', ecoute);
    ecoute = fn ? (e) => {
      if (!zone.isConnected) { document.removeEventListener('keydown', ecoute); return; }
      fn(e);
    } : null;
    if (ecoute) document.addEventListener('keydown', ecoute);
  };

  if (param === 'bilan') { afficherBilan(); return; }
  const c = t.encours;
  if (!c || !c.cles.length) { navigate('tescia'); return; }
  if (c.index >= c.cles.length) { finir(); return; }
  poser();

  // Le bandeau : où l'on en est, le score courant, et de quoi s'arrêter.
  function bandeau() {
    const b = bilanSerie(c.reponses);
    return el('div', {},
      el('div', { class: 'row', style: { marginBottom: '6px' } },
        el('h1', { style: { margin: 0 } }, 'Questions en série'),
        el('span', { class: 'spacer' }),
        el('span', { class: 'tag' }, `${Math.min(c.index + 1, c.cles.length)} / ${c.cles.length}`),
        el('span', { class: 'tag accent' }, `${b.compte.juste} ✓`),
        el('span', { class: 'tag rose' }, `${b.compte.faux} ✗`),
        el('span', { class: 'tag' }, `${b.points} pt`),
        el('button', { class: 'btn btn-small', onClick: () => (c.reponses.length ? finir() : abandonner()) },
          c.reponses.length ? 'Terminer ici' : 'Quitter')),
      progressBar(c.index / c.cles.length));
  }

  async function abandonner() {
    t.encours = null;
    enregistrer();
    navigate('tescia');
  }

  function carteQuestion(entree, corrige = null) {
    const q = entree.question;
    const carte = el('div', { class: 'card serie-question' });
    carte.append(el('div', { class: 'row tight serie-source' },
      el('span', { class: 'tag', title: entree.sujetTitre }, courtDe(entree)),
      el('span', { class: 'faint grow' }, `${entree.exerciceTitre} · ${q.id}`),
      el('span', { class: 'faint' }, q.type === 'qcm' ? `choix multiple · faux : ${penaliteQcm((q.choix || []).length).toFixed(2)} pt` : 'réponse brute')));
    if (entree.contexte) {
      carte.append(el('details', { class: 'serie-contexte', open: true },
        el('summary', {}, 'Énoncé de l\'exercice'),
        prose(entree.contexte)));
    }
    if (entree.sousTitre) carte.append(el('h3', { class: 'tescia-soustitre' }, entree.sousTitre));
    carte.append(el('div', { class: 'serie-enonce' }, prose(q.enonce)));
    return carte;
  }

  function poser() {
    setCrumbs([{ label: 'TeScIA', route: 'tescia' }, { label: 'Questions en série' }]);
    clear(zone);
    const cle = c.cles[c.index];
    const entree = parCle.get(cle);
    // Une question disparue du contenu depuis le tirage : on passe sans la compter.
    if (!entree) { c.index += 1; enregistrer(); if (c.index >= c.cles.length) finir(); else poser(); return; }
    const q = entree.question;
    zone.append(bandeau());
    const carte = carteQuestion(entree);
    zone.append(carte);

    let choisi = null;
    let saisie = null;
    const valider = el('button', { class: 'btn btn-primary', disabled: true, onClick: () => repondre(entree, q.type === 'qcm' ? choisi : saisie.value) }, 'Valider (Entrée)');
    const passer = el('button', { class: 'btn', title: 'Une question passée ne coûte rien — comme une case laissée blanche', onClick: () => repondre(entree, null) }, 'Passer');

    if (q.type === 'qcm') {
      const choix = el('div', { class: 'tescia-choix' });
      const peindreChoix = () => { [...choix.children].forEach((b, k) => b.classList.toggle('on', choisi === k)); valider.disabled = choisi === null; };
      (q.choix || []).forEach((texte, k) => {
        choix.append(el('button', {
          class: 'tescia-choix-bouton',
          onClick: () => { choisi = choisi === k ? null : k; peindreChoix(); },
        }, el('kbd', {}, LETTRES[k]), prose(texte)));
      });
      carte.append(choix);
      ecouter((e) => {
        if (e.ctrlKey || e.altKey || e.metaKey) return;
        const lettre = LETTRES.indexOf(e.key.toUpperCase());
        const chiffre = /^[1-6]$/.test(e.key) ? Number(e.key) - 1 : -1;
        const k = lettre >= 0 ? lettre : chiffre;
        if (k >= 0 && k < (q.choix || []).length) {
          // Les raccourcis de l'application (A pour l'arbre, E pour les
          // exercices…) ne doivent pas se déclencher pendant une série.
          e.preventDefault();
          e.stopPropagation();
          choisi = k;
          peindreChoix();
        } else if (e.key === 'Enter' && choisi !== null) {
          e.preventDefault();
          repondre(entree, choisi);
        }
      });
    } else {
      saisie = el('input', { type: 'text', class: 'mono serie-saisie', placeholder: 'ton résultat, sans justification', autocomplete: 'off', spellcheck: 'false' });
      saisie.addEventListener('input', () => { valider.disabled = !saisie.value.trim(); });
      saisie.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' || !saisie.value.trim()) return;
        e.preventDefault();
        // Arrêtée ici : la correction pose un écouteur « Entrée = suivante » sur
        // le document, que cette même frappe atteindrait ensuite en remontant —
        // et la correction serait sautée sans avoir été lue.
        e.stopPropagation();
        repondre(entree, saisie.value);
      });
      carte.append(saisie);
      ecouter(null);
      setTimeout(() => saisie.focus(), 40);
    }
    carte.append(el('div', { class: 'row serie-actions' }, passer, el('span', { class: 'spacer' }), valider));
  }

  function repondre(entree, valeur) {
    const q = entree.question;
    const r = corrigerQuestion(q, valeur === null ? null : valeur);
    const resultat = !r.repondu ? 'passe' : (r.juste ? 'juste' : 'faux');
    const reponse = {
      cle: entree.cle, sujet: entree.sujet, notion: q.notion || null, resultat,
      points: r.points, max: r.max, valeur: valeur === null ? null : valeur,
    };
    c.reponses.push(reponse);
    c.index += 1;
    t.historique = noterReponse(t.historique, entree.cle, resultat);
    enregistrer();
    corriger(entree, reponse);
  }

  function corriger(entree, reponse) {
    clear(zone);
    const q = entree.question;
    zone.append(bandeau());
    const carte = carteQuestion(entree);
    carte.classList.add(`serie-${reponse.resultat}`);
    zone.append(carte);

    if (q.type === 'qcm') {
      const choix = el('div', { class: 'tescia-choix corrige' });
      (q.choix || []).forEach((texte, k) => {
        const bon = k === q.reponse;
        const mien = reponse.valeur === k;
        choix.append(el('div', { class: `tescia-choix-bouton${bon ? ' bon' : ''}${mien && !bon ? ' faux' : ''}` },
          el('kbd', {}, LETTRES[k]), prose(texte),
          mien ? el('span', { class: 'faint nowrap' }, ' ← ta réponse') : null));
      });
      carte.append(choix);
    } else {
      carte.append(el('div', { class: 'serie-attendu' },
        reponse.valeur !== null ? el('div', {}, el('span', { class: 'faint' }, 'Ta réponse : '), el('code', {}, String(reponse.valeur))) : null,
        el('div', {}, el('span', { class: 'faint' }, 'Attendu : '), el('code', {}, String(q.reponse)),
          q.accepte?.length ? el('span', { class: 'faint' }, ` — aussi accepté : ${q.accepte.join(' · ')}`) : null)));
    }

    const verdict = {
      juste: ['✓ Juste', `+${reponse.points} pt`],
      faux: ['✗ Faux', `${Math.round(reponse.points * 100) / 100} pt`],
      passe: ['– Passée', '0 pt'],
    }[reponse.resultat];
    const l = lecon(q.notion);
    const derniere = c.index >= c.cles.length;
    const suivante = () => (derniere ? finir() : poser());
    carte.append(el('div', { class: `row serie-verdict ${reponse.resultat}` },
      el('strong', {}, verdict[0]),
      el('span', { class: 'faint' }, verdict[1]),
      el('span', { class: 'spacer' }),
      l && reponse.resultat !== 'juste'
        ? el('button', { class: 'btn btn-small', onClick: () => navigate('arbre', l.id) }, `▤ Leçon : ${l.titre}`) : null,
      el('button', { class: 'btn btn-primary', onClick: suivante }, derniere ? 'Voir le bilan (Entrée)' : 'Suivante (Entrée)')));
    ecouter((e) => {
      if (e.key !== 'Enter' || e.ctrlKey || e.altKey) return;
      e.preventDefault();
      suivante();
    });
  }

  function finir() {
    ecouter(null);
    const b = bilanSerie(c.reponses);
    t.series.unshift({
      date: new Date().toISOString(), debut: c.debut, options: c.options,
      posees: c.reponses.length, prevues: c.cles.length, note20: b.note20, points: b.points, total: b.total, compte: b.compte,
    });
    t.series = t.series.slice(0, SERIES_GARDEES);
    // Le détail de la dernière série seulement : c'est lui que montre le bilan.
    t.dernier = { reponses: c.reponses, options: c.options, date: new Date().toISOString() };
    t.encours = null;
    enregistrer();
    afficherBilan();
  }

  function afficherBilan() {
    setCrumbs([{ label: 'TeScIA', route: 'tescia' }, { label: 'Questions en série' }, { label: 'Bilan' }]);
    clear(zone);
    const d = t.dernier;
    if (!d || !d.reponses?.length) { navigate('tescia'); return; }
    const b = bilanSerie(d.reponses);
    const ratees = d.reponses.filter((r) => r.resultat !== 'juste' && parCle.has(r.cle));
    const precedentes = t.series.slice(1, 6).map((x) => x.note20);

    zone.append(el('div', { class: 'row', style: { marginBottom: '10px' } },
      el('div', { class: 'grow' },
        el('h1', { style: { margin: 0 } }, `${b.note20} / 20`),
        el('div', { class: 'faint' }, `${d.reponses.length} question(s) · ${b.points} point(s) sur ${b.total}`
          + `${precedentes.length ? ` · séries précédentes : ${precedentes.join(' · ')}` : ''}`)),
      el('button', { class: 'btn btn-small', onClick: () => navigate('tescia') }, 'Tous les sujets'),
      ratees.length ? el('button', {
        class: 'btn btn-small',
        onClick: () => { demarrer(ratees.map((r) => r.cle), d.options); navigate('tescia', 'serie'); },
      }, `↻ Refaire les ${ratees.length} ratée(s)`) : null,
      el('button', {
        class: 'btn btn-small btn-primary',
        onClick: () => {
          const serie = choisirSerie(poolDe(d.options), { nombre: d.options.nombre, mode: d.options.mode }, t.historique);
          if (!serie.length) { toast('Plus aucune question ne correspond à ces réglages.', 'warn'); return; }
          demarrer(serie.map((e) => e.cle), d.options);
          navigate('tescia', 'serie');
        },
      }, '▸ Nouvelle série')));

    zone.append(el('div', { class: 'grid grid-4', style: { marginBottom: '14px' } },
      ...[[b.compte.juste || 0, 'justes'], [b.compte.faux || 0, 'fausses'], [b.compte.passe || 0, 'passées'], [`${b.points} / ${b.total}`, 'points']]
        .map(([v, l]) => el('div', { class: 'stat' }, el('div', { class: 'label' }, l), el('div', { class: 'value' }, String(v))))));

    if (b.aRevoir.length) {
      const carte = el('div', { class: 'card', style: { marginBottom: '14px' } },
        el('div', { class: 'card-title' }, el('h3', {}, 'À revoir en priorité')));
      for (const n of b.aRevoir.slice(0, 8)) {
        const l = lecon(n.notion);
        carte.append(el('div', { class: 'row tight', style: { padding: '5px 0' } },
          el('span', { class: 'grow' }, node(n.notion)?.title || n.notion),
          el('span', { class: 'faint' }, `${n.juste} ✓ · ${n.faux} ✗`),
          l ? el('button', { class: 'btn btn-small', onClick: () => navigate('arbre', l.id) }, '▤ La leçon') : null));
      }
      zone.append(carte);
    }

    if (ratees.length) {
      const carte = el('div', { class: 'card' }, el('div', { class: 'card-title' }, el('h3', {}, 'Les questions manquées')));
      for (const r of ratees) {
        const e = parCle.get(r.cle);
        const q = e.question;
        const attendu = q.type === 'qcm' ? `${LETTRES[q.reponse]} — ${(q.choix || [])[q.reponse] ?? ''}` : String(q.reponse);
        const tienne = r.valeur === null ? 'passée' : (q.type === 'qcm' ? LETTRES[r.valeur] : String(r.valeur));
        carte.append(el('details', { class: 'serie-manquee' },
          el('summary', {},
            el('span', { class: `tescia-num ${r.resultat === 'passe' ? 'blanc' : 'faux'}` }, `${r.resultat === 'passe' ? '–' : '✗'} ${q.id}`),
            el('span', { class: 'tag' }, courtDe(e)),
            el('span', { class: 'grow faint' }, `ta réponse : ${tienne}`)),
          e.contexte ? el('div', { class: 'serie-contexte-court' }, prose(e.contexte)) : null,
          prose(q.enonce),
          el('div', { class: 'serie-attendu' }, el('span', { class: 'faint' }, 'Attendu : '), prose(attendu))));
      }
      zone.append(carte);
    }
  }
}
