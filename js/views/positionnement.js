import { el, clear, prose, toast, progressBar, formatDate, md } from '../ui.js';
import { S, save, setMastery, node, logActivity, feedGoals, invalidateMastery, allNodes } from '../state.js';
import {
  createRun, describeTheta, LEVEL_DIFFICULTY, PALIERS, probability, hasard,
} from '../placement-engine.js';
import { corriger, corrigerRedactionLocale, compiler, normaliserSaisie } from '../reponses.js';
import { autocompletionLatex } from '../components/latex.js';

const LEVELS = [
  ['2nde', 'Seconde'], ['1ere', 'Première'], ['tle-spe', 'Terminale spécialité'],
  ['tle-expertes', 'Terminale + expertes'], ['prepa1', 'Prépa 1re / L1'], ['prepa2', 'Prépa 2e / L2-L3'],
];

const LENGTHS = [
  [40, 'Rapide', '40 questions au plus', '≈ 20 min'],
  [80, 'Standard', '80 questions au plus', '≈ 40 min'],
  [130, 'Complet', '130 questions au plus', '≈ 1 h 10'],
  [200, 'Exhaustif', '200 questions au plus', '≈ 1 h 45'],
];

const LIBELLE_TYPE = {
  qcm: 'choix unique', multiple: 'choix multiples', vraifaux: 'vrai / faux',
  numerique: 'réponse numérique', expression: 'expression à écrire',
  texte: 'réponse courte', ordre: 'à remettre dans l\'ordre', redaction: 'rédaction',
  ensemble: 'ensemble de valeurs',
};
// Les formats où l'on écrit sa réponse, comparée ensuite à l'attendue.
const ECRITES = new Set(['numerique', 'expression', 'texte', 'ensemble']);

let run = null;
let current = null;
let answered = 0;
let feedback = true;
let arretAdaptatif = true;

export default function positionnement({ host, navigate, setCrumbs }) {
  setCrumbs([{ label: 'Test de positionnement' }]);
  if (run && current) return renderQuestion(host, navigate);
  if (run && !current) return renderReport(host, navigate);
  renderIntro(host, navigate);
}

// --- Écran d'accueil ---------------------------------------------------------

function renderIntro(host, navigate) {
  const bank = S.content.placement;
  const byBranch = new Map();
  const byType = new Map();
  for (const q of bank) {
    const branch = node(q.node)?.path?.[0];
    if (branch) byBranch.set(branch, (byBranch.get(branch) || 0) + 1);
    const t = q.type || 'qcm';
    byType.set(t, (byType.get(t) || 0) + 1);
  }
  const libres = bank.filter((q) => (q.type || 'qcm') !== 'qcm').length;

  let level = S.data.profile.level || 'tle-spe';
  let length = 80;
  const chosen = new Set(byBranch.keys());
  const runs = S.data.placement?.runs || [];

  const levelRow = el('div', { class: 'pill-row' });
  const lengthRow = el('div', { class: 'grid grid-4' });
  const branchRow = el('div', { class: 'pill-row' });

  const paintPills = () => {
    clear(levelRow);
    for (const [v, label] of LEVELS) {
      levelRow.append(el('button', { class: `pill${level === v ? ' on' : ''}`, onClick: () => { level = v; paintPills(); } }, label));
    }
    clear(branchRow);
    for (const [b, count] of byBranch) {
      branchRow.append(el('button', {
        class: `pill${chosen.has(b) ? ' on' : ''}`,
        onClick: () => { chosen.has(b) ? chosen.delete(b) : chosen.add(b); paintPills(); },
      }, `${node(b)?.title || b} · ${count}`));
    }
    clear(lengthRow);
    for (const [v, titre, detail, temps] of LENGTHS) {
      lengthRow.append(el('button', {
        class: `choice${length === v ? ' correct' : ''}`,
        onClick: () => { length = v; paintPills(); },
      }, el('div', {},
        el('div', { style: { fontWeight: '600' } }, titre),
        el('div', { class: 'faint' }, detail),
        el('div', { class: 'faint' }, temps))));
    }
  };
  paintPills();

  host.append(el('div', { class: 'quiz' },
    el('h1', {}, 'Test de positionnement'),
    el('p', { class: 'muted' },
      'Le test situe ton niveau sur une échelle continue qui va de la seconde au L3. '
      + 'Chaque question est choisie en fonction de tes réponses précédentes : il monte quand tu réussis, '
      + 'redescend quand tu bloques, et balaie toutes les branches de l\'arbre.'),

    el('div', { class: 'callout note' },
      el('div', { class: 'callout-head' }, 'Ce que fait le test'),
      prose(
        `**${bank.length} questions** en réserve, dont **${libres} à réponse libre** (${Math.round(100 * libres / Math.max(1, bank.length))} %) : `
        + 'tu écris le résultat au lieu de cocher, ce qui supprime le hasard et rend l\'estimation nettement plus fiable.\n\n'
        + 'Les réponses sont corrigées **en local** : une expression est acceptée sous toutes ses formes équivalentes '
        + '($x^2+2x+1$ vaut $(x+1)^2$). Aucune connexion, aucun service extérieur.',
      )),

    el('div', { class: 'card' },
      el('div', { class: 'card-title' }, el('h3', {}, 'Ton niveau actuel')),
      el('p', { class: 'faint' }, 'Simple point de départ : le test corrige cette estimation dès les dix premières questions, et le résultat final n\'en dépend pas.'),
      levelRow),

    el('div', { class: 'card' },
      el('div', { class: 'card-title' }, el('h3', {}, 'Longueur maximale')),
      lengthRow,
      el('label', { class: 'row', style: { marginTop: '12px' } },
        (() => {
          const cb = el('input', { type: 'checkbox' });
          cb.checked = arretAdaptatif;
          cb.addEventListener('change', () => { arretAdaptatif = cb.checked; });
          return cb;
        })(),
        el('span', {}, 'S\'arrêter dès que le niveau est établi avec certitude (souvent 40 à 60 questions suffisent)'))),

    el('div', { class: 'card' },
      el('div', { class: 'card-title' }, el('h3', {}, 'Matières évaluées')),
      branchRow),

    el('div', { class: 'card' },
      el('label', { class: 'row' },
        (() => {
          const cb = el('input', { type: 'checkbox' });
          cb.checked = feedback;
          cb.addEventListener('change', () => { feedback = cb.checked; });
          return cb;
        })(),
        el('span', {}, 'Afficher la correction après chaque question — le test devient aussi une séance de révision'))),

    el('div', { class: 'row', style: { marginTop: '16px' } },
      el('button', {
        class: 'btn btn-primary btn-block', style: { padding: '13px' },
        onClick: () => {
          if (!bank.length) return toast('La banque de questions est vide.', 'error');
          if (!chosen.size) return toast('Choisis au moins une matière.', 'error');
          S.data.profile.level = level;
          save('profile');
          run = createRun({
            bank, treeIndex: S.content.index, length,
            startLevel: level, branches: [...chosen], arretAdaptatif,
          });
          answered = 0;
          current = run.next();
          navigate('positionnement');
        },
      }, 'Commencer le test')),

    runs.length ? el('div', { class: 'card', style: { marginTop: '18px' } },
      el('div', { class: 'card-title' }, el('h3', {}, 'Bilans précédents')),
      ...runs.slice().reverse().slice(0, 5).map((r) => el('div', { class: 'row tight', style: { padding: '5px 0' } },
        el('span', { class: 'grow', style: { flex: 1 } }, formatDate(r.date)),
        el('span', { class: 'tag' }, `${r.correct}/${r.total}`),
        el('span', { class: 'tag accent' }, describeTheta(r.globalTheta))))) : null));
}

// --- Question ----------------------------------------------------------------

// Situe l'élève sur l'échelle 1-7 pendant le test : voir le curseur monter est
// le retour le plus parlant qu'un test adaptatif puisse donner.
function jauge(theta, repondues) {
  const pct = Math.max(0, Math.min(100, ((theta - 1) / 6) * 100));
  // Sur les premières questions l'estimation oscille énormément : annoncer
  // « bases de collège à consolider » après une seule réponse ratée est faux et
  // décourageant. On attend d'avoir de quoi conclure.
  const etabli = repondues >= 8;
  return el('div', { class: 'echelle' },
    el('div', { class: 'echelle-piste' },
      ...PALIERS.slice(0, -1).map((p) => el('span', {
        class: 'echelle-cran', style: { left: `${((p.difficulte - 1) / 6) * 100}%` }, title: p.libelle,
      })),
      el('div', { class: `echelle-curseur${etabli ? '' : ' provisoire'}`, style: { left: `${pct}%` } })),
    el('div', { class: 'echelle-libelle faint' },
      etabli ? describeTheta(theta) : 'estimation en cours…'));
}

function renderQuestion(host, navigate) {
  const q = current;
  const n = node(q.node);
  const type = q.type || 'qcm';
  const zone = el('div', { class: 'quiz' });
  host.append(zone);

  const parents = (n?.path || []).slice(0, -1).map((p) => node(p)?.title).filter(Boolean);

  zone.append(el('div', { class: 'quiz-progress' },
    el('span', {}, `Question ${answered + 1}${run.length < 999 ? ` / ${run.length} max` : ''}`),
    el('span', { style: { flex: 1 } }, progressBar(answered / run.length)),
    el('span', { class: 'tag' }, `difficulté ${(q.difficulty ?? 4)}/7`),
    el('span', { class: 'tag violet', title: parents.join(' › ') }, n?.title || q.node)));

  zone.append(jauge(run.theta, answered));

  zone.append(el('div', { class: 'card' },
    el('div', { class: 'row tight', style: { marginBottom: '8px' } },
      el('span', { class: 'tag blue' }, LIBELLE_TYPE[type] || type),
      el('span', { class: 'spacer' }),
      parents.length ? el('span', { class: 'faint' }, parents.slice(-2).join(' › ')) : null),
    el('div', { class: 'quiz-stem' }, prose(q.enonce || q.stem || '')),
    q.indication ? el('details', { class: 'indice' },
      el('summary', {}, 'Indication'), prose(q.indication)) : null));

  const controls = el('div', {});
  const feedbackBox = el('div', {});
  zone.append(controls, feedbackBox);

  const onNextKey = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); nextQuestion(); }
  };

  function nextQuestion() {
    document.removeEventListener('keydown', onNextKey);
    current = run.next();
    clear(host);
    if (!current) renderReport(host, navigate);
    else renderQuestion(host, navigate);
  }

  // Boucle commune : enregistrer, montrer la correction, enchaîner.
  const finir = (resultat, { skipped = false } = {}) => {
    run.answer(q, { ...resultat, skipped });
    answered += 1;
    for (const c of controls.querySelectorAll('button, input, textarea')) c.disabled = true;

    if (!feedback) return nextQuestion();

    const score = resultat.score ?? 0;
    const ton = skipped ? 'note' : (score >= 0.99 ? 'propriete' : (score > 0 ? 'methode' : 'piege'));
    const titre = skipped ? 'Passée'
      : (score >= 0.99 ? 'Correct' : (score > 0 ? `Partiellement juste (${Math.round(score * 100)} %)` : 'Incorrect'));

    const tete = el('div', { class: 'callout-head' }, titre);
    const encadre = el('div', { class: `callout ${ton}`, style: { marginTop: '14px' } },
      tete,
      resultat.message ? el('div', { class: 'faint', style: { marginBottom: '6px' } }, resultat.message) : null,
      prose(q.explication || q.explain || reponseLisible(q)),
      n ? el('a', { onClick: () => navigate('arbre', q.node) }, `Revoir « ${n.title} »`) : null);
    feedbackBox.append(encadre);
    // Réponse écrite refusée : la comparaison bute parfois sur une écriture
    // juste qu'elle ne sait pas ramener à l'attendue. L'élève peut la faire
    // compter, et revenir dessus tant qu'il n'est pas passé à la suivante.
    if (!skipped && score < 0.99 && ECRITES.has(type)) {
      let forcee = false;
      const bouton = el('button', { class: 'btn btn-small', style: { marginTop: '8px' } }, 'J\'avais bon quand même');
      bouton.addEventListener('click', () => {
        forcee = !forcee;
        run.requalifier(q.id, forcee ? { score: 1, correct: true, forcee: true } : resultat);
        encadre.className = `callout ${forcee ? 'propriete' : ton}`;
        tete.textContent = forcee ? 'Compté juste à ta demande' : titre;
        bouton.textContent = forcee ? 'Annuler' : 'J\'avais bon quand même';
      });
      encadre.append(el('div', {}, bouton));
    }
    feedbackBox.append(el('button', {
      class: 'btn btn-primary btn-block', style: { marginTop: '12px' }, onClick: nextQuestion,
    }, 'Question suivante (Entrée)'));
    document.addEventListener('keydown', onNextKey);
    feedbackBox.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };

  construireControles(type, q, controls, finir);

  controls.append(el('div', { class: 'row', style: { marginTop: '14px' } },
    el('button', {
      class: 'btn btn-small',
      onClick: () => finir({ score: 0, correct: false }, { skipped: true }),
    }, 'Je ne sais pas'),
    el('span', { class: 'spacer' }),
    el('button', {
      class: 'btn btn-small btn-danger',
      onClick: () => { current = null; clear(host); renderReport(host, navigate); },
    }, 'Terminer maintenant')));
}

function reponseLisible(q) {
  if (q.type === 'qcm') return `Réponse : ${(q.choix || [])[q.reponse] ?? q.reponse}`;
  if (q.type === 'multiple') return `Réponses : ${(q.reponse || []).map((i) => (q.choix || [])[i]).join(', ')}`;
  if (q.type === 'ordre') return `Ordre attendu : ${(q.reponse || []).join(' → ')}`;
  return `Réponse : $${q.reponse}$`;
}

// --- Contrôles selon le format ----------------------------------------------

function construireControles(type, q, controls, finir) {
  if (type === 'qcm' || type === 'vraifaux') return controlesQcm(q, controls, finir, type);
  if (type === 'multiple') return controlesMultiple(q, controls, finir);
  if (type === 'ordre') return controlesOrdre(q, controls, finir);
  if (type === 'redaction') return controlesRedaction(q, controls, finir);
  return controlesSaisie(q, controls, finir, type);
}

function controlesQcm(q, controls, finir, type) {
  const choices = type === 'vraifaux' ? ['Vrai', 'Faux'] : (q.choix || q.choices || []);
  const box = el('div', { class: 'choices' });
  choices.forEach((choice, i) => {
    const btn = el('button', { class: 'choice' },
      el('span', { class: 'key' }, String.fromCharCode(65 + i)),
      el('span', { html: md(String(choice)).replace(/^<p>|<\/p>$/g, '') }));
    btn.addEventListener('click', () => {
      const r = corriger({ ...q, type: 'qcm' }, i);
      for (const [j, autre] of [...box.children].entries()) {
        if (j === Number(q.reponse)) autre.classList.add('correct');
        else if (j === i && !r.correct) autre.classList.add('wrong');
      }
      finir(r);
    });
    box.append(btn);
  });
  controls.append(box);
}

function controlesMultiple(q, controls, finir) {
  const choisis = new Set();
  const box = el('div', { class: 'choices' });
  (q.choix || []).forEach((choice, i) => {
    const btn = el('button', { class: 'choice choice-case' },
      el('span', { class: 'case' }, ''),
      el('span', { html: md(String(choice)).replace(/^<p>|<\/p>$/g, '') }));
    btn.addEventListener('click', () => {
      if (choisis.has(i)) { choisis.delete(i); btn.classList.remove('coche'); }
      else { choisis.add(i); btn.classList.add('coche'); }
      valider.disabled = choisis.size === 0;
    });
    box.append(btn);
  });
  const valider = el('button', { class: 'btn btn-primary', onClick: () => {
    const r = corriger(q, [...choisis]);
    const attendu = new Set((q.reponse || []).map(Number));
    for (const [j, autre] of [...box.children].entries()) {
      if (attendu.has(j)) autre.classList.add('correct');
      else if (choisis.has(j)) autre.classList.add('wrong');
    }
    finir(r);
  } }, 'Valider');
  valider.disabled = true;
  controls.append(box, el('div', { class: 'row', style: { marginTop: '10px' } },
    el('span', { class: 'faint' }, 'Plusieurs réponses possibles — une case oubliée coûte autant qu\'une case en trop.'),
    el('span', { class: 'spacer' }), valider));
}

function controlesOrdre(q, controls, finir) {
  // Remise en ordre par clics successifs : plus fiable qu'un glisser-déposer,
  // qui se prête mal au clavier et aux petits écrans.
  const restants = [...(q.items || q.reponse || [])].sort(() => Math.random() - 0.5);
  const choisis = [];
  const zoneRestants = el('div', { class: 'ordre-pool' });
  const zoneChoisis = el('div', { class: 'ordre-liste' });

  const peindre = () => {
    clear(zoneRestants);
    clear(zoneChoisis);
    restants.forEach((item, i) => {
      zoneRestants.append(el('button', { class: 'pill', onClick: () => {
        choisis.push(restants.splice(i, 1)[0]);
        peindre();
      } }, String(item)));
    });
    choisis.forEach((item, i) => {
      zoneChoisis.append(el('div', { class: 'ordre-item' },
        el('span', { class: 'rang' }, String(i + 1)),
        el('span', { class: 'grow' }, String(item)),
        el('button', { class: 'btn btn-small', onClick: () => {
          restants.push(choisis.splice(i, 1)[0]);
          peindre();
        } }, '↩')));
    });
    if (!choisis.length) zoneChoisis.append(el('div', { class: 'empty' }, 'Clique les éléments dans le bon ordre.'));
    valider.disabled = restants.length > 0;
  };

  const valider = el('button', { class: 'btn btn-primary', onClick: () => finir(corriger(q, choisis)) }, 'Valider l\'ordre');
  controls.append(zoneRestants, zoneChoisis,
    el('div', { class: 'row', style: { marginTop: '10px' } }, el('span', { class: 'spacer' }), valider));
  peindre();
}

function controlesSaisie(q, controls, finir, type) {
  const input = el('input', {
    type: 'text', class: 'saisie-reponse',
    placeholder: type === 'numerique' ? 'Un nombre — 3/4, 0,75 et \\frac{3}{4} sont acceptés'
      : (type === 'expression' ? 'Une expression — par exemple 2x*cos(x^2)'
        : (type === 'ensemble' ? 'Les valeurs séparées par des virgules — par exemple -2, 1, 3' : 'Ta réponse')),
  });
  // Aperçu de ce que l'analyseur a compris : sans lui, une réponse juste
  // refusée pour un problème de syntaxe passe pour une erreur de maths.
  const apercu = el('div', { class: 'apercu faint' });
  const rafraichir = () => {
    const v = input.value.trim();
    if (!v) { apercu.textContent = ''; apercu.className = 'apercu faint'; return; }
    if (type === 'texte') { apercu.textContent = ''; return; }
    try {
      const f = compiler(v);
      const vars = f.variables || [];
      if (!vars.length) {
        const val = f({});
        apercu.className = 'apercu ok';
        apercu.textContent = Number.isFinite(val)
          ? `compris : ${normaliserSaisie(v)}  =  ${arrondi(val)}`
          : `compris : ${normaliserSaisie(v)}`;
      } else {
        apercu.className = 'apercu ok';
        apercu.textContent = `compris : ${normaliserSaisie(v)}  (variable${vars.length > 1 ? 's' : ''} ${vars.join(', ')})`;
      }
    } catch (err) {
      apercu.className = 'apercu ko';
      apercu.textContent = `illisible : ${err.message}`;
    }
  };
  input.addEventListener('input', rafraichir);
  // Même aide à la saisie que dans l'éditeur : taper « \fr » propose \frac.
  if (type !== 'texte') autocompletionLatex(input, { max: 6 });

  const submit = () => {
    if (!input.value.trim()) return;
    const r = corriger(q, input.value);
    input.classList.add(r.correct ? 'juste' : (r.score > 0 ? 'partiel' : 'faux'));
    finir(r);
  };
  const btn = el('button', { class: 'btn btn-primary', onClick: submit }, 'Valider');
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); submit(); } });
  controls.append(el('div', { class: 'row' }, input, btn), apercu);
  setTimeout(() => input.focus(), 30);
}

const arrondi = (x) => (Number.isInteger(x) ? String(x) : x.toFixed(4).replace(/0+$/, '').replace(/\.$/, ''));

// Rédaction : correction locale en deux temps. On détecte automatiquement ce
// qui est détectable (résultat final, mots-clés des étapes), puis on montre le
// corrigé et on laisse l'élève arbitrer — c'est lui qui sait si sa preuve tient.
function controlesRedaction(q, controls, finir) {
  const zone = el('textarea', {
    class: 'saisie-redaction', rows: 8,
    placeholder: 'Rédige ta solution. Le résultat final sera comparé automatiquement au corrigé ; tu jugeras toi-même les étapes.',
  });
  const valider = el('button', { class: 'btn btn-primary' }, 'Voir le corrigé et m\'évaluer');
  valider.addEventListener('click', () => {
    const auto = corrigerRedactionLocale(q, zone.value);
    zone.disabled = true;
    valider.disabled = true;
    controls.append(grilleAutoEvaluation(q, auto, finir));
  });
  controls.append(zone, el('div', { class: 'row', style: { marginTop: '10px' } },
    el('span', { class: 'faint' }, q.resultat ? 'Le résultat final est vérifié automatiquement.' : 'Auto-évaluation guidée face au corrigé.'),
    el('span', { class: 'spacer' }), valider));
  setTimeout(() => zone.focus(), 30);
}

function grilleAutoEvaluation(q, auto, finir) {
  const boite = el('div', { class: 'card', style: { marginTop: '14px' } });
  boite.append(el('div', { class: 'card-title' }, el('h3', {}, 'Corrigé')));
  boite.append(prose(q.correction || q.explication || ''));

  const etat = new Map();
  const grille = el('div', { style: { marginTop: '12px' } });
  grille.append(el('div', { class: 'faint', style: { marginBottom: '6px' } },
    'Coche les étapes que ta rédaction contient réellement. Les cases pré-cochées ont été détectées automatiquement — corrige-les si besoin.'));

  for (const d of auto.detail) {
    const cb = el('input', { type: 'checkbox' });
    cb.checked = d.acquis;
    etat.set(d, cb);
    grille.append(el('label', { class: 'row critere' },
      cb,
      el('span', { class: 'grow' }, d.libelle),
      d.source === 'cle'
        ? el('span', { class: `tag ${d.acquis ? 'accent' : 'rose'}` }, d.acquis ? 'résultat vérifié' : 'résultat non trouvé')
        : el('span', { class: 'tag' }, `${d.poids} pt${d.poids > 1 ? 's' : ''}`)));
  }
  boite.append(grille);

  boite.append(el('button', {
    class: 'btn btn-primary btn-block', style: { marginTop: '12px' },
    onClick: () => {
      let total = 0;
      let obtenu = 0;
      for (const [d, cb] of etat) { total += d.poids; if (cb.checked) obtenu += d.poids; }
      const score = total ? obtenu / total : 0;
      finir({ score, correct: score >= 0.7, message: `Auto-évaluation : ${obtenu}/${total} points.` });
    },
  }, 'Enregistrer mon évaluation'));
  return boite;
}

// --- Bilan -------------------------------------------------------------------

function applyToTree(report) {
  let applied = 0;
  for (const stat of report.nodes) {
    // `silent` : le bilan met à jour des centaines de nœuds d'un coup, il ne doit
    // pas générer autant d'entrées dans le journal d'activité.
    setMastery(stat.node, stat.mastery, { source: 'positionnement', confidence: stat.confidence, silent: true });
    applied += 1;
  }
  // Les notions non interrogées héritent d'une estimation prudente, marquée comme
  // telle, dès lors que leur branche a été suffisamment sondée.
  for (const n of allNodes()) {
    if (S.data.mastery[n.id]?.source === 'positionnement') continue;
    if (S.data.mastery[n.id]?.source === 'manuel') continue;
    const branch = n.path?.[0];
    const stat = report.branches.find((b) => b.branch === branch);
    if (!stat || stat.asked < 5) continue;
    const cible = (n.levels || []).length
      ? Math.max(...n.levels.map((l) => LEVEL_DIFFICULTY[l] ?? 4.0)) : 4.0;
    S.data.mastery[n.id] = {
      score: Math.round(100 * probability(stat.theta, cible)),
      confidence: 0.25,
      source: 'positionnement-estime',
      updatedAt: new Date().toISOString(),
    };
    applied += 1;
  }
  invalidateMastery();
  save('mastery');
  return applied;
}

function renderReport(host, navigate) {
  const report = run.report();
  const zone = el('div', {});
  host.append(zone);

  const record = {
    date: new Date().toISOString(),
    total: report.total,
    correct: report.correct,
    globalTheta: report.globalTheta,
    palierAtteint: report.palierAtteint,
    branches: report.branches,
  };

  zone.append(el('div', { class: 'row', style: { marginBottom: '14px' } },
    el('h1', { style: { margin: 0 } }, 'Bilan du positionnement'),
    el('span', { class: 'spacer' }),
    el('button', { class: 'btn', onClick: () => { run = null; current = null; clear(host); renderIntro(host, navigate); } }, 'Refaire')));

  const acquis = PALIERS.find((p) => p.cle === report.palierAtteint) || PALIERS[0];
  const suivant = PALIERS[PALIERS.indexOf(acquis) + 1];

  zone.append(el('div', { class: 'grid grid-4' },
    el('div', { class: 'stat violet' },
      el('div', { class: 'label' }, 'Niveau estimé'),
      el('div', { class: 'value' }, report.globalTheta.toFixed(1)),
      el('div', { class: 'sub' }, `${describeTheta(report.globalTheta)} · ± ${report.se.toFixed(2)}`)),
    el('div', { class: 'stat accent' },
      el('div', { class: 'label' }, 'Palier acquis'),
      el('div', { class: 'value', style: { fontSize: '1.15rem' } }, acquis.libelle),
      el('div', { class: 'sub' }, suivant ? `${suivant.libelle} en cours` : 'palier le plus haut')),
    el('div', { class: 'stat blue' },
      el('div', { class: 'label' }, 'Réussite'),
      el('div', { class: 'value' }, report.total ? `${Math.round(100 * report.score / report.total)}%` : '—'),
      el('div', { class: 'sub' }, `${report.total} questions, dont ${report.libres} à réponse libre`)),
    el('div', { class: 'stat amber' },
      el('div', { class: 'label' }, 'Couverture'),
      el('div', { class: 'value' }, String(report.nodes.length)),
      el('div', { class: 'sub' }, `notions sondées · ${report.domaines} domaines`))));

  // Profil par palier : le cœur du bilan. Il répond à « jusqu'où je tiens ? »
  // bien mieux qu'un pourcentage global.
  const palierCard = el('div', { class: 'card', style: { marginTop: '14px' } },
    el('div', { class: 'card-title' },
      el('h3', {}, 'Profil par niveau'),
      el('span', { class: 'faint' }, 'réussite observée, et réussite attendue au vu de ton niveau estimé')));
  for (const p of report.paliers) {
    const observe = p.reussite;
    palierCard.append(el('div', { class: 'bar-row' },
      el('span', { title: `difficulté ${p.difficulte}` }, p.libelle),
      el('div', { class: 'bar-track' },
        el('div', {
          class: 'bar-fill',
          style: {
            width: `${Math.round(100 * (observe ?? p.attendu))}%`,
            background: p.acquis ? 'var(--accent)' : (observe ?? p.attendu) >= 0.35 ? 'var(--amber)' : 'var(--rose)',
            opacity: observe === null ? 0.45 : 1,
          },
        })),
      el('span', { class: 'faint nowrap' },
        observe === null
          ? `non testé · attendu ${Math.round(100 * p.attendu)} %`
          : `${Math.round(100 * observe)} % sur ${p.asked} question${p.asked > 1 ? 's' : ''}`)));
  }
  zone.append(palierCard);

  const branchCard = el('div', { class: 'card', style: { marginTop: '14px' } },
    el('div', { class: 'card-title' }, el('h3', {}, 'Par matière')));
  for (const b of [...report.branches].sort((x, y) => y.theta - x.theta)) {
    branchCard.append(el('div', { class: 'bar-row' },
      el('span', {}, node(b.branch)?.title || b.branch),
      el('div', { class: 'bar-track' }, el('div', { class: 'bar-fill', style: { width: `${Math.min(100, ((b.theta - 1) / 6) * 100)}%` } })),
      el('span', { class: 'faint nowrap' }, `${b.theta.toFixed(1)} ± ${b.se.toFixed(2)} · ${b.correct}/${b.asked}`)));
  }
  zone.append(branchCard);

  const weak = report.nodes.filter((s) => s.mastery < 55).slice(0, 14);
  const strong = [...report.nodes].reverse().filter((s) => s.mastery >= 75).slice(0, 10);

  const cols = el('div', { class: 'grid grid-2', style: { marginTop: '14px' } });
  const weakCard = el('div', { class: 'card' }, el('div', { class: 'card-title' }, el('h3', {}, 'À travailler en priorité')));
  if (!weak.length) weakCard.append(el('div', { class: 'empty' }, 'Rien de préoccupant.'));
  for (const s of weak) {
    weakCard.append(el('div', { class: 'list-item', style: { cursor: 'pointer' }, onClick: () => navigate('arbre', s.node) },
      el('div', { class: 'grow' }, el('div', { class: 'title' }, node(s.node)?.title || s.node),
        el('div', { class: 'faint' }, `${s.correct}/${s.asked} réussies`)),
      el('span', { class: 'tag rose' }, `${s.mastery}%`)));
  }
  const strongCard = el('div', { class: 'card' }, el('div', { class: 'card-title' }, el('h3', {}, 'Points d\'appui')));
  if (!strong.length) strongCard.append(el('div', { class: 'empty' }, 'Pas encore de notion solide identifiée.'));
  for (const s of strong) {
    strongCard.append(el('div', { class: 'list-item', style: { cursor: 'pointer' }, onClick: () => navigate('arbre', s.node) },
      el('div', { class: 'grow' }, el('div', { class: 'title' }, node(s.node)?.title || s.node)),
      el('span', { class: 'tag accent' }, `${s.mastery}%`)));
  }
  cols.append(weakCard, strongCard);
  zone.append(cols);

  zone.append(el('div', { class: 'row', style: { marginTop: '16px' } },
    el('button', { class: 'btn btn-primary', onClick: () => {
      const applied = applyToTree(report);
      S.data.placement.runs = [...(S.data.placement.runs || []), record];
      S.data.profile.placementDone = true;
      save('placement');
      save('profile');
      const entry = logActivity('positionnement', { label: `Test de positionnement — ${report.correct}/${report.total}` });
      feedGoals(entry);
      toast(`${applied} notions mises à jour dans l'arbre.`);
      run = null; current = null;
      navigate('arbre');
    } }, 'Appliquer les résultats à l\'arbre'),
    el('button', { class: 'btn', onClick: () => { run = null; current = null; navigate('dashboard'); } }, 'Ignorer')));
}
