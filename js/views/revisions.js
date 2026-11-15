// Révisions : des paquets de cartes qu'on étudie de quatre façons — cartes à
// retourner, apprentissage par choix multiples, réponse écrite, test — avec la
// répétition espacée (SM-2) qui décide de ce qui est dû aujourd'hui.
//
// Modèle : `S.data.paquets` = [{ id, nom, description, cartes: [...] }] ; les
// cartes venues des fiches de cours (clés `node#i` de `S.data.reviews`) forment
// un paquet virtuel « Fiches de cours ». La planification vit dans `reviews`,
// une entrée par carte étudiée, quel que soit le paquet.

import { el, clear, prose, toast, formatDate, relativeDays, modal, confirmDialog, uid, todayISO, renderTeX } from '../ui.js';
import {
  S, dueCards, gradeCard, node, logActivity, feedGoals, bumpMastery, save, allNodes, sheet, ensureCard, reviewCard,
} from '../state.js';
import { enveloppesLatex } from '../components/latex.js';
import {
  TYPES, instancierCarte, verifierReponse, choixQcm, parserParametres, MODELES_MANIPULATION,
} from '../components/cartes.js';
import { inverser } from '../components/listes-texte.js';

const MODES = {
  cartes: { libelle: 'Cartes', icone: '▭', aide: 'Retourne la carte, dis si tu savais.' },
  apprendre: { libelle: 'Apprendre', icone: '☰', aide: 'Choisis la bonne réponse parmi quatre.' },
  ecrire: { libelle: 'Écrire', icone: '✎', aide: 'Tape la réponse ; une expression équivalente est acceptée.' },
  test: { libelle: 'Test', icone: '⏱', aide: 'Toutes les cartes, réponse écrite, score à la fin.' },
};

const FICHES = 'fiches';

// --- Accès aux paquets ---------------------------------------------------------------

function paquetFiches() {
  const cartes = Object.values(S.data.reviews)
    .filter((c) => c.question && !c.paquet)
    .map((c) => ({ id: c.id, type: 'classique', recto: c.question, verso: c.reponse, nodeId: c.nodeId }));
  return { id: FICHES, nom: 'Fiches de cours', description: 'Cartes prises dans les fiches des notions.', cartes, virtuel: true };
}

function tousLesPaquets() {
  const fiches = paquetFiches();
  return [...(S.data.paquets || []), ...(fiches.cartes.length ? [fiches] : [])];
}

const paquetParId = (id) => tousLesPaquets().find((p) => p.id === id) || null;

function duesDe(paquet) {
  const ids = new Set(paquet.cartes.map((c) => c.id));
  return dueCards().filter((c) => ids.has(c.id)).length;
}

function derniereEtude(paquet) {
  let max = null;
  for (const c of paquet.cartes) {
    const r = reviewCard(c.id);
    if (r?.lastAt && (!max || r.lastAt > max)) max = r.lastAt;
  }
  return max;
}

const enregistrerPaquets = () => save('paquets');

// --- Alimentation depuis les fiches (existant) -----------------------------------------

function ouvrirAlimentation(apres) {
  const chapitres = allNodes()
    .map((n) => ({ n, fiche: sheet(n.id) }))
    .filter((x) => x.fiche?.cartes?.length)
    .map((x) => ({ ...x, total: x.fiche.cartes.length, deja: x.fiche.cartes.filter((_, i) => S.data.reviews[`${x.n.id}#${i}`]).length }))
    .sort((a, b) => String(a.n.id).localeCompare(String(b.n.id)));
  if (!chapitres.length) { toast('Aucune fiche avec des cartes dans les arbres actifs.', 'warn'); return; }

  const choisis = new Set();
  const resume = el('div', { class: 'faint', style: { marginBottom: '10px' } });
  const majResume = () => {
    const n = chapitres.filter((c) => choisis.has(c.n.id)).reduce((s, c) => s + c.total - c.deja, 0);
    resume.textContent = choisis.size ? `${choisis.size} chapitre(s) — ${n} nouvelle(s) carte(s)` : 'Aucun chapitre sélectionné.';
  };
  const liste = el('div', { style: { maxHeight: '46vh', overflowY: 'auto' } });
  for (const c of chapitres) {
    const complet = c.deja === c.total;
    const cb = el('input', { type: 'checkbox' });
    cb.disabled = complet;
    cb.addEventListener('change', () => { if (cb.checked) choisis.add(c.n.id); else choisis.delete(c.n.id); majResume(); });
    liste.append(el('label', { class: 'row critere', style: { cursor: 'pointer' } }, cb,
      el('span', { class: 'grow' }, c.n.title, el('span', { class: 'faint' }, ` — ${(c.n.path || []).slice(0, -1).map((p) => node(p)?.title).filter(Boolean).join(' › ')}`)),
      el('span', { class: `tag ${complet ? 'accent' : ''}` }, complet ? 'déjà ajouté' : `${c.total - c.deja} carte(s)`)));
  }
  const barre = el('div', { class: 'row', style: { marginBottom: '10px' } },
    el('button', { class: 'btn btn-small', onClick: () => { chapitres.forEach((c, i) => { const cb = liste.children[i].querySelector('input'); if (!cb.disabled) { cb.checked = true; choisis.add(c.n.id); } }); majResume(); } }, 'Tout cocher'),
    el('button', { class: 'btn btn-small', onClick: () => { for (const l of liste.children) l.querySelector('input').checked = false; choisis.clear(); majResume(); } }, 'Tout décocher'));
  majResume();
  modal('Alimenter depuis les fiches', el('div', {},
    el('p', { class: 'muted' }, 'Chaque fiche de cours propose des cartes question / réponse. Elles rejoignent le paquet « Fiches de cours ».'),
    barre, resume, liste), {
    width: '720px',
    actions: [{ label: 'Annuler' }, {
      label: 'Ajouter', class: 'btn-primary',
      onClick: () => {
        if (!choisis.size) { toast('Coche au moins un chapitre.', 'warn'); return true; }
        let ajoutees = 0;
        for (const c of chapitres) {
          if (!choisis.has(c.n.id)) continue;
          c.fiche.cartes.forEach((carte, i) => {
            const cle = `${c.n.id}#${i}`;
            if (S.data.reviews[cle]) return;
            ensureCard(cle, { nodeId: c.n.id, question: carte.q, reponse: carte.r });
            ajoutees += 1;
          });
        }
        toast(`${ajoutees} carte(s) ajoutée(s).`);
        apres();
      },
    }],
  });
}

// --- Formulaires -----------------------------------------------------------------------------

function formulairePaquet(paquet, apres) {
  const nom = el('input', { type: 'text', value: paquet?.nom || '', placeholder: 'Dérivées usuelles' });
  const description = el('input', { type: 'text', value: paquet?.description || '', placeholder: 'facultatif' });
  modal(paquet ? 'Renommer le paquet' : 'Nouveau paquet', el('div', {},
    el('label', { class: 'field' }, el('span', {}, 'Nom'), nom),
    el('label', { class: 'field' }, el('span', {}, 'Description'), description)), {
    actions: [{ label: 'Annuler' }, {
      label: paquet ? 'Enregistrer' : 'Créer', class: 'btn-primary',
      onClick: () => {
        if (!nom.value.trim()) { toast('Il faut un nom.', 'warn'); return true; }
        if (paquet) { paquet.nom = nom.value.trim(); paquet.description = description.value.trim(); }
        else {
          S.data.paquets = S.data.paquets || [];
          S.data.paquets.push({ id: uid('pq'), nom: nom.value.trim(), description: description.value.trim(), cartes: [], cree: new Date().toISOString() });
        }
        enregistrerPaquets();
        apres(paquet ? paquet.id : S.data.paquets[S.data.paquets.length - 1].id);
      },
    }],
  });
  setTimeout(() => nom.focus(), 40);
}

function formulaireCarte(paquet, carte, apres) {
  const type = el('select', {}, Object.entries(TYPES).map(([k, v]) => el('option', { value: k, selected: k === (carte?.type || 'classique') || null }, v)));
  const recto = el('textarea', { rows: '3', class: 'mono' });
  const verso = el('textarea', { rows: '3', class: 'mono' });
  const reponse = el('input', { type: 'text', class: 'mono' });
  const parametres = el('textarea', { rows: '3', class: 'mono' });
  recto.value = carte?.recto || '';
  verso.value = carte?.verso || '';
  reponse.value = carte?.reponse || '';
  parametres.value = carte?.parametres || '';
  for (const z of [recto, verso]) enveloppesLatex(z);

  const apercu = el('div', { class: 'card', style: { marginTop: '8px' } });
  const aide = el('p', { class: 'faint' });
  const champVerso = el('label', { class: 'field' }, el('span', {}, 'Verso'), verso);
  const champReponse = el('label', { class: 'field' }, el('span', {}, 'Réponse attendue (expression en fonction des paramètres)'), reponse);
  const champParams = el('label', { class: 'field' }, el('span', {}, 'Paramètres — un par ligne : a: 1..5 · b: -5..5 sans 0 · k: 2, 3, 5'), parametres);
  const modeles = el('select', {}, el('option', { value: '' }, 'Partir d\'un modèle…'), MODELES_MANIPULATION.map((m, i) => el('option', { value: String(i) }, m.nom)));
  modeles.addEventListener('change', () => {
    const m = MODELES_MANIPULATION[Number(modeles.value)];
    if (!m) return;
    recto.value = m.recto; reponse.value = m.reponse; parametres.value = m.parametres;
    rafraichir();
  });
  const ligneModeles = el('div', { class: 'row', style: { marginBottom: '8px' } }, modeles,
    el('button', { class: 'btn btn-small', onClick: () => rafraichir(true) }, '🎲 Tirer un exemple'));

  const rafraichir = (nouveau = false) => {
    const t = type.value;
    champVerso.hidden = t === 'trou' || t === 'manipulation';
    champReponse.hidden = t !== 'manipulation';
    champParams.hidden = t !== 'manipulation';
    ligneModeles.hidden = t !== 'manipulation';
    aide.textContent = {
      classique: 'Recto et verso en texte libre, Markdown et $formules$ acceptés.',
      formule: 'Verso en LaTeX : il sera rendu, et une réponse écrite équivalente sera acceptée.',
      trou: 'Dans le recto, entoure ce qu\'il faut retrouver de doubles accolades : Le discriminant vaut {{b^2-4ac}}.',
      manipulation: 'Les lettres des paramètres sont tirées au sort à chaque fois, dans le recto (formules seulement) comme dans la réponse.',
    }[t];
    clear(apercu);
    try {
      const inst = instancierCarte({ type: t, recto: recto.value, verso: verso.value, reponse: reponse.value, parametres: parametres.value }, nouveau ? Math.random : Math.random);
      const erreurs = t === 'manipulation' ? parserParametres(parametres.value).erreurs : [];
      apercu.append(el('div', { class: 'ed-col-titre' }, 'Aperçu'), prose(inst.recto),
        el('hr', { style: { border: 'none', borderTop: '1px solid var(--border)', margin: '8px 0' } }), prose(inst.verso));
      if (erreurs.length) apercu.append(el('div', { class: 'vis-erreurs' }, erreurs.join(' · ')));
    } catch (err) { apercu.append(el('div', { class: 'vis-erreurs' }, String(err.message || err))); }
  };
  type.addEventListener('change', () => rafraichir());
  for (const z of [recto, verso, reponse, parametres]) z.addEventListener('input', () => rafraichir());
  rafraichir();

  modal(carte ? 'Modifier la carte' : 'Nouvelle carte', el('div', {},
    el('label', { class: 'field' }, el('span', {}, 'Type'), type), aide, ligneModeles,
    el('label', { class: 'field' }, el('span', {}, 'Recto'), recto),
    champVerso, champReponse, champParams, apercu), {
    width: '760px',
    actions: [{ label: 'Annuler' }, {
      label: carte ? 'Enregistrer' : 'Ajouter', class: 'btn-primary',
      onClick: () => {
        if (!recto.value.trim()) { toast('Le recto est vide.', 'warn'); return true; }
        const t = type.value;
        if (t === 'manipulation') {
          const { params, erreurs } = parserParametres(parametres.value);
          if (erreurs.length) { toast(erreurs[0], 'warn'); return true; }
          if (!params.length) { toast('Il faut au moins un paramètre.', 'warn'); return true; }
          if (!reponse.value.trim()) { toast('Il faut une réponse attendue.', 'warn'); return true; }
        } else if (t === 'trou') {
          if (!/\{\{[^}]+\}\}/.test(recto.value)) { toast('Aucun trou : entoure une réponse de {{ }}.', 'warn'); return true; }
        } else if (!verso.value.trim()) { toast('Le verso est vide.', 'warn'); return true; }
        const donnees = { type: t, recto: recto.value, verso: verso.value, reponse: reponse.value, parametres: parametres.value };
        if (carte) Object.assign(carte, donnees);
        else paquet.cartes.push({ id: uid('ca'), ...donnees });
        enregistrerPaquets();
        apres();
      },
    }],
  });
  setTimeout(() => recto.focus(), 40);
}

// --- L'écran ------------------------------------------------------------------------------------

export default function revisions({ host, param, navigate, setCrumbs }) {
  const zone = el('div', {});
  host.append(zone);
  let onKey = null;
  const ecouter = (fn) => {
    if (onKey) document.removeEventListener('keydown', onKey);
    onKey = fn ? (e) => { if (!host.isConnected) { document.removeEventListener('keydown', onKey); return; } fn(e); } : null;
    if (onKey) document.addEventListener('keydown', onKey);
  };

  // --- Vue d'ensemble
  function ensemble() {
    ecouter(null);
    setCrumbs([{ label: 'Révisions' }]);
    clear(zone);
    const paquets = tousLesPaquets();
    const dues = dueCards();

    zone.append(el('div', { class: 'row', style: { marginBottom: '14px' } },
      el('h1', { style: { margin: 0 } }, 'Révisions'),
      el('span', { class: 'spacer' }),
      el('button', { class: 'btn btn-small', onClick: () => ouvrirAlimentation(ensemble) }, '▤ Depuis les fiches'),
      el('button', { class: 'btn btn-small btn-primary', onClick: () => formulairePaquet(null, (id) => vuePaquet(id)) }, '+ Nouveau paquet')));

    zone.append(el('div', { class: 'card travail', style: { marginBottom: '14px' } },
      el('div', { class: 'row' },
        el('div', { class: 'grow' },
          el('h3', { style: { margin: 0 } }, dues.length ? `${dues.length} carte(s) à revoir aujourd'hui` : 'Rien n\'est dû aujourd\'hui'),
          el('div', { class: 'faint' }, `${Object.keys(S.data.reviews).length} carte(s) suivie(s) par la répétition espacée`)),
        dues.length ? el('button', { class: 'btn btn-primary', onClick: () => etudier(null, 'cartes', duesEnCartes()) }, '↺ Réviser maintenant') : null)));

    if (!paquets.length) {
      zone.append(el('div', { class: 'empty' }, el('div', { class: 'big' }, '▭'), el('h2', {}, 'Aucun paquet'),
        el('p', {}, 'Crée un paquet et ajoute des cartes — formules à connaître, textes à trous, manipulations d\'expressions tirées au sort — ou pioche dans les fiches de cours.')));
      return;
    }
    const grille = el('div', { class: 'grid grid-3' });
    for (const p of paquets) {
      const dus = duesDe(p);
      const derniere = derniereEtude(p);
      grille.append(el('div', { class: 'card paquet' },
        el('div', { class: 'card-title' }, el('h3', { style: { cursor: 'pointer' }, onClick: () => vuePaquet(p.id) }, p.nom),
          el('span', { class: `tag ${dus ? 'accent' : ''}` }, dus ? `${dus} dû(s)` : `${p.cartes.length} carte(s)`)),
        el('div', { class: 'faint' }, p.description || (derniere ? `étudié ${relativeDays(derniere.slice(0, 10))}` : 'jamais étudié')),
        el('div', { class: 'row', style: { marginTop: '10px', flexWrap: 'wrap', gap: '4px' } },
          ...Object.entries(MODES).map(([k, m]) => el('button', { class: 'btn btn-small', title: m.aide, disabled: !p.cartes.length, onClick: () => etudier(p, k) }, `${m.icone} ${m.libelle}`)),
          el('span', { class: 'spacer' }),
          el('button', { class: 'btn btn-small', onClick: () => vuePaquet(p.id) }, 'Ouvrir'))));
    }
    zone.append(grille);
  }

  function duesEnCartes() {
    const paquets = tousLesPaquets();
    const dus = new Set(dueCards().map((c) => c.id));
    const out = [];
    for (const p of paquets) for (const c of p.cartes) if (dus.has(c.id)) out.push({ ...c, paquet: p.id });
    return out;
  }

  // --- Un paquet
  function vuePaquet(id) {
    ecouter(null);
    const p = paquetParId(id);
    if (!p) return ensemble();
    setCrumbs([{ label: 'Révisions', route: 'revisions' }, { label: p.nom }]);
    clear(zone);
    zone.append(el('div', { class: 'row', style: { marginBottom: '6px' } },
      el('div', { class: 'grow' }, el('h1', { style: { margin: 0 } }, p.nom), el('div', { class: 'faint' }, p.description || '')),
      p.virtuel ? null : el('button', { class: 'btn btn-small', onClick: () => formulairePaquet(p, () => vuePaquet(p.id)) }, '✎ Renommer'),
      p.virtuel ? el('button', { class: 'btn btn-small', onClick: () => ouvrirAlimentation(() => vuePaquet(p.id)) }, '▤ Alimenter')
        : el('button', { class: 'btn btn-small btn-primary', onClick: () => formulaireCarte(p, null, () => vuePaquet(p.id)) }, '+ Carte'),
      p.virtuel ? null : el('button', {
        class: 'btn btn-small btn-danger',
        onClick: async () => {
          if (!await confirmDialog('Supprimer ce paquet ?', `${p.cartes.length} carte(s) disparaîtront. L'historique de répétition espacée est conservé.`, { danger: true })) return;
          S.data.paquets = S.data.paquets.filter((x) => x.id !== p.id);
          enregistrerPaquets();
          ensemble();
        },
      }, 'Supprimer')));

    zone.append(el('div', { class: 'row', style: { margin: '10px 0 14px', flexWrap: 'wrap' } },
      ...Object.entries(MODES).map(([k, m]) => el('button', { class: 'btn', title: m.aide, disabled: !p.cartes.length, onClick: () => etudier(p, k) }, `${m.icone} ${m.libelle}`)),
      el('span', { class: 'faint', style: { marginLeft: '8px' } }, `${p.cartes.length} carte(s) · ${duesDe(p)} due(s)`)));

    if (!p.cartes.length) {
      zone.append(el('div', { class: 'empty' }, 'Ce paquet est vide. Ajoute une carte, ou pars d\'un modèle de manipulation.'));
      return;
    }
    const liste = el('div', { class: 'card' });
    for (const c of p.cartes) {
      const r = reviewCard(c.id);
      const inst = instancierCarte(c);
      liste.append(el('div', { class: 'carte-ligne' },
        el('span', { class: 'tag' }, TYPES[c.type || 'classique'].split(' ')[0]),
        el('div', { class: 'grow carte-ligne-corps' }, prose(inst.recto), el('div', { class: 'faint carte-ligne-verso' }, prose(inst.verso))),
        el('span', { class: 'faint nowrap' }, r ? `dû ${relativeDays(r.due)}` : 'jamais vue'),
        p.virtuel ? null : el('button', { class: 'carte-bouton', title: 'Modifier', onClick: () => formulaireCarte(p, c, () => vuePaquet(p.id)) }, '✎'),
        el('button', {
          class: 'carte-bouton', title: 'Supprimer',
          onClick: async () => {
            if (!await confirmDialog('Supprimer cette carte ?', inst.recto.slice(0, 80), { danger: true })) return;
            if (p.virtuel) { delete S.data.reviews[c.id]; save('reviews'); } else { p.cartes = p.cartes.filter((x) => x.id !== c.id); enregistrerPaquets(); }
            vuePaquet(p.id);
          },
        }, '✕')));
    }
    zone.append(liste);
  }

  // --- Étude
  // `options.sortie` : où revenir en quittant, quand l'étude a été lancée d'un
  // autre écran (les listes) ; `options.fil` : le fil d'Ariane qui va avec.
  function etudier(paquet, mode, cartesDonnees = null, options = {}) {
    const quitter = options.sortie || (() => (paquet ? vuePaquet(paquet.id) : ensemble()));
    const source = cartesDonnees || paquet.cartes.map((c) => ({ ...c, paquet: paquet.id }));
    if (!source.length) return toast('Aucune carte à étudier.', 'warn');
    // Dues d'abord, puis les autres ; ordre mélangé à l'intérieur de chaque groupe.
    const dus = new Set(dueCards().map((c) => c.id));
    const melanger = (a) => a.map((x) => [Math.random(), x]).sort((u, v) => u[0] - v[0]).map((x) => x[1]);
    const file = [...melanger(source.filter((c) => dus.has(c.id))), ...melanger(source.filter((c) => !dus.has(c.id)))];
    const versos = source.map((c) => instancierCarte(c).verso);
    const titre = paquet ? paquet.nom : 'À revoir aujourd\'hui';
    setCrumbs([...(options.fil || [{ label: 'Révisions', route: 'revisions' }, ...(paquet ? [{ label: paquet.nom }] : [])]), { label: MODES[mode].libelle }]);
    let index = 0;
    let bons = 0;
    let faux = 0;
    const debut = Date.now();

    const noter = (carte, q) => {
      if (mode === 'test') return;
      ensureCard(carte.id, { paquet: carte.paquet });
      gradeCard(carte.id, q);
      if (carte.nodeId) bumpMastery(carte.nodeId, q === 0 ? -2 : q === 1 ? 0 : q === 2 ? 2 : 3, 'revision');
      feedGoals(logActivity('revision', { ref: carte.nodeId || null, label: `Révision : ${titre}` }));
    };

    const fin = () => {
      ecouter(null);
      clear(zone);
      const total = bons + faux;
      const minutes = Math.max(1, Math.round((Date.now() - debut) / 60000));
      if (mode === 'test') feedGoals(logActivity('revision', { minutes, label: `Test : ${titre} — ${bons}/${total}` }));
      zone.append(el('div', { class: 'card center', style: { padding: '36px' } },
        el('div', { style: { fontSize: '2.4rem' } }, total && bons / total >= 0.8 ? '★' : '✓'),
        el('h2', {}, `${bons} / ${total}`),
        el('p', { class: 'muted' }, `${MODES[mode].libelle} · ${titre} · ${minutes} min`),
        el('div', { class: 'row', style: { justifyContent: 'center' } },
          el('button', { class: 'btn', onClick: quitter }, 'Retour'),
          el('button', { class: 'btn btn-primary', onClick: () => etudier(paquet, mode, cartesDonnees, options) }, '↻ Recommencer'))));
    };

    const suivant = () => { index += 1; if (index >= file.length) fin(); else poser(); };

    function poser() {
      clear(zone);
      const carte = file[index];
      const inst = instancierCarte(carte);
      const tete = el('div', { class: 'quiz-progress' },
        el('span', {}, `${index + 1} / ${file.length}`),
        el('span', { class: 'spacer' }),
        el('span', { class: 'faint' }, `${MODES[mode].libelle} · ${bons} ✓ ${faux} ✗`),
        el('button', { class: 'btn btn-small', onClick: quitter }, 'Quitter'));
      const recto = el('div', { class: 'card etude-recto' }, prose(inst.recto));
      const corps = el('div', { class: 'quiz' }, tete, recto);
      zone.append(corps);

      if (mode === 'cartes') {
        const verso = el('div', { class: 'card etude-verso', hidden: true }, prose(inst.verso),
          el('div', { class: 'row', style: { marginTop: '12px', justifyContent: 'center' } },
            el('button', { class: 'btn btn-danger', onClick: () => { faux += 1; noter(carte, 0); suivant(); } }, '1 · Je ne savais pas'),
            el('button', { class: 'btn', onClick: () => { bons += 1; noter(carte, 1); suivant(); } }, '2 · Difficile'),
            el('button', { class: 'btn btn-primary', onClick: () => { bons += 1; noter(carte, 3); suivant(); } }, '3 · Je savais')));
        const retourner = el('button', { class: 'btn btn-primary btn-block', onClick: () => { verso.hidden = false; retourner.hidden = true; } }, 'Retourner (Espace)');
        corps.append(retourner, verso);
        recto.addEventListener('click', () => retourner.click());
        ecouter((e) => {
          if (e.code === 'Space' && !retourner.hidden) { e.preventDefault(); retourner.click(); }
          else if (!verso.hidden && ['1', '2', '3'].includes(e.key)) verso.querySelectorAll('button')[Number(e.key) - 1].click();
        });
        return;
      }

      if (mode === 'apprendre') {
        const choix = choixQcm(inst, versos);
        const boutons = el('div', { class: 'etude-choix' });
        let repondu = false;
        choix.forEach((c, i) => {
          const b = el('button', { class: 'btn etude-choix-bouton', onClick: () => {
            if (repondu) return;
            repondu = true;
            for (const [k, x] of [...boutons.children].entries()) {
              x.classList.toggle('bon', choix[k].bon);
              x.classList.toggle('faux', k === i && !choix[k].bon);
            }
            if (c.bon) { bons += 1; noter(carte, 3); } else { faux += 1; noter(carte, 0); }
            corps.append(el('button', { class: 'btn btn-primary btn-block', onClick: suivant }, 'Suivant (Entrée)'));
          } }, el('kbd', {}, String(i + 1)), prose(c.texte));
          boutons.append(b);
        });
        corps.append(boutons);
        ecouter((e) => {
          if (!repondu && ['1', '2', '3', '4'].includes(e.key)) boutons.children[Number(e.key) - 1]?.click();
          else if (repondu && e.key === 'Enter') suivant();
        });
        return;
      }

      // écrire / test
      const saisie = el('input', { type: 'text', class: 'mono etude-saisie', placeholder: inst.type === 'trou' && inst.reponses?.length > 1 ? 'réponses séparées par ;' : 'ta réponse' });
      enveloppesLatex(saisie);
      const retour = el('div', { class: 'etude-retour', hidden: true });
      let verifie = false;
      const valider = () => {
        if (verifie) return suivant();
        verifie = true;
        const r = verifierReponse(inst, saisie.value);
        retour.hidden = false;
        clear(retour);
        const verdict = el('div', {});
        if (r.ok) { bons += 1; noter(carte, 3); verdict.append(el('div', { class: 'callout propriete' }, el('div', { class: 'callout-head' }, '✓ Juste'), prose(inst.verso))); }
        else {
          faux += 1;
          noter(carte, 0);
          verdict.append(el('div', { class: 'callout piege' }, el('div', { class: 'callout-head' }, r.raison === 'vide' ? 'Pas de réponse' : '✗ Non'),
            el('div', { class: 'faint' }, 'Attendu :'), prose(inst.verso),
            // On peut se faire compter juste — une forme équivalente que le
            // correcteur n'a pas reconnue, par exemple. Le bouton « Suivant »
            // reste en place : seul le verdict change.
            el('button', {
              class: 'btn btn-small', style: { marginTop: '6px' },
              onClick: () => {
                faux -= 1; bons += 1;
                if (mode !== 'test') gradeCard(carte.id, 2);
                clear(verdict);
                verdict.append(el('div', { class: 'callout propriete' }, el('div', { class: 'callout-head' }, '✓ Compté juste')));
              },
            }, 'J\'avais bon quand même')));
        }
        retour.append(verdict, el('button', { class: 'btn btn-primary btn-block', style: { marginTop: '8px' }, onClick: suivant }, 'Suivant (Entrée)'));
      };
      corps.append(el('div', { class: 'row', style: { marginTop: '10px' } }, saisie, el('button', { class: 'btn btn-primary', onClick: valider }, 'Vérifier')), retour);
      saisie.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); valider(); } });
      ecouter((e) => { if (e.key === 'Enter' && verifie && document.activeElement !== saisie) suivant(); });
      setTimeout(() => saisie.focus(), 40);
    }
    poser();
  }

  // `etude/<liste>/<mode>[/inverse]` : étude lancée depuis l'écran des listes,
  // où l'on revient en quittant.
  const [racine, idListe, modeVoulu, sens] = String(param || '').split('/');
  if (racine === 'etude' && paquetParId(idListe) && MODES[modeVoulu]) {
    const p = paquetParId(idListe);
    const cartes = p.cartes.map((c) => ({ ...c, paquet: p.id }));
    etudier(p, modeVoulu, sens === 'inverse' ? inverser(cartes) : cartes, {
      sortie: () => navigate('listes', p.id),
      fil: [{ label: 'Listes', route: 'listes' }, { label: p.nom, route: 'listes', param: p.id }],
    });
    return;
  }
  if (param && param.startsWith('paquet/')) vuePaquet(param.slice(7));
  else ensemble();
}
