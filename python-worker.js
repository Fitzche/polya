/* eslint-disable no-restricted-globals */
// Exécution de Python dans un fil séparé.
//
// Pourquoi un worker et pas le fil principal : une boucle infinie est l'erreur
// la plus banale quand on apprend l'algorithmique. Sur le fil principal elle
// gèlerait toute l'application, sans même laisser cliquer « Arrêter ». Ici, le
// bouton tue le worker et en recrée un — brutal, mais toujours disponible.
//
// Worker **module** (`{ type: 'module' }` côté appelant) : depuis Pyodide 0.28
// la variante UMD chargée par `importScripts` est refusée, avec le message
// « Classic web workers are not supported ». On importe donc `pyodide.mjs`.

// Dans la fenêtre de bureau, la page est en file:// et Pyodide passe par le
// schéma maison. Sur le web, il est servi à côté de la page, comme tout le reste.
const RACINE = self.location.protocol === 'file:'
  ? 'polya-python://pyodide/'
  : new URL('pyodide/', self.location.href).href;

let pyodide = null;
let pret = false;

const envoyer = (msg) => self.postMessage(msg);

/** Redirige print() et les erreurs Python vers l'écran. */
function brancherSorties() {
  pyodide.setStdout({ batched: (texte) => envoyer({ type: 'sortie', flux: 'out', texte }) });
  pyodide.setStderr({ batched: (texte) => envoyer({ type: 'sortie', flux: 'err', texte }) });
}

// Matplotlib dans un worker n'a aucun écran où dessiner : on le force sur le
// moteur sans interface, et chaque figure est récupérée en PNG puis envoyée au
// fil principal. C'est ce qui permet d'afficher une courbe sans fenêtre native.
const AMORCE = `
import sys, os, base64, io, js

def _polya_figures():
    """Renvoie les figures matplotlib ouvertes, en PNG base64, puis les ferme."""
    try:
        import matplotlib
        import matplotlib.pyplot as plt
    except Exception:
        return []
    images = []
    for num in plt.get_fignums():
        fig = plt.figure(num)
        tampon = io.BytesIO()
        fig.savefig(tampon, format='png', dpi=110, bbox_inches='tight',
                    facecolor=fig.get_facecolor())
        images.append(base64.b64encode(tampon.getvalue()).decode('ascii'))
    plt.close('all')
    return images
`;

async function demarrer() {
  const { loadPyodide } = await import(`${RACINE}pyodide.mjs`);
  pyodide = await loadPyodide({
    indexURL: RACINE,
    lockFileURL: `${RACINE}pyodide-lock.json`,
  });
  brancherSorties();

  // Matplotlib doit recevoir son moteur AVANT le premier import de pyplot,
  // sinon il tente de choisir un moteur interactif et échoue dans un worker.
  await pyodide.runPythonAsync('import os\nos.environ.setdefault("MPLBACKEND", "AGG")');
  await pyodide.runPythonAsync(AMORCE);
  pret = true;
  envoyer({ type: 'pret' });
}

/** Charge à la demande les bibliothèques citées dans le code. */
async function chargerCequIlFaut(code) {
  const voulus = [];
  const cite = (mot) => new RegExp(`(^|[^\\w.])(import|from)\\s+${mot}\\b`, 'm').test(code);
  if (cite('numpy') || cite('np')) voulus.push('numpy');
  if (cite('sympy') || cite('sp')) voulus.push('sympy');
  if (cite('matplotlib') || cite('pylab')) voulus.push('matplotlib');
  if (!voulus.length) return;
  envoyer({ type: 'sortie', flux: 'info', texte: `Chargement de ${voulus.join(', ')}…\n` });
  await pyodide.loadPackage(voulus);
}

self.onmessage = async (e) => {
  const { type, code, id } = e.data || {};

  if (type === 'demarrer') {
    try {
      await demarrer();
    } catch (err) {
      envoyer({ type: 'erreur-demarrage', message: String(err && err.message ? err.message : err) });
    }
    return;
  }

  if (type === 'executer') {
    if (!pret) { envoyer({ type: 'fini', id, erreur: 'Python n\'est pas encore prêt.' }); return; }
    const debut = Date.now();
    try {
      await chargerCequIlFaut(code);
      const valeur = await pyodide.runPythonAsync(code);

      // Les figures ouvertes partent en images, puis on nettoie.
      let figures = [];
      try {
        const brut = await pyodide.runPythonAsync('_polya_figures()');
        figures = brut ? brut.toJs() : [];
        if (brut && brut.destroy) brut.destroy();
      } catch { figures = []; }

      let rendu = null;
      if (valeur !== undefined && valeur !== null) {
        try { rendu = String(valeur); } catch { rendu = null; }
        if (valeur && typeof valeur.destroy === 'function') valeur.destroy();
      }
      envoyer({ type: 'fini', id, figures, valeur: rendu, ms: Date.now() - debut });
    } catch (err) {
      envoyer({
        type: 'fini', id, ms: Date.now() - debut,
        erreur: String(err && err.message ? err.message : err),
      });
    }
  }
};
