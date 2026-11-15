// Pilotage du moteur Python (Pyodide), vu du fil principal.
//
// Le moteur vit dans un worker (`python-worker.js`) : c'est ce qui permet
// d'arrêter un programme qui ne s'arrête pas tout seul. « Arrêter » tue le
// worker et en recrée un — on repart donc d'un interpréteur vierge, ce que
// l'interface doit dire clairement à l'utilisateur.

const CHEMIN_WORKER = './python-worker.js';

let worker = null;
let etat = 'eteint'; // eteint | demarrage | pret | occupe
let compteur = 0;
const enAttente = new Map();
const abonnes = new Set();

const prevenir = (ev) => { for (const f of abonnes) { try { f(ev); } catch { /* un abonné fautif n'arrête pas les autres */ } } };

export const etatPython = () => etat;
export function surPython(fn) { abonnes.add(fn); return () => abonnes.delete(fn); }

function brancher() {
  // Worker **module** : Pyodide 314 refuse les workers classiques.
  worker = new Worker(CHEMIN_WORKER, { type: 'module' });
  worker.onmessage = (e) => {
    const m = e.data || {};
    if (m.type === 'pret') { etat = 'pret'; prevenir({ type: 'pret' }); return; }
    if (m.type === 'erreur-demarrage') {
      etat = 'eteint';
      prevenir({ type: 'erreur-demarrage', message: m.message });
      return;
    }
    if (m.type === 'sortie') { prevenir({ type: 'sortie', flux: m.flux, texte: m.texte }); return; }
    if (m.type === 'fini') {
      const resolve = enAttente.get(m.id);
      enAttente.delete(m.id);
      if (etat === 'occupe') etat = 'pret';
      prevenir({ type: 'fini' });
      if (resolve) resolve(m);
    }
  };
  worker.onerror = (e) => {
    etat = 'eteint';
    prevenir({ type: 'erreur-demarrage', message: e.message || 'le moteur Python s\'est arrêté' });
  };
}

/** Démarre le moteur. Idempotent : deux appels ne lancent qu'un worker. */
export function demarrerPython() {
  if (worker) return;
  etat = 'demarrage';
  prevenir({ type: 'demarrage' });
  brancher();
  worker.postMessage({ type: 'demarrer' });
}

/**
 * Exécute du code et rend `{ figures, valeur, erreur, ms }`.
 * Les sorties `print()` arrivent au fil de l'eau par `surPython`.
 */
export function executerPython(code) {
  if (!worker || etat === 'eteint') return Promise.resolve({ erreur: 'Le moteur Python n\'est pas démarré.' });
  if (etat === 'demarrage') return Promise.resolve({ erreur: 'Le moteur Python démarre encore.' });
  compteur += 1;
  const id = compteur;
  etat = 'occupe';
  prevenir({ type: 'occupe' });
  return new Promise((resolve) => {
    enAttente.set(id, resolve);
    worker.postMessage({ type: 'executer', code, id });
  });
}

/**
 * Interrompt l'exécution en cours. Le worker est tué : l'interpréteur repart
 * de zéro, les variables définies sont perdues. C'est le prix d'un arrêt qui
 * marche même sur une boucle infinie.
 */
export function arreterPython() {
  if (!worker) return;
  worker.terminate();
  worker = null;
  for (const [, resolve] of enAttente) resolve({ erreur: 'Exécution interrompue.', interrompu: true });
  enAttente.clear();
  etat = 'eteint';
  prevenir({ type: 'interrompu' });
}
