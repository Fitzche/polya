// Entraînement TeScIA : composer une copie sur un sujet réel, la rendre, la
// noter, et repartir vers la leçon quand une question a raté.
//
// Trois écrans : la liste des sujets avec leurs notes, la composition, et la
// correction. La copie en cours est enregistrée à chaque réponse : fermer
// l'application au milieu d'une épreuve ne perd rien.

import { el, clear, prose, toast, formatDate, modal, confirmDialog, progressBar } from '../ui.js';
import { S, save, lesSujets, sujetTescia, node, ficheDe } from '../state.js';
import {
  corriger, parExercice, parNotion, questionsDe, progression, dureeMinutes, penaliteQcm, BAREME,
} from '../components/tescia.js';
import { carteSerie, ecranSerie } from './tescia-serie.js';

const LETTRES = ['A', 'B', 'C', 'D', 'E', 'F'];
const NATURE = {
  qcm: { court: 'M', titre: 'choix multiple' },
  brute: { court: 'L', titre: 'réponse brute' },
  redige: { court: 'R', titre: 'réponse rédigée' },
};

const etatDe = (id) => {
  S.data.tescia = S.data.tescia || {};
  S.data.tescia[id] = S.data.tescia[id] || { encours: null, copies: [] };
  return S.data.tescia[id];
};
const enregistrer = () => save('tescia');

export default function tescia({ host, param, navigate, setCrumbs }) {
  const zone = el('div', {});
  host.append(zone);

  const [route, id] = String(param || '').split('/');
  if (route === 'sujet' && sujetTescia(id)) composer(id);
  else if (route === 'copie' && sujetTescia(id)) corrigerCopie(id);
  else if (route === 'serie' && lesSujets().length) ecranSerie({ zone, param: id, navigate, setCrumbs });
  else liste();

  // --- Écran 1 : les sujets
  function liste() {
    setCrumbs([{ label: 'TeScIA' }]);
    clear(zone);
    const sujets = lesSujets();

    zone.append(el('div', { class: 'row', style: { marginBottom: '6px' } },
      el('h1', { style: { margin: 0 } }, 'Entraînement TeScIA'),
      el('span', { class: 'spacer' }),
      el('button', { class: 'btn btn-small', onClick: aide }, '? Barème')));

    if (!sujets.length) {
      zone.append(el('div', { class: 'empty' }, el('div', { class: 'big' }, '⏱'), el('h2', {}, 'Aucun sujet'),
        el('p', {}, 'Les sujets se rangent dans content/tescia/, un fichier par épreuve.')));
      return;
    }

    // S'entraîner un quart d'heure, sur des questions de tous les sujets.
    zone.append(carteSerie({ navigate }));

    // Vue d'ensemble des notes.
    const toutes = sujets.flatMap((s) => etatDe(s.id).copies);
    const p = progression(toutes);
    if (p.nombre) {
      zone.append(el('div', { class: 'card travail', style: { margin: '10px 0 14px' } },
        el('div', { class: 'card-title' }, el('h3', {}, 'Tes notes'),
          el('span', { class: 'faint' }, `${p.nombre} copie(s)`)),
        el('div', { class: 'grid grid-4' },
          mesure(`${p.moyenne}/20`, 'moyenne'),
          mesure(`${p.meilleure}/20`, 'meilleure'),
          mesure(`${p.derniere}/20`, 'dernière'),
          mesure(p.evolution === null ? '—' : `${p.evolution > 0 ? '+' : ''}${p.evolution}`, 'évolution', 'depuis la première'))));
    }

    const grille = el('div', { class: 'grid grid-2' });
    for (const s of sujets) {
      const e = etatDe(s.id);
      const pr = progression(e.copies);
      const nb = questionsDe(s).length;
      const enCours = e.encours && Object.keys(e.encours.reponses || {}).length;
      grille.append(el('div', { class: 'card' },
        el('div', { class: 'card-title' },
          el('h3', {}, s.titre),
          pr.derniere !== null ? el('span', { class: `tag ${pr.meilleure >= 12 ? 'accent' : ''}` }, `${pr.derniere}/20`) : el('span', { class: 'tag' }, 'jamais fait')),
        el('div', { class: 'faint' }, `${s.date} · ${s.duree} min · ${nb} questions · ${s.exercices.length} exercices`),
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
          }, '✕') : null)));
    }
    zone.append(grille);

    zone.append(el('p', { class: 'faint', style: { marginTop: '14px' } },
      'Les réponses des QCM viennent des corrigés officiels de l\'AORES, case par case. '
      + 'Les réponses brutes (L) aussi, sauf pour 2026 : l\'AORES n\'a publié que le corrigé des QCM cette '
      + 'année-là, celles-là ont donc été établies puis vérifiées par le calcul. Le barème, lui, est une '
      + 'convention de Polya. Si une réponse te paraît fausse, le bouton « Contester » de la correction '
      + 'te permet de la signaler.'));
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
      el('p', { class: 'faint', style: { marginTop: '10px' } }, 'La note sur 20 se calcule sur le total du sujet, pas sur les seules questions traitées.')),
    { actions: [{ label: 'Fermer' }], width: '620px' });
  }

  // --- Écran 2 : composer
  function composer(idSujet) {
    const s = sujetTescia(idSujet);
    const e = etatDe(idSujet);
    if (!e.encours) e.encours = { reponses: {}, auto: {}, debut: new Date().toISOString() };
    const c = e.encours;
    setCrumbs([{ label: 'TeScIA', route: 'tescia' }, { label: s.titre }]);
    clear(zone);

    const questions = questionsDe(s);
    const compteur = el('span', { class: 'tag' });
    const majCompteur = () => {
      const n = questions.filter((q) => c.reponses[q.id] !== undefined && c.reponses[q.id] !== '').length;
      compteur.textContent = `${n} / ${questions.length} traitées`;
    };

    zone.append(el('div', { class: 'row', style: { marginBottom: '4px' } },
      el('div', { class: 'grow' }, el('h1', { style: { margin: 0 } }, s.titre),
        el('div', { class: 'faint' }, `${s.duree} minutes · commencé ${formatDate(c.debut)}`)),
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
      el('button', { class: 'btn btn-primary', onClick: () => rendre(idSujet) }, '✓ Rendre la copie')));

    zone.append(el('p', { class: 'faint' },
      'Tes réponses sont enregistrées au fur et à mesure : tu peux fermer et reprendre. '
      + 'Ne réponds jamais au hasard à un QCM — une erreur coûte des points, une case vide n\'en coûte aucun.'));

    for (const [i, ex] of s.exercices.entries()) {
      const bloc = el('div', { class: 'card tescia-exercice' });
      bloc.append(el('h2', { style: { marginTop: 0 } }, ex.titre));
      if (ex.enonce) bloc.append(prose(ex.enonce));
      for (const q of ex.questions) bloc.append(carteQuestion(q, c, majCompteur));
      zone.append(bloc);
      if (i === s.exercices.length - 1) {
        zone.append(el('div', { class: 'row', style: { justifyContent: 'center', margin: '16px 0 40px' } },
          el('button', { class: 'btn btn-primary', onClick: () => rendre(idSujet) }, '✓ Rendre la copie')));
      }
    }
    majCompteur();
  }

  function carteQuestion(q, c, apres) {
    const n = NATURE[q.type];
    const bloc = el('div', { class: `tescia-question tescia-${q.type}`, dataset: { question: q.id } });
    if (q.sousTitre) bloc.append(el('h3', { class: 'tescia-soustitre' }, q.sousTitre));
    bloc.append(el('div', { class: 'row tescia-tete' },
      el('span', { class: 'tescia-num', title: n.titre }, q.id),
      el('div', { class: 'grow' }, prose(q.enonce))));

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

  function rendre(idSujet) {
    const s = sujetTescia(idSujet);
    const e = etatDe(idSujet);
    const c = e.encours;
    const res = corriger(s, c.reponses, c.auto);
    const blancs = res.compte.blanc;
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
      navigate('tescia', `copie/${idSujet}`);
    };
    if (!blancs) return suite();
    modal('Rendre la copie ?', el('div', {},
      el('p', {}, `${res.traitees} question(s) traitée(s) sur ${res.questions}.`),
      el('p', { class: 'faint' }, `${blancs} question(s) restent blanches. Elles ne retirent aucun point, mais n'en rapportent pas non plus.`)),
    { actions: [{ label: 'Continuer la copie' }, { label: 'Rendre', class: 'btn-primary', onClick: suite }] });
    return undefined;
  }

  // --- Écran 3 : la correction
  function corrigerCopie(idSujet) {
    const s = sujetTescia(idSujet);
    const e = etatDe(idSujet);
    const copie = e.copies[e.copies.length - 1];
    if (!copie) return liste();
    setCrumbs([{ label: 'TeScIA', route: 'tescia' }, { label: s.titre, route: 'tescia' }, { label: 'Correction' }]);
    clear(zone);

    const res = corriger(s, copie.reponses, copie.auto);
    const pr = progression(e.copies);

    zone.append(el('div', { class: 'row', style: { marginBottom: '10px' } },
      el('div', { class: 'grow' }, el('h1', { style: { margin: 0 } }, `${res.note20} / 20`),
        el('div', { class: 'faint' }, `${s.titre} · ${formatDate(copie.date)} · ${copie.duree} min`)),
      el('button', { class: 'btn btn-small', onClick: () => navigate('tescia') }, 'Tous les sujets'),
      el('button', { class: 'btn btn-small btn-primary', onClick: () => { e.encours = null; enregistrer(); navigate('tescia', `sujet/${idSujet}`); } }, '↻ Refaire')));

    zone.append(el('div', { class: 'grid grid-4', style: { marginBottom: '14px' } },
      mesure(res.compte.juste, 'justes'),
      mesure(res.compte.faux, 'fausses', `${penaliteQcm(5).toFixed(2)} pt chacune`),
      mesure(res.compte.blanc, 'blanches'),
      mesure(`${res.points} / ${res.total}`, 'points')));

    if (pr.nombre > 1) {
      zone.append(el('div', { class: 'card', style: { marginBottom: '14px' } },
        el('div', { class: 'card-title' }, el('h3', {}, 'Tes copies sur ce sujet'), el('span', { class: 'faint' }, `moyenne ${pr.moyenne}/20`)),
        el('div', { class: 'tescia-historique' }, e.copies.map((x, i) => el('div', { class: 'tescia-barre', title: `${formatDate(x.date)} — ${x.note20}/20` },
          el('div', { class: 'tescia-barre-remplie', style: { height: `${Math.max(3, (x.note20 / 20) * 100)}%` } }),
          el('span', { class: 'faint' }, String(i + 1)))))));
    }

    // Par exercice.
    const exs = parExercice(s, res);
    const carteEx = el('div', { class: 'card', style: { marginBottom: '14px' } },
      el('div', { class: 'card-title' }, el('h3', {}, 'Par exercice')));
    for (const x of exs) {
      carteEx.append(el('div', { style: { marginBottom: '8px' } },
        el('div', { class: 'row tight' },
          el('span', { class: 'grow' }, x.titre),
          el('span', { class: 'faint' }, `${x.juste} ✓ · ${x.faux} ✗ · ${x.blanc} blanches`),
          el('span', { class: 'tag' }, `${Math.round(x.points * 10) / 10}/${x.total}`)),
        progressBar(x.total ? Math.max(0, x.points) / x.total : 0)));
    }
    zone.append(carteEx);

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
          el('button', { class: 'btn btn-small', onClick: () => navigate('arbre', n.notion) }, '▤ La leçon')));
      }
      zone.append(carteN);
    }

    // Le détail, question par question.
    for (const [i, ex] of s.exercices.entries()) {
      const bloc = el('div', { class: 'card tescia-exercice' });
      bloc.append(el('h2', { style: { marginTop: 0 } }, ex.titre));
      for (const q of ex.questions) {
        const d = res.details.find((x) => x.question.id === q.id);
        bloc.append(carteCorrigee(q, d, copie, idSujet));
      }
      zone.append(bloc);
      if (i === s.exercices.length - 1) zone.append(el('div', { style: { height: '30px' } }));
    }
  }

  function carteCorrigee(q, d, copie, idSujet) {
    const etat = !d.auto ? 'redige' : (!d.repondu ? 'blanc' : (d.juste ? 'juste' : 'faux'));
    const bloc = el('div', { class: `tescia-question tescia-corrigee ${etat}` });
    const marque = { juste: '✓', faux: '✗', blanc: '–', redige: '✎' }[etat];

    bloc.append(el('div', { class: 'row tescia-tete' },
      el('span', { class: `tescia-num ${etat}` }, `${marque} ${q.id}`),
      el('div', { class: 'grow' }, prose(q.enonce)),
      el('span', { class: 'faint nowrap' }, `${d.points > 0 ? '+' : ''}${Math.round(d.points * 100) / 100}`)));

    if (q.type === 'qcm') {
      const mienne = copie.reponses[q.id];
      const choix = el('div', { class: 'tescia-choix corrige' });
      (q.choix || []).forEach((texte, k) => {
        const bon = k === q.reponse;
        const choisi = mienne === k;
        choix.append(el('div', { class: `tescia-choix-bouton${bon ? ' bon' : ''}${choisi && !bon ? ' faux' : ''}` },
          el('kbd', {}, LETTRES[k]), prose(texte),
          choisi ? el('span', { class: 'faint nowrap' }, ' ← ta réponse') : null));
      });
      bloc.append(choix);
    } else if (q.type === 'brute') {
      bloc.append(el('div', { class: 'tescia-reponse' },
        el('div', {}, el('span', { class: 'faint' }, 'Ta réponse : '), el('code', {}, copie.reponses[q.id] || '—')),
        el('div', {}, el('span', { class: 'faint' }, 'Attendu : '), el('code', {}, String(q.reponse)))));
    } else {
      const note = copie.auto[q.id];
      const boutons = el('div', { class: 'row', style: { gap: '4px', marginTop: '6px' } },
        el('span', { class: 'faint' }, 'Auto-évaluation :'),
        ...[[0, 'Rien'], [0.5, 'À moitié'], [1, 'Juste']].map(([v, lib]) => el('button', {
          class: `btn btn-small${note === v ? ' btn-primary' : ''}`,
          onClick: () => {
            copie.auto[q.id] = v;
            const r = corriger(sujetTescia(idSujet), copie.reponses, copie.auto);
            copie.note20 = r.note20;
            copie.points = r.points;
            enregistrer();
            corrigerCopie(idSujet);
          },
        }, lib)));
      bloc.append(el('div', { class: 'tescia-reponse' },
        el('div', { class: 'faint' }, 'Ta rédaction :'),
        el('pre', { class: 'mono tescia-rendu' }, copie.reponses[q.id] || '—')), boutons);
    }

    // Le cours est porté par le chapitre, pas par la feuille : on envoie sur le
    // nœud qui a vraiment une fiche, sinon le bouton ouvrirait un écran nu et
    // l'application prétendrait à tort que la leçon reste à écrire.
    const noeud = q.notion ? node(q.notion) : null;
    const porteur = q.notion ? ficheDe(q.notion) : null;
    const cible = porteur ? porteur.id : q.notion;
    bloc.append(el('div', { class: 'row', style: { marginTop: '8px', gap: '6px' } },
      noeud ? el('button', { class: 'btn btn-small', onClick: () => navigate('arbre', cible) },
        `▤ Leçon : ${porteur ? porteur.noeud.title : noeud.title}`) : el('span', { class: 'faint' }, 'notion non rattachée'),
      noeud && porteur && porteur.id !== q.notion
        ? el('span', { class: 'faint' }, `— ${noeud.title}`) : null,
      noeud && !porteur ? el('span', { class: 'faint' }, '(fiche à écrire)') : null,
      el('span', { class: 'spacer' }),
      el('button', {
        class: 'carte-bouton', title: 'Contester la réponse attendue',
        onClick: () => contester(q, idSujet),
      }, '⚑')));
    return bloc;
  }

  function contester(q, idSujet) {
    modal('Contester la réponse attendue', el('div', {},
      el('p', { class: 'muted' }, q.type === 'qcm'
        ? 'Cette réponse est relevée sur le corrigé officiel de l\'AORES (la case noircie). '
          + 'Une erreur de relevé ou de transcription de l\'énoncé reste possible.'
        : 'Réponse relevée sur la feuille-réponse officielle de l\'AORES — sauf pour les sujets 2026, '
          + 'dont seul le corrigé des QCM a été publié : celles-là ont été établies puis vérifiées par le calcul.'),
      el('p', {}, el('strong', {}, `${q.id} — `), 'réponse enregistrée : ',
        el('code', {}, q.type === 'qcm' ? LETTRES[q.reponse] : String(q.reponse))),
      el('p', { class: 'faint' }, `Fichier à corriger : content/tescia/${idSujet.toUpperCase()}.json, question ${q.id}.`)),
    { actions: [{ label: 'Fermer' }], width: '560px' });
  }
}
