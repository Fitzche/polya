// Entraînement TeScIA : barème, correction, notes.
//
// Un sujet est un fichier de `content/tescia/`. Trois natures de questions,
// celles de l'épreuve :
//   qcm     (M1, M2…)  une seule bonne réponse parmi 3 à 5
//   brute   (L1, L2…)  résultat à écrire, sans justification
//   redige  (R1, R2…)  réponse rédigée — l'application ne corrige pas, elle
//                      te demande de t'auto-évaluer
//
// Sur le barème : l'énoncé dit seulement qu'une réponse fausse à un QCM retire
// des points et que plusieurs réponses cochées en donnent zéro ; il ne publie
// pas les coefficients. Celui qui suit est donc une **convention de Polya**,
// affichée comme telle, et réglable. Elle reprend l'esprit annoncé : ne jamais
// répondre au hasard doit être le bon calcul, et l'espérance d'un choix
// uniforme au hasard vaut zéro.
//
// Un sujet d'un autre concours porte le sien dans `bareme` (voir `baremeDe`) :
// au concours Avenir, il est imprimé en tête de l'épreuve.
//
// Une question peut être **neutralisée** (`neutralisee: true`) : écartée par le
// jury, ou sans objet (« en cas de réponse Faux à la question M44… » quand la
// bonne réponse est Vrai). Elle reste à sa place dans le sujet, mais ne compte
// nulle part : ni points, ni blanche, ni total.
//
// Tout est pur : aucun accès au DOM, à l'état ni au contenu.

import { comparer } from './cartes.js';
import { evaluer, nettoyerReponse } from '../reponses.js';

export const BAREME = {
  // Un QCM à n choix : +1 si juste, -1/(n-1) si faux. L'espérance d'une
  // réponse tirée au hasard vaut alors exactement 0.
  qcmJuste: 1,
  // Les questions à réponse brute ne sont pas pénalisées : rien n'y est à deviner.
  bruteJuste: 1,
  brutefaux: 0,
  redigeJuste: 1,
};

export const penaliteQcm = (nbChoix) => (nbChoix > 1 ? -BAREME.qcmJuste / (nbChoix - 1) : 0);

/**
 * Le barème d'un sujet. Sans rien de particulier, celui de Polya ci-dessus. Un
 * sujet peut porter `bareme: { juste, faux, aTraiter }` : `juste` et `faux`
 * points par question (`faux` négatif), et `aTraiter` quand l'épreuve propose
 * plus de questions qu'on ne doit en traiter — seules les premières réponses
 * comptent alors, et le total est celui des questions à traiter.
 */
export function baremeDe(sujet) {
  const b = sujet?.bareme;
  if (!b) return null;
  return { juste: Number(b.juste) || 1, faux: Number(b.faux) || 0, aTraiter: Number(b.aTraiter) || null };
}

/** Toutes les questions d'un sujet, à plat, avec leur exercice d'origine. */
export function questionsDe(sujet) {
  const out = [];
  for (const [i, ex] of (sujet?.exercices || []).entries()) {
    for (const q of ex.questions || []) out.push({ ...q, exercice: i, exerciceTitre: ex.titre });
  }
  return out;
}

/**
 * Corrige une réponse. `null`/'' = pas de réponse : jamais pénalisée.
 * Pour un « rédigé », la correction ne peut pas être automatique ; on renvoie
 * `auto: false` et la note vient de l'auto-évaluation.
 *
 * `forcee` : une réponse brute refusée que l'élève a fait compter juste. La
 * comparaison automatique bute sur la moindre différence d'écriture qu'elle ne
 * sait pas ramener (une unité ajoutée, un autre ordre, un autre symbole…) ;
 * c'est lui qui tranche.
 * Sans effet sur un QCM ni sur une réponse vide.
 *
 * `bareme` : celui du sujet, s'il en a un (voir `baremeDe`).
 */
export function corrigerQuestion(question, reponse, { forcee = false, bareme = null } = {}) {
  const vide = reponse === null || reponse === undefined || reponse === '';
  if (question.neutralisee) return { auto: true, neutralisee: true, repondu: false, juste: null, points: 0, max: 0 };
  if (question.type === 'redige') {
    return { auto: false, repondu: !vide, juste: null, points: 0, max: BAREME.redigeJuste };
  }
  if (question.type === 'qcm') {
    const max = bareme ? bareme.juste : BAREME.qcmJuste;
    if (vide) return { auto: true, repondu: false, juste: null, points: 0, max };
    const juste = Number(reponse) === Number(question.reponse);
    const perdus = bareme ? bareme.faux : penaliteQcm((question.choix || []).length);
    return { auto: true, repondu: true, juste, points: juste ? max : perdus, max };
  }
  // Réponse brute : comparée comme une expression (2/4 vaut 0,5), sinon comme un texte.
  const max = BAREME.bruteJuste;
  if (vide) return { auto: true, repondu: false, juste: null, points: 0, max };
  const reconnue = bruteJuste(question, String(reponse));
  const juste = reconnue || !!forcee;
  return {
    auto: true, repondu: true, juste, points: juste ? max : BAREME.brutefaux, max,
    // Comptée juste à la demande de l'élève : la correction le dit, et permet d'annuler.
    forcee: !reconnue && !!forcee,
  };
}

/**
 * Une réponse brute est juste si elle vaut la réponse attendue **ou l'une des
 * formes acceptées** (`accepte` : « 2³·3·11 » pour « 2^3 x 3 x 11 », « n=101 »
 * pour « 101 »…), ou, quand la question fixe une `tolerance`, si sa valeur
 * numérique en est assez proche. Ces deux champs étaient dans les sujets depuis
 * le début sans que la correction les lise.
 */
function bruteJuste(question, saisie) {
  const attendus = [question.reponse, ...(question.accepte || [])].filter((a) => a !== undefined && a !== null);
  // La réponse tapée telle qu'attendue est juste, quoi qu'en pense la
  // comparaison d'expressions : « -∞ » ne se calcule pas, et était refusé.
  const brut = (t) => String(t).replace(/\s+/g, '').toLowerCase();
  if (attendus.some((a) => brut(a) === brut(saisie))) return true;
  // Un entier attendu se compare exactement : la comparaison d'expressions
  // tolère un écart relatif de 1e-6, qui laissait passer 6000000 pour 6000002.
  const entier = /^-?\d+$/;
  if (!question.tolerance && entier.test(brut(question.reponse))) {
    if (entier.test(brut(saisie))) return BigInt(brut(saisie)) === BigInt(brut(question.reponse));
    try {
      const x = evaluer(nettoyerReponse(saisie));
      const y = Number(brut(question.reponse));
      if (Number.isFinite(x)) return Math.abs(x - y) <= 1e-9 * Math.max(1, Math.abs(y));
    } catch { /* pas un calcul : comparée comme un texte ci-dessous */ }
  }
  if (attendus.some((a) => comparer(saisie, String(a)).ok)) return true;
  if (!question.tolerance) return false;
  try {
    const x = evaluer(nettoyerReponse(saisie));
    const y = evaluer(nettoyerReponse(String(question.reponse)));
    return Number.isFinite(x) && Number.isFinite(y) && Math.abs(x - y) <= Number(question.tolerance);
  } catch {
    return false;
  }
}

/**
 * Bilan d'une copie. `autoEvaluations` note les questions rédigées, de 0 à 1.
 * La note sur 20 se calcule sur le **total du sujet**, pas sur les seules
 * questions traitées : c'est ce que fait une vraie épreuve, et laisser 40
 * questions blanches ne doit pas donner 20.
 * `forcees` : `{ idQuestion: true }`, les réponses brutes comptées justes à la
 * demande de l'élève (voir `corrigerQuestion`).
 *
 * Quand le sujet limite le nombre de questions à traiter (`bareme.aTraiter`),
 * les réponses en trop — celles qui viennent après les premières — ne comptent
 * pas : ni gagnées ni perdues, elles sont marquées `enTrop`.
 */
export function corriger(sujet, reponses = {}, autoEvaluations = {}, forcees = {}) {
  const questions = questionsDe(sujet);
  const bareme = baremeDe(sujet);
  const details = [];
  let points = 0;
  let total = 0;
  let neutralisees = 0;
  let traitees = 0;
  let enTrop = 0;
  const compte = { juste: 0, faux: 0, blanc: 0, redige: 0 };

  for (const q of questions) {
    const r = corrigerQuestion(q, reponses[q.id], { forcee: !!forcees?.[q.id], bareme });
    if (r.neutralisee) {
      neutralisees += 1;
      details.push({ ...r, question: q });
      continue;
    }
    total += r.max;
    if (bareme?.aTraiter && r.repondu) {
      traitees += 1;
      if (traitees > bareme.aTraiter) {
        enTrop += 1;
        details.push({ ...r, question: q, points: 0, enTrop: true });
        continue;
      }
    }
    if (!r.auto) {
      const note = Math.max(0, Math.min(1, Number(autoEvaluations[q.id] ?? 0)));
      const gagnes = r.repondu || autoEvaluations[q.id] !== undefined ? note * r.max : 0;
      points += gagnes;
      compte.redige += 1;
      details.push({ ...r, question: q, points: gagnes, note });
      continue;
    }
    points += r.points;
    if (!r.repondu) compte.blanc += 1;
    else if (r.juste) compte.juste += 1;
    else compte.faux += 1;
    details.push({ ...r, question: q });
  }

  if (bareme?.aTraiter) total = Math.min(total, bareme.aTraiter * bareme.juste);

  // Une copie peut valoir moins que zéro point brut ; la note, elle, part de 0.
  const note20 = total > 0 ? Math.max(0, (points / total) * 20) : 0;
  return {
    details,
    points: Math.round(points * 100) / 100,
    total,
    note20: Math.round(note20 * 10) / 10,
    compte,
    traitees: compte.juste + compte.faux + compte.redige,
    questions: questions.length - neutralisees,
    neutralisees,
    enTrop,
  };
}

/** Réussite par exercice, pour voir où ça casse. */
export function parExercice(sujet, resultat) {
  const out = (sujet.exercices || []).map((ex, i) => ({
    titre: ex.titre, index: i, juste: 0, faux: 0, blanc: 0, points: 0, total: 0,
  }));
  for (const d of resultat.details) {
    const e = out[d.question.exercice];
    if (!e) continue;
    e.points += d.points;
    e.total += d.max;
    if (!d.auto || d.neutralisee || d.enTrop) continue;
    if (!d.repondu) e.blanc += 1;
    else if (d.juste) e.juste += 1;
    else e.faux += 1;
  }
  return out;
}

/** Réussite par notion de l'arbre : c'est elle qui dit quoi réviser. */
export function parNotion(resultat) {
  const carte = new Map();
  for (const d of resultat.details) {
    const n = d.question.notion;
    if (!n || !d.auto || !d.repondu || d.enTrop) continue;
    if (!carte.has(n)) carte.set(n, { notion: n, juste: 0, faux: 0 });
    const e = carte.get(n);
    if (d.juste) e.juste += 1; else e.faux += 1;
  }
  return [...carte.values()]
    .map((e) => ({ ...e, total: e.juste + e.faux, taux: e.juste / (e.juste + e.faux) }))
    .sort((a, b) => a.taux - b.taux || b.total - a.total);
}

/** Moyenne et progression sur l'historique des copies d'un même sujet. */
export function progression(copies = []) {
  const notes = copies.map((c) => c.note20).filter((n) => Number.isFinite(n));
  if (!notes.length) return { moyenne: null, meilleure: null, derniere: null, evolution: null, nombre: 0 };
  const moyenne = notes.reduce((a, b) => a + b, 0) / notes.length;
  return {
    moyenne: Math.round(moyenne * 10) / 10,
    meilleure: Math.max(...notes),
    derniere: notes[notes.length - 1],
    evolution: notes.length > 1 ? Math.round((notes[notes.length - 1] - notes[0]) * 10) / 10 : null,
    nombre: notes.length,
  };
}

// --- Questions en série -------------------------------------------------------------
//
// Composer un sujet entier demande deux à trois heures. Pour s'entraîner un
// quart d'heure, on tire plutôt des questions dans **tous** les sujets et on
// les pose une à une, corrigées aussitôt. Ce qui suit choisit ces questions et
// tient leur historique ; l'écran est dans `views/tescia.js`.

/** Clé d'une question, unique parmi tous les sujets. */
export const cleQuestion = (sujetId, questionId) => `${sujetId}:${questionId}`;

// « Comme dans la question **M17** » : les numéros de question cités.
const QUESTIONS_CITEES = /(?:\*\*|\bquestions?\s+)([MLR])\s*(\d+)\b/gi;
const citees = (texte) => [...String(texte || '').matchAll(QUESTIONS_CITEES)].map((m) => `${m[1].toUpperCase()}${m[2]}`);

// --- Ce qu'une question doit à celles qui la précèdent -------------------------------------
//
// Posée seule, une question perd ce que les précédentes ont établi : « Dans la
// suite, on note X… » (M27), puis « P(X = 1) vaut : » (M28). On le retrouve par
// les symboles : tout symbole d'une question (énoncé et choix) absent de l'énoncé
// de l'exercice renvoie à la première question précédente qui l'emploie — c'est
// là qu'il a été introduit —, et ainsi de proche en proche (Mₐ renvoie à la
// question qui le pose, qui elle-même emploie tₐ, posé plus haut encore). S'y
// ajoutent les hypothèses posées « pour la suite » sans symbole nouveau, la
// question précédente quand on y renvoie, et les questions citées par leur numéro.

// Commandes qui habillent une lettre et en font un autre symbole : 𝒞 n'est pas C.
const HABILLAGES = 'mathcal|mathscr|mathbb|mathbf|mathrm|mathfrak|mathsf|boldsymbol|widehat|widetilde|overline|underline|overrightarrow|vec|hat|tilde|bar|dot';
const GRECQUES = 'alpha|beta|gamma|Gamma|delta|Delta|epsilon|varepsilon|zeta|eta|theta|Theta|vartheta|kappa|lambda|Lambda|mu|nu|xi|Xi|rho|varrho|sigma|Sigma|tau|phi|Phi|varphi|chi|psi|Psi|omega|Omega';
const SYMBOLE = new RegExp(
  `\\\\(${HABILLAGES})\\s*\\{([^{}]*)\\}|\\\\(${GRECQUES})(?![A-Za-z])|\\\\[A-Za-z]+|([A-Za-z])`, 'g');
// Ce qui ne désigne rien de propre à l'exercice : e, i, le d de dx, et les
// notations d'usage — ℝ, ℕ, P(…), E(…) — qu'on écrit en \mathbb, \mathrm…
const ANONYMES = new Set(['e', 'i', 'd']);
const HABILLAGES_D_USAGE = new Set(['mathbb', 'mathrm', 'mathbf', 'mathsf']);

/**
 * Les symboles d'un texte : ce qui est entre dollars, lettres seules, lettres
 * habillées (𝒞, ℝ…) et lettres grecques, avec leur indice quand il en ont un. Un
 * symbole indicé compte deux fois : `t_a` exactement, et `t_` (« un t indicé ») —
 * `f_0` est connu dès que l'énoncé parle de `f_a`.
 */
const MATHS = /\$\$([\s\S]+?)\$\$|\$([^$]+)\$/g;
const sansTexte = (m) => m.replace(/\\(?:text|textrm|textit|textbf|operatorname|mbox)\s*\{[^{}]*\}/g, ' ');

// Les symboles d'une formule, dans l'ordre ; chacun sous ses clés (`t_` et `t_a`
// pour un symbole indicé, `X` sinon).
function jetons(formule) {
  const m = sansTexte(formule);
  const out = [];
  const re = new RegExp(SYMBOLE.source, 'g');
  let x;
  while ((x = re.exec(m))) {
    let base = null;
    if (x[1]) base = HABILLAGES_D_USAGE.has(x[1]) ? null : x[0].replace(/\s+/g, '');
    else if (x[3]) base = `\\${x[3]}`;
    else if (x[4] && !ANONYMES.has(x[4])) base = x[4];
    // L'indice fait partie du symbole : le « a » de t_a n'est pas un symbole à part.
    const indice = /^'*\s*_\s*(\{[^{}]*\}|\\[A-Za-z]+|[A-Za-z0-9])/.exec(m.slice(re.lastIndex));
    if (indice) re.lastIndex += indice[0].length;
    if (!base) continue;
    out.push(indice ? [`${base}_`, `${base}_${indice[1].replace(/[{}\s]/g, '')}`] : [base]);
  }
  return out;
}

const memoSymboles = new Map();
export function symbolesDe(texte) {
  const cle = String(texte || '');
  if (memoSymboles.has(cle)) return memoSymboles.get(cle);
  const out = new Set();
  for (const f of cle.matchAll(MATHS)) for (const cles of jetons(f[1] ?? f[2])) cles.forEach((c) => out.add(c));
  memoSymboles.set(cle, out);
  return out;
}

// Ce qu'une phrase pose : « On note $M_a = f_a(t_a)$ et $m_a = …$ » pose Mₐ et mₐ
// (le symbole de tête de chaque formule, ou de chaque morceau d'une formule
// coupée par des virgules ou des \quad) — pas tₐ, qu'elle ne fait qu'employer.
const POSE = /\b(?:on note|notons|on pose|posons|on appelle|on d[ée]signe|on fixe|on se donne|on considère|on introduit|on d[ée]finit|on envisage|on admet|dans (?:toute )?la suite)\b/gi;
const FIN_DE_PHRASE = /[.?!](?:\s|$)/g;
function morceaux(formule) {
  const out = [];
  let prof = 0;
  let debut = 0;
  const f = sansTexte(formule).replace(/\\q?quad/g, ',');
  for (let k = 0; k < f.length; k += 1) {
    const c = f[k];
    if ('({['.includes(c) && f[k - 1] !== '\\') prof += 1;
    else if (')}]'.includes(c) && f[k - 1] !== '\\') prof -= 1;
    else if (c === ',' && prof <= 0 && f[k - 1] !== '\\') { out.push(f.slice(debut, k)); debut = k + 1; }
  }
  out.push(f.slice(debut));
  return out;
}
const memoPoses = new Map();
export function posesDe(enonce) {
  const cle = String(enonce || '');
  if (memoPoses.has(cle)) return memoPoses.get(cle);
  const out = new Set();
  let enChaine = false;
  let dernier = 0;
  for (const m of cle.matchAll(MATHS)) {
    const texte = cle.slice(dernier, m.index);
    dernier = m.index + m[0].length;
    // Posée : la formule qui suit de près une tournure qui pose (« on considère la
    // fonction $f$ »), puis celles qui s'y enchaînent (« $M_a = …$ et $m_a = …$ »).
    const tournures = [...texte.matchAll(POSE)];
    let posee;
    if (tournures.length) {
      const derniere = tournures[tournures.length - 1];
      const entre = texte.slice(derniere.index + derniere[0].length);
      posee = entre.length <= 45 && !FIN_DE_PHRASE.test(entre);
      FIN_DE_PHRASE.lastIndex = 0;
    } else posee = enChaine && /^\s*(?:,|;|:|et|ainsi que|puis)?\s*$/i.test(texte);
    enChaine = posee;
    if (!posee) continue;
    const formule = m[1] ?? m[2];
    for (const bout of morceaux(formule)) {
      const tete = jetons(bout)[0];
      if (tete) tete.forEach((c) => out.add(c));
    }
    // « … et $$C = 4.$$ Que vaut… » : le point final peut être dans la formule.
    if (/[.?!]\s*$/.test(formule)) enChaine = false;
  }
  memoPoses.set(cle, out);
  return out;
}

// Une hypothèse ou une notation posée explicitement pour la suite.
const POUR_LA_SUITE = /dans (toute )?la suite|pour la suite|jusqu'à la fin|dans toute cette partie|dans les questions suivantes|désormais|dorénavant|à présent/i;
const HYPOTHESE_LOCALE = /dans cette question/i;
/** Vrai si l'énoncé pose quelque chose « pour la suite » (et pas pour lui seul). */
export const vautPourLaSuite = (enonce) => POUR_LA_SUITE.test(enonce || '') && !HYPOTHESE_LOCALE.test(enonce || '');
// « La probabilité calculée à la question précédente… » : il faut la précédente.
const RENVOIE_PRECEDENTE = /question précédente|questions précédentes|ci-dessus|précédemment/i;

// Une minuscule seule (x, n, z…) est souvent muette — chaque question indépendante
// a son x. Elle ne renvoie qu'à une question qui la pose expressément.
const MINUSCULE_SEULE = /^[a-z]$/;

/**
 * Les questions précédentes (`avant`, dans l'ordre de l'exercice) dont `q` a
 * besoin pour être comprise seule, sachant ce que l'énoncé de l'exercice pose
 * déjà (`connus`). Pour chaque symbole inconnu : la dernière question qui le pose
 * (un même A peut être redéfini d'une question à l'autre), à défaut la première
 * qui l'emploie. Rendues dans l'ordre de l'exercice.
 */
export function rappelsPour(q, avant, connus) {
  const symboles = avant.map((p) => symbolesDe(p.enonce));
  const poses = avant.map((p) => posesDe(p.enonce));
  const retenus = new Set();
  const aExpliquer = (texte, jusqua) => {
    const posesIci = posesDe(texte);
    for (const s of symbolesDe(texte)) {
      // Connu de l'énoncé, ou posé là même (« On considère … $A = …$ » redéfinit A).
      if (connus.has(s) || posesIci.has(s)) continue;
      let source = -1;
      for (let k = jusqua - 1; k >= 0 && source < 0; k -= 1) if (poses[k].has(s)) source = k;
      if (source < 0 && !MINUSCULE_SEULE.test(s)) source = symboles.findIndex((ens, k) => k < jusqua && ens.has(s));
      if (source >= 0 && !retenus.has(source)) {
        retenus.add(source);
        aExpliquer(avant[source].enonce, source);
      }
    }
  };
  const texte = [q.enonce, ...(q.type === 'qcm' ? q.choix || [] : [])].join('\n');
  aExpliquer(texte, avant.length);
  avant.forEach((p, k) => { if (vautPourLaSuite(p.enonce)) retenus.add(k); });
  if (avant.length && RENVOIE_PRECEDENTE.test(q.enonce || '')) retenus.add(avant.length - 1);
  for (const id of citees(q.enonce)) {
    const k = avant.findIndex((p) => p.id === id);
    if (k >= 0) retenus.add(k);
  }
  // Ce qu'on rappelle peut à son tour dépendre d'une hypothèse ou d'un symbole.
  for (const k of [...retenus]) aExpliquer(avant[k].enonce, k);
  return [...retenus].sort((a, b) => a - b).map((k) => avant[k]);
}

/**
 * Le réservoir de questions qu'on peut poser seules : les natures corrigées
 * automatiquement (pas les rédigés, qu'on ne sait pas noter), chacune avec ce
 * qu'il faut pour la comprendre hors de son sujet — l'énoncé de son exercice, le
 * sous-titre sous lequel elle tombe et les questions qui la précèdent dans
 * l'exercice (`precedentes`, énoncés seuls : ni choix ni réponses), dont celles
 * dont elle dépend (`rappels`, voir `rappelsPour`) sont à montrer d'office.
 * Une question qui cite le numéro d'une question d'un autre exercice est écartée,
 * comme une question neutralisée, qui n'a pas de réponse.
 */
export function reservoir(sujets, { natures = ['qcm', 'brute'], series = null, filtre = null } = {}) {
  const out = [];
  for (const s of sujets || []) {
    for (const [i, ex] of (s.exercices || []).entries()) {
      let sousTitre = null;
      const precedentes = [];
      const ids = new Set((ex.questions || []).map((q) => q.id));
      const connus = symbolesDe(ex.enonce);
      for (const q of ex.questions || []) {
        if (q.sousTitre) sousTitre = q.sousTitre;
        const avant = [...precedentes];
        precedentes.push({ id: q.id, enonce: q.enonce || '', sousTitre: q.sousTitre || null });
        if (!natures.includes(q.type) || q.neutralisee) continue;
        if (citees(q.enonce).some((id) => !ids.has(id))) continue;
        // L'épreuve d'une question. Un sujet officiel est tout entier d'une
        // épreuve, et sa série le dit. La banque d'entraînement, elle, mélange
        // les deux programmes : chaque question y porte son `epreuve`, dont
        // « commun » pour ce qui est au programme des deux (logique,
        // raisonnement, stratégies, suites, polynômes, équations).
        const epreuve = q.epreuve || s.serie;
        if (series && epreuve !== 'commun' && !series.includes(epreuve)) continue;
        const rappels = rappelsPour(q, avant, connus);
        const entree = {
          cle: cleQuestion(s.id, q.id), sujet: s.id, sujetTitre: s.titre, serie: s.serie, annee: s.annee,
          epreuve,
          exercice: i, exerciceTitre: ex.titre, contexte: ex.enonce || '', sousTitre, question: q,
          precedentes: avant, rappels,
        };
        if (filtre && !filtre(entree)) continue;
        out.push(entree);
      }
    }
  }
  return out;
}

function melanger(liste, alea) {
  const a = [...liste];
  for (let i = a.length - 1; i > 0; i -= 1) {
    const j = Math.floor(alea() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Tire `nombre` questions du réservoir.
 *   priorite  celles ratées la dernière fois, puis les jamais vues (ou passées),
 *             puis les réussies — les plus anciennement vues d'abord ;
 *   hasard    au hasard, sans tenir compte de l'historique ;
 *   ratees    seulement celles ratées la dernière fois.
 * Deux questions d'un même sujet ne se suivent pas tant qu'on peut l'éviter :
 * c'est tout l'intérêt de mêler les sujets.
 */
export function choisirSerie(pool, { nombre = 20, mode = 'priorite' } = {}, historique = {}, alea = Math.random) {
  return repartir(ordonner(pool, mode, historique, alea).slice(0, Math.max(0, nombre)));
}

/** Les candidats d'un tirage, dans l'ordre où on les prend. `echecs` : ce qui vaut « à revoir ». */
function ordonner(pool, mode, historique, alea, echecs = ['faux']) {
  const h = (e) => historique[e.cle];
  let candidats = mode === 'ratees' ? pool.filter((e) => echecs.includes(h(e)?.dernier)) : pool;
  candidats = melanger(candidats, alea);
  if (mode !== 'hasard') {
    const groupe = (e) => {
      const x = h(e);
      if (!x) return 1;
      if (echecs.includes(x.dernier)) return 0;
      if (x.dernier === 'passe') return 1;
      return 2;
    };
    // Le tri est stable : à rang égal, l'ordre tiré au hasard est conservé.
    candidats.sort((a, b) => groupe(a) - groupe(b)
      || (groupe(a) === 2 ? String(h(a).date || '').localeCompare(String(h(b).date || '')) : 0));
  }
  return candidats;
}

// --- Questions rapides ------------------------------------------------------------------

/** Lire la correction prend aussi du temps : on le compte dans la durée d'une série. */
export const LECTURE_CORRIGE = 20;

/**
 * Les questions rapides à plat. `themes` : les fichiers de content/tescia-rapide/
 * (`{ id, titre, questions }`) ; chaque question porte son épreuve et son temps visé.
 */
export function reservoirRapide(themes, { epreuves = null, theme = '' } = {}) {
  const out = [];
  for (const s of themes || []) {
    if (theme && s.id !== theme) continue;
    for (const q of s.questions || []) {
      if (epreuves && !epreuves.includes(q.epreuve || s.epreuve)) continue;
      out.push({ cle: cleQuestion(s.id, q.id), sujet: s.id, theme: s.id, themeTitre: s.titre, question: q });
    }
  }
  return out;
}

/** La durée prévue d'une série, en secondes : temps visés et lecture des corrigés. */
export const dureeDe = (entrees) => entrees.reduce((s, e) => s + (e.question.temps || 60) + LECTURE_CORRIGE, 0);

/**
 * Tire des questions pour remplir `secondes`, sans dépasser. Mêmes priorités que
 * `choisirSerie`, sauf qu'une question passée vaut « à revoir » : ici, passer veut
 * dire « je ne sais pas ». Une question trop longue pour ce qui reste cède la place
 * à la suivante, et une série a toujours au moins une question.
 */
export function choisirParDuree(pool, { secondes = 600, mode = 'priorite' } = {}, historique = {}, alea = Math.random) {
  const choisies = [];
  let reste = secondes;
  for (const e of ordonner(pool, mode, historique, alea, ['faux', 'passe'])) {
    const d = dureeDe([e]);
    if (choisies.length && d > reste) continue;
    choisies.push(e);
    reste -= d;
    if (reste <= 0) break;
  }
  return repartir(choisies);
}

/**
 * Ordonne une série pour que deux questions d'un même sujet ne se suivent pas.
 * À chaque pas, on prend dans le sujet qui a **le plus** de questions restantes
 * parmi ceux qui diffèrent du précédent. Prendre simplement « la prochaine
 * d'un autre sujet » laissait parfois deux questions du même sujet pour la fin,
 * côte à côte ; ainsi, une répétition n'arrive que si un sujet fournit plus de
 * la moitié de la série, où elle est inévitable. Dans un même sujet, l'ordre du
 * tirage — donc la priorité — est conservé.
 */
export function repartir(series) {
  const parSujet = new Map();
  for (const e of series) {
    if (!parSujet.has(e.sujet)) parSujet.set(e.sujet, []);
    parSujet.get(e.sujet).push(e);
  }
  const out = [];
  let precedent = null;
  while (out.length < series.length) {
    let meilleur = null;
    for (const [sujet, file] of parSujet) {
      if (!file.length || sujet === precedent) continue;
      if (!meilleur || file.length > parSujet.get(meilleur).length) meilleur = sujet;
    }
    if (meilleur === null) meilleur = precedent; // un seul sujet reste : la répétition est inévitable
    out.push(parSujet.get(meilleur).shift());
    precedent = meilleur;
  }
  return out;
}

/** L'historique d'une question après une réponse : 'juste', 'faux' ou 'passe'. */
export function noterReponse(historique, cle, resultat, date = new Date().toISOString()) {
  const h = historique[cle] || { vus: 0, justes: 0, faux: 0, passes: 0 };
  return {
    ...historique,
    [cle]: {
      vus: h.vus + 1,
      justes: h.justes + (resultat === 'juste' ? 1 : 0),
      faux: h.faux + (resultat === 'faux' ? 1 : 0),
      passes: h.passes + (resultat === 'passe' ? 1 : 0),
      dernier: resultat,
      date,
    },
  };
}

/**
 * Change le verdict de la **dernière** réponse notée pour `cle` — une réponse
 * brute refusée que l'élève fait compter juste, ou l'inverse s'il annule. Les
 * compteurs sont corrigés, pas augmentés : la question n'a été vue qu'une fois.
 */
export function requalifierReponse(historique, cle, de, vers) {
  const h = historique[cle];
  if (!h || h.dernier !== de || de === vers) return historique;
  const champ = { juste: 'justes', faux: 'faux', passe: 'passes' };
  return {
    ...historique,
    [cle]: {
      ...h,
      [champ[de]]: Math.max(0, (h[champ[de]] || 0) - 1),
      [champ[vers]]: (h[champ[vers]] || 0) + 1,
      dernier: vers,
    },
  };
}

/**
 * Bilan d'une série. `reponses` : `[{ cle, sujet, notion, resultat, points, max }]`.
 * La note sur 20 suit la convention des copies : sur le total des questions
 * posées, plancher à zéro.
 */
export function bilanSerie(reponses = []) {
  const compte = { juste: 0, faux: 0, passe: 0 };
  let points = 0;
  let total = 0;
  const notions = new Map();
  for (const r of reponses) {
    compte[r.resultat] = (compte[r.resultat] || 0) + 1;
    points += r.points || 0;
    total += r.max || 0;
    if (r.notion && r.resultat !== 'passe') {
      if (!notions.has(r.notion)) notions.set(r.notion, { notion: r.notion, juste: 0, faux: 0 });
      notions.get(r.notion)[r.resultat === 'juste' ? 'juste' : 'faux'] += 1;
    }
  }
  return {
    compte,
    points: Math.round(points * 100) / 100,
    total,
    note20: total > 0 ? Math.round(Math.max(0, (points / total) * 20) * 10) / 10 : 0,
    aRevoir: [...notions.values()].filter((n) => n.faux > 0).sort((a, b) => b.faux - a.faux || a.juste - b.juste),
  };
}

/** Où l'on en est sur l'ensemble du réservoir : vues, réussies la dernière fois, à revoir. */
export function etatReservoir(pool, historique = {}) {
  let vues = 0;
  let reussies = 0;
  let aRevoir = 0;
  for (const e of pool) {
    const h = historique[e.cle];
    if (!h || !h.vus) continue;
    vues += 1;
    if (h.dernier === 'juste') reussies += 1;
    if (h.dernier === 'faux') aRevoir += 1;
  }
  return { total: pool.length, vues, reussies, aRevoir };
}

/** Durée écoulée en minutes, bornée : une copie laissée ouverte la nuit ne compte pas. */
export const dureeMinutes = (debutISO, finISO = new Date().toISOString()) => {
  const m = Math.round((new Date(finISO) - new Date(debutISO)) / 60000);
  return Number.isFinite(m) && m >= 0 ? Math.min(m, 600) : 0;
};
