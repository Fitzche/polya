// Atelier Python : trois outils qui se complètent.
//
//   Console    — on écrit du Python et on l'exécute (numpy, sympy, matplotlib).
//   Algorithme — on l'assemble en blocs, sans écrire, et on lit le Python produit.
//   Grapheur   — on trace une courbe ou une série de mesures, sans Python du tout.
//
// Le fil conducteur : l'algorithme en blocs **se traduit** et s'envoie à la
// console. L'élève passe donc du bloc au code sans rupture, et voit à chaque
// fois le programme qu'il aurait dû écrire.

import { el, clear, toast, modal, confirmDialog } from '../ui.js';
import { S, save } from '../state.js';
import { demarrerPython, executerPython, arreterPython, surPython, etatPython } from '../components/python.js';
import {
  BLOCS, ENFANTS, EXEMPLES, versPython, versPseudoCode,
  ajouter, supprimer, deplacer, compterBlocs,
} from '../components/algorithme.js';
import { carteVisualisation, aideVisualisation } from '../components/carte-visualisation.js';

const ONGLETS = [
  { id: 'console', nom: '⟩ Console', titre: 'Écrire et exécuter du Python' },
  { id: 'algorithme', nom: '⬓ Algorithme', titre: 'Assembler un algorithme en blocs' },
  { id: 'grapheur', nom: '◠ Grapheur', titre: 'Tracer sans écrire de code' },
];

const EXEMPLES_PYTHON = {
  'Dérivée et intégrale (sympy)': 'import sympy as sp\n\nx = sp.symbols("x")\nf = x**3 - 2*x + 1\n\nprint("f  =", f)\nprint("f\' =", sp.diff(f, x))\nprint("∫f =", sp.integrate(f, x))\nprint("racines :", sp.solve(f, x))',
  'Limite et développement limité': 'import sympy as sp\n\nx = sp.symbols("x")\nprint(sp.limit(sp.sin(x)/x, x, 0))\nprint(sp.series(sp.exp(x), x, 0, 5))',
  'Courbe (matplotlib)': 'import numpy as np\nimport matplotlib.pyplot as plt\n\nx = np.linspace(-3, 3, 400)\nplt.plot(x, x**2 - 2, label="x² - 2")\nplt.plot(x, 2*x + 1, label="2x + 1")\nplt.axhline(0, lw=0.8)\nplt.legend()\nplt.grid(alpha=0.3)\nplt.show()',
  'Statistiques (numpy)': 'import numpy as np\n\nnotes = np.array([12, 15, 8, 17, 11, 14, 9, 16])\nprint("moyenne   :", notes.mean())\nprint("écart-type:", notes.std())\nprint("médiane   :", np.median(notes))',
  'Suite récurrente': 'u = 1\nfor n in range(10):\n    u = (1 + u + u**2) ** 0.5 - 0.5\n    print(n + 1, round(u, 6))',
};

export default function python({ host, navigate, setCrumbs }) {
  setCrumbs([{ label: 'Python' }]);
  S.data.python = S.data.python || { code: '', algorithme: [], grapheur: '' };
  const etat = S.data.python;
  const enregistrer = () => save('python');

  let onglet = 'console';
  const zone = el('div', {});
  const barre = el('div', { class: 'row', style: { marginBottom: '10px', gap: '6px', flexWrap: 'wrap' } });
  host.append(el('div', { class: 'row', style: { marginBottom: '6px' } },
    el('h1', { style: { margin: 0 } }, 'Atelier Python'),
    el('span', { class: 'spacer' }),
    el('span', { class: 'faint' }, 'Tout tourne sur ta machine : rien n\'est envoyé nulle part.')));
  host.append(barre, zone);

  const peindreBarre = () => {
    clear(barre);
    for (const o of ONGLETS) {
      barre.append(el('button', {
        class: `btn btn-small${onglet === o.id ? ' btn-primary' : ''}`,
        title: o.titre,
        onClick: () => { onglet = o.id; peindreBarre(); peindre(); },
      }, o.nom));
    }
  };

  const peindre = () => {
    clear(zone);
    if (onglet === 'console') ecranConsole(zone, etat, enregistrer);
    else if (onglet === 'algorithme') ecranAlgorithme(zone, etat, enregistrer, (code) => { etat.code = code; enregistrer(); onglet = 'console'; peindreBarre(); peindre(); });
    else ecranGrapheur(zone, etat, enregistrer);
  };

  peindreBarre();
  peindre();
}

// --- Écran 1 : la console ----------------------------------------------------

function ecranConsole(zone, etat, enregistrer) {
  const sortie = el('div', { class: 'py-sortie mono' });
  const figures = el('div', { class: 'py-figures' });
  const statut = el('span', { class: 'tag' }, 'moteur éteint');

  const champ = el('textarea', {
    class: 'py-code mono', spellcheck: 'false', rows: '16',
    placeholder: 'import sympy as sp\n\nx = sp.symbols("x")\nprint(sp.diff(x**3, x))',
  });
  champ.value = etat.code || '';
  champ.addEventListener('input', () => { etat.code = champ.value; enregistrer(); });
  // Dans un éditeur de code, Tab indente — il ne doit pas sortir du champ.
  champ.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key !== 'Tab') return;
    e.preventDefault();
    document.execCommand('insertText', false, '    ');
  });

  const ecrire = (texte, classe) => {
    sortie.append(el('div', { class: `py-ligne ${classe || ''}`.trim() }, texte));
    sortie.scrollTop = sortie.scrollHeight;
  };

  const majStatut = () => {
    const e = etatPython();
    const libelle = { eteint: 'moteur éteint', demarrage: 'démarrage…', pret: 'prêt', occupe: 'exécution…' }[e] || e;
    statut.textContent = libelle;
    statut.className = `tag${e === 'pret' ? ' accent' : ''}`;
    lancer.disabled = e === 'demarrage' || e === 'occupe';
    stop.disabled = e !== 'occupe';
  };

  const desabonner = surPython((ev) => {
    if (ev.type === 'sortie') ecrire(ev.texte.replace(/\n$/, ''), ev.flux === 'err' ? 'err' : ev.flux === 'info' ? 'faint' : '');
    if (ev.type === 'erreur-demarrage') ecrire(`Le moteur n'a pas démarré : ${ev.message}`, 'err');
    majStatut();
  });
  // La vue est remplacée à chaque navigation : sans ce nettoyage, les abonnés
  // s'empileraient et chaque sortie serait écrite plusieurs fois.
  const observateur = new MutationObserver(() => {
    if (!document.body.contains(sortie)) { desabonner(); observateur.disconnect(); }
  });
  observateur.observe(document.body, { childList: true, subtree: true });

  const executer = async () => {
    if (etatPython() === 'eteint') {
      ecrire('Démarrage de Python… (quelques secondes la première fois)', 'faint');
      demarrerPython();
      majStatut();
      return;
    }
    clear(figures);
    ecrire('▸ exécution', 'faint');
    majStatut();
    const r = await executerPython(champ.value);
    if (r.erreur) ecrire(r.erreur, 'err');
    for (const b64 of r.figures || []) {
      figures.append(el('img', { class: 'py-figure', src: `data:image/png;base64,${b64}`, alt: 'figure' }));
    }
    if (!r.erreur) ecrire(`▸ terminé en ${r.ms} ms`, 'faint');
    majStatut();
  };

  const lancer = el('button', { class: 'btn btn-primary', onClick: executer }, '▶ Exécuter');
  const stop = el('button', {
    class: 'btn btn-danger btn-small',
    title: 'Tue le moteur : les variables définies seront perdues',
    onClick: () => { arreterPython(); ecrire('⏹ interrompu — le moteur repart de zéro.', 'err'); majStatut(); },
  }, '⏹ Arrêter');

  zone.append(el('div', { class: 'row', style: { marginBottom: '8px', gap: '6px', flexWrap: 'wrap' } },
    lancer, stop, statut,
    el('span', { class: 'spacer' }),
    el('select', {
      class: 'vis-mode',
      onChange: (e) => {
        const ex = EXEMPLES_PYTHON[e.target.value];
        if (!ex) return;
        champ.value = ex; etat.code = ex; enregistrer();
        e.target.selectedIndex = 0;
      },
    }, el('option', { value: '' }, 'Exemples…'),
    ...Object.keys(EXEMPLES_PYTHON).map((n) => el('option', { value: n }, n))),
    el('button', { class: 'btn btn-small', onClick: () => clear(sortie) }, 'Effacer la sortie')));

  zone.append(el('div', { class: 'py-grille' },
    el('div', {}, champ),
    el('div', {}, sortie, figures)));

  zone.append(el('p', { class: 'faint', style: { marginTop: '10px' } },
    'Disponibles : la bibliothèque standard, **numpy**, **sympy** et **matplotlib** — chargées à la demande '
    + 'selon ce que tu importes. Le premier démarrage prend quelques secondes, les suivants sont immédiats. '
    + 'Un `plt.show()` affiche la figure à droite.'));

  majStatut();
}

// --- Écran 2 : l'algorithme en blocs -----------------------------------------

function ecranAlgorithme(zone, etat, enregistrer, versConsole) {
  etat.algorithme = etat.algorithme || [];
  const apercu = el('pre', { class: 'mono py-apercu' });
  const liste = el('div', { class: 'algo-liste' });

  const rafraichir = () => {
    clear(liste);
    if (!etat.algorithme.length) {
      liste.append(el('div', { class: 'empty' }, el('div', { class: 'big' }, '⬓'),
        el('h2', {}, 'Aucun bloc'),
        el('p', {}, 'Ajoute un bloc avec la palette, ou pars d\'un exemple.')));
    } else {
      liste.append(...blocsVue(etat.algorithme, [], etat, enregistrer, rafraichir));
    }
    apercu.textContent = versPython(etat.algorithme) || '# (algorithme vide)';
    enregistrer();
  };

  const palette = el('div', { class: 'row', style: { gap: '6px', flexWrap: 'wrap', marginBottom: '8px' } },
    el('span', { class: 'faint' }, 'Ajouter :'),
    ...Object.entries(BLOCS).map(([cle, b]) => el('button', {
      class: 'btn btn-small',
      onClick: () => { ajouter(etat.algorithme, [], b.gabarit()); rafraichir(); },
    }, `+ ${b.nom}`)));

  const actions = el('div', { class: 'row', style: { gap: '6px', flexWrap: 'wrap', marginBottom: '10px' } },
    el('select', {
      class: 'vis-mode',
      onChange: (e) => {
        const ex = EXEMPLES[e.target.value];
        if (!ex) return;
        etat.algorithme = JSON.parse(JSON.stringify(ex.blocs));
        rafraichir();
        e.target.selectedIndex = 0;
      },
    }, el('option', { value: '' }, 'Exemples…'),
    ...Object.entries(EXEMPLES).map(([k, v]) => el('option', { value: k }, v.nom))),
    el('button', {
      class: 'btn btn-small btn-primary',
      title: 'Copie le Python produit dans la console et bascule dessus',
      onClick: () => {
        if (!etat.algorithme.length) { toast('L\'algorithme est vide.'); return; }
        versConsole(versPython(etat.algorithme));
      },
    }, '⟩ Envoyer vers la console'),
    el('button', {
      class: 'btn btn-small',
      onClick: () => modal('Pseudo-code', el('pre', { class: 'mono py-apercu' }, versPseudoCode(etat.algorithme) || '(vide)'),
        { actions: [{ label: 'Fermer' }], width: '620px' }),
    }, '▤ Pseudo-code'),
    el('span', { class: 'spacer' }),
    el('button', {
      class: 'btn btn-small btn-danger',
      onClick: async () => {
        if (!etat.algorithme.length) return;
        if (!await confirmDialog('Tout effacer ?', `${compterBlocs(etat.algorithme)} bloc(s) seront supprimés.`, { danger: true })) return;
        etat.algorithme = [];
        rafraichir();
      },
    }, 'Vider'));

  zone.append(actions, palette);
  zone.append(el('div', { class: 'py-grille' },
    el('div', {}, liste),
    el('div', {}, el('div', { class: 'faint', style: { marginBottom: '4px' } }, 'Python produit'), apercu)));
  rafraichir();
}

/** Construit les lignes d'un niveau de l'arbre de blocs. */
function blocsVue(blocs, chemin, etat, enregistrer, rafraichir) {
  const sortie = [];
  blocs.forEach((b, i) => {
    const monChemin = [...chemin, String(i)];
    const champ = (valeur, surChangement, largeur) => {
      const c = el('input', { class: 'algo-champ mono', value: String(valeur ?? ''), style: largeur ? { width: largeur } : {} });
      c.addEventListener('input', () => { surChangement(c.value); enregistrer(); rafraichir0(); });
      c.addEventListener('keydown', (e) => e.stopPropagation());
      return c;
    };
    // L'aperçu doit suivre la frappe, mais re-dessiner toute la liste ferait
    // perdre le curseur : on ne rafraîchit que le code produit.
    const rafraichir0 = () => {
      const pre = document.querySelector('.py-apercu');
      if (pre) pre.textContent = versPython(etat.algorithme) || '# (algorithme vide)';
    };

    const outils = el('div', { class: 'algo-outils' },
      el('button', { class: 'carte-bouton', title: 'Monter', onClick: () => { deplacer(etat.algorithme, monChemin, -1); rafraichir(); } }, '↑'),
      el('button', { class: 'carte-bouton', title: 'Descendre', onClick: () => { deplacer(etat.algorithme, monChemin, 1); rafraichir(); } }, '↓'),
      el('button', { class: 'carte-bouton', title: 'Supprimer', onClick: () => { supprimer(etat.algorithme, monChemin); rafraichir(); } }, '✕'));

    let corps;
    if (b.type === 'affectation') {
      corps = el('div', { class: 'row tight' },
        champ(b.variable, (v) => { b.variable = v; }, '90px'),
        el('span', { class: 'algo-fleche' }, '←'),
        champ(b.expression, (v) => { b.expression = v; }, '100%'));
    } else if (b.type === 'afficher') {
      corps = el('div', { class: 'row tight' },
        el('span', { class: 'algo-mot' }, 'Afficher'),
        champ(b.expression, (v) => { b.expression = v; }, '100%'));
    } else if (b.type === 'commentaire') {
      corps = el('div', { class: 'row tight' },
        el('span', { class: 'algo-mot' }, '«'),
        champ(b.texte, (v) => { b.texte = v; }, '100%'),
        el('span', { class: 'algo-mot' }, '»'));
    } else if (b.type === 'si') {
      corps = el('div', { class: 'row tight' },
        el('span', { class: 'algo-mot' }, 'Si'),
        champ(b.condition, (v) => { b.condition = v; }, '100%'),
        el('span', { class: 'algo-mot' }, 'alors'));
    } else if (b.type === 'tantque') {
      corps = el('div', { class: 'row tight' },
        el('span', { class: 'algo-mot' }, 'Tant que'),
        champ(b.condition, (v) => { b.condition = v; }, '100%'),
        el('span', { class: 'algo-mot' }, 'faire'));
    } else if (b.type === 'pour') {
      corps = el('div', { class: 'row tight' },
        el('span', { class: 'algo-mot' }, 'Pour'),
        champ(b.variable, (v) => { b.variable = v; }, '70px'),
        el('span', { class: 'algo-mot' }, 'de'),
        champ(b.debut, (v) => { b.debut = v; }, '80px'),
        el('span', { class: 'algo-mot' }, 'à'),
        champ(b.fin, (v) => { b.fin = v; }, '80px'));
    } else {
      corps = el('div', { class: 'faint' }, `bloc inconnu : ${b.type}`);
    }

    const ligne = el('div', { class: `algo-bloc algo-${b.type}` },
      el('div', { class: 'row tight' }, el('div', { class: 'grow' }, corps), outils));

    // Les blocs à corps portent leurs enfants, et un bouton d'ajout par branche.
    for (const cle of ENFANTS[b.type] || []) {
      b[cle] = b[cle] || [];
      const etiquette = cle === 'alors' ? '' : cle === 'sinon' ? 'Sinon' : '';
      const enfants = el('div', { class: 'algo-enfants' });
      if (etiquette) enfants.append(el('div', { class: 'algo-mot algo-branche' }, etiquette));
      enfants.append(...blocsVue(b[cle], [...monChemin, cle], etat, enregistrer, rafraichir));
      enfants.append(el('div', { class: 'row', style: { gap: '4px', flexWrap: 'wrap', marginTop: '4px' } },
        ...Object.entries(BLOCS).map(([k, bl]) => el('button', {
          class: 'carte-bouton', title: `Ajouter « ${bl.nom} » ici`,
          onClick: () => { ajouter(etat.algorithme, [...monChemin, cle], bl.gabarit()); rafraichir(); },
        }, k === 'affectation' ? '←' : k === 'afficher' ? '▸' : k === 'si' ? '?' : k === 'tantque' ? '↻' : k === 'pour' ? '∀' : '«'))));
      ligne.append(enfants);
    }
    sortie.push(ligne);
  });
  return sortie;
}

// --- Écran 3 : le grapheur ---------------------------------------------------

function ecranGrapheur(zone, etat, enregistrer) {
  const spec = {
    mode: 'fonction',
    commandes: etat.grapheur || 'f(x) = x^2 - 2\ng(x) = 2x + 1',
    fenetre: null,
  };
  const carte = carteVisualisation(spec, { onChange: () => { etat.grapheur = spec.commandes; enregistrer(); } });

  const poser = (texte) => {
    spec.commandes = texte;
    spec.fenetre = null;
    etat.grapheur = texte;
    enregistrer();
    // La carte lit son champ : on le remplit, puis on provoque le recalcul.
    const champ = carte.element.querySelector('.vis-commandes');
    if (champ) { champ.value = texte; champ.dispatchEvent(new Event('input', { bubbles: true })); }
  };

  zone.append(el('div', { class: 'row', style: { gap: '6px', flexWrap: 'wrap', marginBottom: '8px' } },
    el('button', { class: 'btn btn-small', onClick: () => poser('f(x) = x^2 - 2\ng(x) = 2x + 1') }, 'Deux courbes'),
    el('button', { class: 'btn btn-small', onClick: () => poser('x = [1, 2, 3, 4, 5, 6]\ny = [2.1, 3.9, 6.2, 7.8, 10.1, 12.2]\ncourbe(x, y)') }, 'Série de mesures'),
    el('button', { class: 'btn btn-small', onClick: () => poser('x = [1, 2, 3, 4, 5]\ny = [1, 4, 9, 16, 25]\nnuage(x, y)') }, 'Nuage de points'),
    el('button', { class: 'btn btn-small', onClick: () => poser('A = (0, 0)\nB = (4, 0)\nC = (1, 3)\npolygone(A, B, C)\nM = milieu(A, B)') }, 'Figure'),
    el('span', { class: 'spacer' }),
    el('button', { class: 'btn btn-small', onClick: aideVisualisation }, '? Commandes'),
    el('button', { class: 'btn btn-small', onClick: tableauDeValeurs(poser) }, '⊞ Saisir un tableau')));

  zone.append(el('div', { class: 'py-grapheur' }, carte.element));
  zone.append(el('p', { class: 'faint', style: { marginTop: '10px' } },
    'Ici, aucun code : on donne soit une **expression** (`f(x) = x^2`), soit des **valeurs** '
    + '(`x = [1, 2, 3]` puis `courbe(x, y)`). Molette pour zoomer, glisser pour déplacer, '
    + 'double-clic pour recadrer.'));
}

/** Petite fenêtre de saisie d'un tableau de valeurs, qui écrit les commandes. */
function tableauDeValeurs(poser) {
  return () => {
    const xs = el('textarea', { class: 'mono', rows: '8', placeholder: '1\n2\n3', style: { width: '100%' } });
    const ys = el('textarea', { class: 'mono', rows: '8', placeholder: '2.1\n3.9\n6.2', style: { width: '100%' } });
    const relier = el('input', { type: 'checkbox' });
    relier.checked = true;
    const erreur = el('div', { class: 'faint' });

    const lire = (champ) => champ.value.split(/[\s,;]+/).map((v) => v.replace(',', '.').trim()).filter(Boolean);

    modal('Tableau de valeurs', el('div', {},
      el('p', { class: 'muted' }, 'Une valeur par ligne (ou séparées par des espaces). Les deux colonnes doivent avoir le même nombre de valeurs.'),
      el('div', { class: 'grid grid-2' },
        el('div', {}, el('div', { class: 'faint' }, 'x'), xs),
        el('div', {}, el('div', { class: 'faint' }, 'y'), ys)),
      el('label', { class: 'row tight', style: { marginTop: '8px' } }, relier, el('span', {}, 'Relier les points')),
      erreur),
    {
      width: '560px',
      actions: [
        { label: 'Annuler' },
        {
          label: 'Tracer',
          class: 'btn-primary',
          onClick: () => {
            const a = lire(xs); const b = lire(ys);
            if (!a.length || !b.length) { erreur.textContent = 'Les deux colonnes sont vides.'; return true; }
            if (a.length !== b.length) { erreur.textContent = `${a.length} valeur(s) en x pour ${b.length} en y : il en faut autant des deux côtés.`; return true; }
            poser(`x = [${a.join(', ')}]\ny = [${b.join(', ')}]\n${relier.checked ? 'courbe' : 'nuage'}(x, y)`);
            return false;
          },
        },
      ],
    });
  };
}
