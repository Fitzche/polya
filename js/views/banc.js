// Banc d'essai : vérifier ses propres calculs avant d'envoyer un problème.
//
// Trois outils, une même règle : ils ne connaissent aucune solution. Ils
// comparent une ligne à la précédente, ou une affirmation à elle-même sur des
// cas particuliers. Aucun d'eux ne peut donc souffler la réponse — c'est ce qui
// les rend utilisables pour préparer un envoi à Mathraining sans tricher.

import { el, clear, prose, toast, modal } from '../ui.js';
import { S } from '../state.js';
import { autocompletionLatex, enveloppesLatex } from '../components/latex.js';
import {
  verifierChaine, testerAffirmation, testerSuite, RELATIONS_BANC,
} from '../verificateur.js';

// L'état vit dans le module : passer sur un autre écran et revenir ne doit pas
// effacer ce qu'on était en train de tester.
const etat = {
  onglet: 'chaine',
  chaine: '',
  affirmation: {
    gauche: '', droite: '', relation: '=',
    variables: [{ nom: 'n', de: 1, a: 200, pas: 1 }],
  },
  suite: { premier: '0', indice: 0, recurrence: '2u+1', forme: '2^n-1', jusqua: 40 },
};

const nombre = (x) => {
  if (!Number.isFinite(x)) return String(x);
  if (Number.isInteger(x) && Math.abs(x) < 1e15) return String(x);
  return x.toPrecision(6).replace(/\.?0+$/, '').replace('.', ',');
};

const pointEnTexte = (point) => Object.entries(point || {})
  .map(([k, v]) => `${k} = ${nombre(v)}`).join(', ');

/** Prépare un champ de saisie LaTeX avec les mêmes aides que l'éditeur. */
function champLatex(valeur, placeholder, surEntree) {
  const champ = el('input', { type: 'text', class: 'mono', value: valeur, placeholder });
  autocompletionLatex(champ);
  enveloppesLatex(champ);
  if (surEntree) {
    champ.addEventListener('keydown', (e) => { if (e.key === 'Enter') surEntree(); });
  }
  return champ;
}

// --- 1. Chaîne de calcul -----------------------------------------------------

export function rapportChaine(source) {
  const { etapes, resume } = verifierChaine(source);
  const boite = el('div', { class: 'banc-rapport' });

  if (!etapes.length) {
    boite.append(el('div', { class: 'banc-verdict neutre' },
      'Aucune égalité trouvée. Écris tes calculs une ligne par étape — '
      + 'les lignes suivantes peuvent commencer par « = ».'));
    return boite;
  }

  const faute = resume.premiereFausse;
  if (faute >= 0) {
    const e = etapes[faute];
    boite.append(el('div', { class: 'banc-verdict ko' },
      el('strong', {}, `Ligne ${e.ligne} — l'égalité ne tient pas.`),
      el('div', { class: 'banc-detail' },
        `Pour ${pointEnTexte(e.point) || 'les valeurs testées'} : `,
        el('code', {}, `${nombre(e.valeurGauche)}`),
        ' à gauche, ',
        el('code', {}, `${nombre(e.valeurDroite)}`),
        ' à droite.'),
      el('div', { class: 'faint' }, 'C\'est là que l\'erreur entre. Les étapes suivantes '
        + 'peuvent sembler justes : elles propagent la même faute.')));
  } else if (resume.ok) {
    boite.append(el('div', { class: 'banc-verdict ok' },
      el('strong', {}, `${resume.ok} étape${resume.ok > 1 ? 's' : ''} vérifiée${resume.ok > 1 ? 's' : ''}, aucune erreur de calcul.`),
      el('div', { class: 'faint' }, 'Cela ne dit rien du raisonnement, seulement des calculs.')));
  } else {
    boite.append(el('div', { class: 'banc-verdict neutre' },
      el('strong', {}, 'Aucune étape n\'a pu être vérifiée.'),
      el('div', { class: 'faint' }, 'Voir le détail ci-dessous : les indices, les sommes et '
        + 'les définitions échappent au calcul numérique.')));
  }

  const table = el('div', { class: 'banc-etapes' });
  etapes.forEach((e, i) => {
    const marque = { ok: '✓', faux: '✗', ignore: '·' }[e.etat];
    table.append(el('div', { class: `banc-etape ${e.etat}${i === faute ? ' vise' : ''}` },
      el('span', { class: 'banc-marque' }, marque),
      el('span', { class: 'faint' }, `l. ${e.ligne}`),
      el('code', { class: 'banc-membres' }, `${e.gauche} ${e.relation} ${e.droite}`),
      el('span', { class: 'faint' }, e.etat === 'ignore' ? e.raison : '')));
  });
  boite.append(table);

  if (resume.ignore) {
    boite.append(el('p', { class: 'faint' },
      `${resume.ignore} étape(s) non vérifiée(s) : l'outil ne signale une erreur que `
      + 'lorsqu\'il peut l\'exhiber par un contre-exemple. Le reste est laissé en suspens.'));
  }
  return boite;
}

function vueChaine(hote) {
  const champ = el('textarea', {
    class: 'banc-champ',
    spellcheck: 'false',
    placeholder: 'Colle ici une suite de calculs, une étape par ligne :\n\n'
      + '(x+1)^2 - (x-1)^2 = x^2+2x+1 - (x^2-2x+1)\n= 4x',
  });
  champ.value = etat.chaine;
  champ.addEventListener('input', () => { etat.chaine = champ.value; });
  autocompletionLatex(champ);
  enveloppesLatex(champ);

  const sortie = el('div');
  const lancer = () => { clear(sortie); sortie.append(rapportChaine(champ.value)); };

  const brouillons = S.data.brouillons || [];
  hote.append(
    el('p', { class: 'muted' },
      'Chaque ligne est comparée à la précédente sur des valeurs tirées au hasard. '
      + 'La première ligne où les deux membres cessent de coïncider est l\'endroit exact '
      + 'où l\'erreur entre. Aucun corrigé n\'est utilisé : l\'outil ne connaît pas la réponse.'),
    el('div', { class: 'row', style: { marginBottom: '10px' } },
      el('button', { class: 'btn btn-small btn-primary', onClick: lancer }, '⚖ Vérifier les calculs'),
      brouillons.length ? el('button', {
        class: 'btn btn-small',
        onClick: () => {
          const b = brouillons[0];
          champ.value = b.texte || '';
          etat.chaine = champ.value;
          lancer();
        },
      }, `↥ Reprendre « ${(brouillons[0].titre || 'dernier rendu').slice(0, 24)} »`) : null,
      el('span', { class: 'spacer' }),
      el('button', {
        class: 'btn btn-small',
        onClick: () => { champ.value = ''; etat.chaine = ''; clear(sortie); },
      }, 'Effacer')),
    champ,
    sortie);
  if (etat.chaine.trim()) lancer();
}

// --- 2. Affirmation ----------------------------------------------------------

function vueAffirmation(hote) {
  const a = etat.affirmation;
  const sortie = el('div');

  const lancer = () => {
    clear(sortie);
    const r = testerAffirmation({ ...a, maxCas: 20000 });
    sortie.append(rapportAffirmation(r, a));
  };

  const gauche = champLatex(a.gauche, 'n(n+1)/2', lancer);
  const droite = champLatex(a.droite, '\\frac{n^2+n}{2}', lancer);
  gauche.addEventListener('input', () => { a.gauche = gauche.value; });
  droite.addEventListener('input', () => { a.droite = droite.value; });

  const relation = el('select', {
    onChange: (e) => { a.relation = e.target.value; },
  }, Object.entries(RELATIONS_BANC).map(([symbole, { label }]) => el('option', {
    value: symbole, selected: symbole === a.relation || null,
  }, `${symbole}   ${label}`)));

  const v = a.variables[0];
  const nom = el('input', { type: 'text', class: 'mono', value: v.nom, maxlength: '1' });
  const de = el('input', { type: 'number', value: String(v.de) });
  const jusqua = el('input', { type: 'number', value: String(v.a) });
  const pas = el('input', { type: 'number', value: String(v.pas), step: '0.1' });
  for (const [champ, cle] of [[nom, 'nom'], [de, 'de'], [jusqua, 'a'], [pas, 'pas']]) {
    champ.addEventListener('input', () => {
      v[cle] = cle === 'nom' ? champ.value.trim() : Number(champ.value);
    });
  }

  // Seconde variable, pour les identités à deux paramètres.
  const deux = el('input', { type: 'checkbox', checked: a.variables.length > 1 || null });
  const bloc2 = el('div', { class: 'banc-plage', hidden: a.variables.length < 2 });
  const v2 = a.variables[1] || { nom: 'm', de: 1, a: 30, pas: 1 };
  const nom2 = el('input', { type: 'text', class: 'mono', value: v2.nom, maxlength: '1' });
  const de2 = el('input', { type: 'number', value: String(v2.de) });
  const jusqua2 = el('input', { type: 'number', value: String(v2.a) });
  for (const [champ, cle] of [[nom2, 'nom'], [de2, 'de'], [jusqua2, 'a']]) {
    champ.addEventListener('input', () => {
      v2[cle] = cle === 'nom' ? champ.value.trim() : Number(champ.value);
    });
  }
  bloc2.append(el('label', { class: 'faint' }, 'et'), nom2,
    el('label', { class: 'faint' }, 'de'), de2, el('label', { class: 'faint' }, 'à'), jusqua2);
  deux.addEventListener('change', () => {
    bloc2.hidden = !deux.checked;
    a.variables = deux.checked ? [v, v2] : [v];
  });

  hote.append(
    el('p', { class: 'muted' },
      'Écris une affirmation intermédiaire de ta démonstration — un lemme, une identité, '
      + 'une inégalité — et fais-la tester sur des cas particuliers. Un contre-exemple prouve '
      + 'que le raisonnement casse là ; aucun contre-exemple ne prouve rien, mais permet '
      + 'd\'avancer sans se tromper de piste.'),
    el('div', { class: 'banc-formule' }, gauche, relation, droite),
    el('div', { class: 'banc-plage' },
      el('label', { class: 'faint' }, 'pour'), nom,
      el('label', { class: 'faint' }, 'de'), de,
      el('label', { class: 'faint' }, 'à'), jusqua,
      el('label', { class: 'faint' }, 'par pas de'), pas,
      el('label', { class: 'banc-case' }, deux, ' seconde variable')),
    bloc2,
    el('div', { class: 'row', style: { margin: '12px 0' } },
      el('button', { class: 'btn btn-small btn-primary', onClick: lancer }, '⚗ Tester'),
      el('span', { class: 'faint' }, 'Les entiers sont testés un à un ; mets un pas décimal pour les réels.')),
    sortie);
}

function rapportAffirmation(r, a) {
  const boite = el('div', { class: 'banc-rapport' });
  if (r.etat === 'erreur') {
    boite.append(el('div', { class: 'banc-verdict neutre' },
      el('strong', {}, 'Rien n\'a pu être testé.'), el('div', {}, r.message)));
    return boite;
  }
  if (r.etat === 'indecis') {
    boite.append(el('div', { class: 'banc-verdict neutre' },
      el('strong', {}, 'Aucune conclusion.'), el('div', {}, r.message || '')));
    return boite;
  }
  if (r.etat === 'contre-exemple') {
    boite.append(el('div', { class: 'banc-verdict ko' },
      el('strong', {}, `Contre-exemple : ${pointEnTexte(r.point) || 'cas constant'}`),
      el('div', { class: 'banc-detail' },
        el('code', {}, `${nombre(r.gauche)} ${a.relation} ${nombre(r.droite)}`),
        ' est faux.'),
      el('div', { class: 'faint' }, `${r.testes} cas examiné(s) avant celui-ci.`)));
    return boite;
  }
  const notes = [];
  if (r.ignores) notes.push(`${r.ignores} cas hors domaine`);
  if (r.horsPrecision) notes.push(`${r.horsPrecision} cas écartés car les nombres dépassaient la précision`);
  boite.append(el('div', { class: 'banc-verdict ok' },
    el('strong', {}, `Aucun contre-exemple sur ${r.testes} cas.`),
    el('div', { class: 'faint' },
      'Ce n\'est pas une démonstration — mais si ton lemme était faux, il y avait de bonnes '
      + 'chances de le voir ici.'),
    notes.length ? el('div', { class: 'faint' }, notes.join(' · ')) : null));
  return boite;
}

// --- 3. Suite ----------------------------------------------------------------

function vueSuite(hote) {
  const s = etat.suite;
  const sortie = el('div');
  const lancer = () => { clear(sortie); sortie.append(rapportSuite(testerSuite(s))); };

  const premier = champLatex(s.premier, '0', lancer);
  const indice = el('input', { type: 'number', value: String(s.indice), style: { width: '70px' } });
  const recurrence = champLatex(s.recurrence, '2u+1', lancer);
  const forme = champLatex(s.forme, '2^n-1', lancer);
  const jusqua = el('input', { type: 'number', value: String(s.jusqua), style: { width: '80px' } });
  premier.addEventListener('input', () => { s.premier = premier.value; });
  recurrence.addEventListener('input', () => { s.recurrence = recurrence.value; });
  forme.addEventListener('input', () => { s.forme = forme.value; });
  indice.addEventListener('input', () => { s.indice = Number(indice.value); });
  jusqua.addEventListener('input', () => { s.jusqua = Number(jusqua.value); });

  hote.append(
    el('p', { class: 'muted' },
      'Tu as deviné la forme close d\'une suite définie par récurrence ? Fais-la confronter '
      + 'aux termes réellement calculés avant de rédiger la récurrence. '
      + 'Écris la récurrence avec ', el('code', {}, 'u'), ' pour le terme courant et ',
      el('code', {}, 'n'), ' pour le rang.'),
    el('div', { class: 'banc-suite' },
      el('label', { class: 'faint' }, 'u'), indice, el('label', { class: 'faint' }, '='), premier,
      el('label', { class: 'faint' }, 'puis  u(n+1) ='), recurrence,
      el('label', { class: 'faint' }, 'forme close  u(n) ='), forme,
      el('label', { class: 'faint' }, 'jusqu\'à n ='), jusqua),
    el('div', { class: 'row', style: { margin: '12px 0' } },
      el('button', { class: 'btn btn-small btn-primary', onClick: lancer }, '⚗ Comparer')),
    sortie);
}

function rapportSuite(r) {
  const boite = el('div', { class: 'banc-rapport' });
  if (r.etat === 'erreur' || r.etat === 'indecis') {
    boite.append(el('div', { class: 'banc-verdict neutre' },
      el('strong', {}, r.etat === 'erreur' ? 'Rien n\'a pu être testé.' : 'Aucune conclusion.'),
      el('div', {}, r.message || '')));
    return boite;
  }
  if (r.etat === 'contre-exemple') {
    boite.append(el('div', { class: 'banc-verdict ko' },
      el('strong', {}, `La forme close décroche au rang n = ${r.n}.`),
      el('div', { class: 'banc-detail' },
        'La récurrence donne ', el('code', {}, nombre(r.suite)),
        ', la forme close ', el('code', {}, nombre(r.forme)), '.'),
      el('div', { class: 'faint' }, r.n === 0 || r.testes <= 1
        ? 'Le désaccord est immédiat : vérifie le terme initial.'
        : `Les ${r.testes - 1} premiers rangs concordaient.`)));
    return boite;
  }
  boite.append(el('div', { class: 'banc-verdict ok' },
    el('strong', {}, `Concordance sur ${r.testes} rang(s).`),
    r.message ? el('div', { class: 'faint' }, r.message) : null,
    el('div', { class: 'faint' }, 'La forme close est très probablement la bonne — '
      + 'reste à la démontrer par récurrence.')));
  return boite;
}

// --- Écran -------------------------------------------------------------------

const ONGLETS = [
  ['chaine', 'Chaîne de calcul', vueChaine],
  ['affirmation', 'Affirmation', vueAffirmation],
  ['suite', 'Suite', vueSuite],
];

export default function banc({ host, param, setCrumbs }) {
  setCrumbs([{ label: 'Banc d\'essai' }]);
  if (param && ONGLETS.some(([id]) => id === param)) etat.onglet = param;

  const zone = el('div', { class: 'banc' });
  host.append(zone);

  const peindre = () => {
    clear(zone);
    const onglets = el('div', { class: 'pill-row', style: { marginBottom: '14px' } },
      ONGLETS.map(([id, label]) => el('button', {
        class: `pill${id === etat.onglet ? ' on' : ''}`,
        onClick: () => { etat.onglet = id; peindre(); },
      }, label)));
    const corps = el('div');
    zone.append(
      el('div', { class: 'row', style: { marginBottom: '4px' } },
        el('h1', { style: { margin: 0 } }, 'Banc d\'essai'),
        el('span', { class: 'spacer' }),
        el('button', {
          class: 'btn btn-small',
          onClick: () => modal('À quoi sert le banc d\'essai',
            prose(AIDE), { actions: [{ label: 'Fermer' }], width: '640px' }),
        }, '? Mode d\'emploi')),
      onglets, corps);
    ONGLETS.find(([id]) => id === etat.onglet)[2](corps);
  };

  peindre();
}

const AIDE = `
**Aucun de ces outils ne connaît la solution.** Ils ne peuvent donc pas te la souffler,
et s'en servir n'est pas tricher : c'est ce que fait tout le monde en préparant une
olympiade, avec un brouillon et des petits cas.

### Chaîne de calcul

Compare chaque ligne à la précédente sur des valeurs tirées au hasard. Sert à **exclure
les fautes de calcul** avant d'envoyer une solution : signe perdu, distribution ratée,
dérivée fausse, simplification abusive.

Une erreur n'est signalée que si l'outil peut l'**exhiber** — il donne toujours la valeur
qui cloche et le point où elle cloche. Tout ce qu'il ne sait pas évaluer (indices $u_n$,
sommes, intégrales, définitions de fonctions) est rangé dans « non vérifié », jamais dans
les erreurs. Il ne crie jamais au loup.

### Affirmation

Teste un lemme intermédiaire sur des cas particuliers. Un contre-exemple **prouve** que le
raisonnement casse là. L'absence de contre-exemple ne prouve rien — mais elle évite de
passer une heure à démontrer une affirmation fausse.

### Suite

Confronte une forme close devinée aux termes réellement calculés par la récurrence. Si
elle décroche au rang 7, inutile de rédiger la récurrence.

---

Ce que ces outils ne feront jamais : juger un raisonnement, repérer un quantificateur
inversé, ou dire si une étape vraie est bien justifiée. Ça, c'est le travail du correcteur.
`;
