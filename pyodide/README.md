# Pyodide — moteur Python hors ligne

Ce dossier contient **CPython 3.14 compilé en WebAssembly** (Pyodide 314.0.7) et les
roues des bibliothèques scientifiques. Il alimente l'onglet « Python » de l'application.

Tout est livré avec l'installateur : **rien n'est téléchargé à l'usage**, l'atelier
Python fonctionne sans connexion.

## Contenu

| fichier | rôle |
|---|---|
| `pyodide.mjs`, `pyodide.asm.mjs`, `pyodide.asm.wasm` | l'interpréteur |
| `python_stdlib.zip` | la bibliothèque standard |
| `pyodide-lock.json` | le catalogue des paquets |
| `*.whl` | numpy, sympy, matplotlib et leurs 11 dépendances |

Les roues sont chargées **à la demande** : `import sympy` ne paie que sympy.

## Comment c'est servi

La page est en `file://`, où `fetch` ne lit rien. Et contrairement au modèle de
reconnaissance de formules — dont le processus principal livre les octets un par un
par IPC — Pyodide va chercher **lui-même** `python_stdlib.zip` et ses roues, par des
URL relatives que nous n'émettons pas et ne pouvons donc pas intercepter.

D'où un schéma maison, `polya-python://pyodide/<fichier>`, déclaré dans
`src/main/main.js` (`enregistrerProtocolePython`). Il ne sert que ce dossier et
seulement les extensions attendues.

Deux contraintes à ne pas défaire :

- le schéma doit être déclaré par `registerSchemesAsPrivileged` **avant** que
  l'application soit prête, sinon il n'a pas le droit de charger des modules ES ;
- le worker doit être de **type module** (`new Worker(url, { type: 'module' })`) :
  depuis Pyodide 0.28 un worker classique est refusé, avec le message
  « Classic web workers are not supported ».

## Mettre à jour

```
npm pack pyodide@<version>
```
puis copier `pyodide.mjs`, `pyodide.asm.mjs`, `pyodide.asm.wasm`,
`python_stdlib.zip` et `pyodide-lock.json`, et retélécharger les roues depuis
`https://cdn.jsdelivr.net/pyodide/v<version>/full/<nom du fichier>` — les noms
exacts sont dans `pyodide-lock.json`. Les roues sont liées à la version de
l'interpréteur : elles se remplacent toutes ensemble.

## Licences

Pyodide et CPython : PSF / MPL-2.0. numpy, matplotlib : BSD. sympy, mpmath : BSD.
pillow : MIT-CMU. Voir les métadonnées de chaque roue.
