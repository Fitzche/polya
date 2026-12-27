# Polya — version web

Ce dossier est **généré** par `npm run web` : ne rien y modifier à la main, tout
serait écrasé à la prochaine construction.

C'est le même code que l'application de bureau, servi comme un site statique.
Il s'ouvre dans un navigateur, sur ordinateur comme sur téléphone, et
s'installe (« Ajouter à l'écran d'accueil ») pour fonctionner hors connexion.

## Ce qui s'y trouve, ce qui n'y est pas

Présent : tableau de bord, planning, problèmes ouverts, révisions et listes, exercices, carnet,
documents, éditeur LaTeX, Python, mur, objectifs, positionnement, banc d'essai,
exercices d'entraînement et questions rapides TeScIA, statistiques, réglages et synchronisation.

Absent, par choix : l'arbre des savoirs et les cours, la bibliothèque d'arbres,
le parcours, et les sujets officiels des concours — transcrits des annales officielles, ils ne
sont pas republiés sur un site public. Absent, par nécessité : la synchronisation Mathraining (le site
refuse les requêtes venues d'une autre page), les ressources fichiers et la
reconnaissance de formules (un modèle de 112 Mo).

## L'essayer sur cette machine

```
npm run web:servir
```
puis ouvrir http://localhost:5180.

## Le publier

N'importe quel hébergeur de fichiers statiques en HTTPS convient. Avec GitHub
Pages : créer un dépôt, y pousser **le contenu de ce dossier**, puis
Settings → Pages → Deploy from a branch.

Deux choses à savoir avant :

- un site GitHub Pages gratuit est **public**. Il contient le contenu livré
  avec Polya — exercices et leurs corrigés, rédigés pour l'application — mais **aucune donnée
  personnelle** : celles-ci restent dans le navigateur, et ne voyagent que
  vers le dépôt privé choisi pour la synchronisation ;
- le dépôt du site et le dépôt de synchronisation sont **deux dépôts
  distincts**. Ne jamais synchroniser ses données dans le dépôt du site.
