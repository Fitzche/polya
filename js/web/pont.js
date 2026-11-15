// Pont de la version web.
//
// Dans la fenêtre de bureau, le code de l'interface parle à Electron par
// `window.polya` (voir `src/main/preload.js`). Ici, pas d'Electron : ce fichier
// pose le même objet, avec les moyens d'un navigateur — IndexedDB à la place
// des fichiers JSON, `fetch` à la place du chargeur de contenu, l'impression du
// navigateur à la place de `printToPDF`.
//
// C'est le seul endroit qui sache sur quelle plateforme on est. Le reste de
// l'application lit `api.plateforme` quand un écran n'a pas de sens ici, et
// rien d'autre.
//
// Script classique, et non module : `state.js` lit `window.polya` au moment où
// il est évalué, il faut donc que l'objet existe avant le premier module.

(() => {
  'use strict';
  if (window.polya) return; // fenêtre de bureau : Electron a déjà posé le sien

  const cloner = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
  const maintenant = () => new Date().toISOString();

  // --- Configuration et contenu, livrés avec le site ---------------------------

  const charger = (fichier) => fetch(fichier).then((r) => {
    if (!r.ok) throw new Error(`${fichier} : ${r.status}`);
    return r.json();
  });
  let configP = null;
  const config = () => configP || (configP = charger('polya-web.json'));

  // L'arbre arrive à plat, les enfants désignés par leur identifiant : on
  // rétablit ici le partage des objets que l'application attend — le nœud
  // rangé dans `children` de son parent **est** celui de l'index.
  let contenuP = null;
  const contenu = () => contenuP || (contenuP = charger('contenu.json').then((brut) => {
    const index = brut.tree.index;
    for (const noeud of Object.values(index)) {
      noeud.children = (noeud.children || []).map((id) => index[id]).filter(Boolean);
    }
    return {
      ...brut,
      tree: { roots: brut.tree.racines.map((id) => index[id]).filter(Boolean), index, orphans: brut.tree.orphans || [] },
    };
  }));

  // --- Entrepôt : IndexedDB --------------------------------------------------------
  //
  // Deux magasins : `donnees` (une entrée par collection, avec la date de sa
  // dernière écriture — c'est elle qui départage deux appareils à la
  // synchronisation) et `fichiers` (les images du mur, en octets).

  let baseP = null;
  const base = () => baseP || (baseP = new Promise((resoudre, rejeter) => {
    const ouverture = indexedDB.open('polya', 1);
    ouverture.onupgradeneeded = () => {
      ouverture.result.createObjectStore('donnees');
      ouverture.result.createObjectStore('fichiers');
    };
    ouverture.onsuccess = () => resoudre(ouverture.result);
    ouverture.onerror = () => rejeter(ouverture.error);
  }));

  const operation = async (magasin, mode, agir) => {
    const db = await base();
    return new Promise((resoudre, rejeter) => {
      const transaction = db.transaction(magasin, mode);
      const requete = agir(transaction.objectStore(magasin));
      transaction.oncomplete = () => resoudre(requete ? requete.result : undefined);
      transaction.onerror = () => rejeter(transaction.error);
      transaction.onabort = () => rejeter(transaction.error);
    });
  };
  const lire = (magasin, cle) => operation(magasin, 'readonly', (m) => m.get(cle));
  const poser = (magasin, cle, valeur) => operation(magasin, 'readwrite', (m) => m.put(valeur, cle));
  const oter = (magasin, cle) => operation(magasin, 'readwrite', (m) => m.delete(cle));
  const cles = (magasin) => operation(magasin, 'readonly', (m) => m.getAllKeys());

  const store = {
    async getAll() {
      const { defauts } = await config();
      const out = {};
      for (const cle of Object.keys(defauts)) {
        const entree = await lire('donnees', cle);
        out[cle] = entree ? entree.valeur : cloner(defauts[cle]);
      }
      return out;
    },
    async read(cle) {
      const entree = await lire('donnees', cle);
      if (entree) return entree.valeur;
      return cloner((await config()).defauts[cle]) ?? {};
    },
    async write(cle, valeur) {
      // Copie : IndexedDB clone de toute façon, mais un objet portant une
      // fonction ou un nœud du DOM ferait échouer l'écriture entière.
      await poser('donnees', cle, { valeur: cloner(valeur), maj: maintenant() });
      return true;
    },
    async patch(cle, morceau) {
      const courant = await store.read(cle);
      const suite = (Array.isArray(courant) || Array.isArray(morceau)) ? morceau : { ...courant, ...morceau };
      await store.write(cle, suite);
      return suite;
    },
    // Pas de dossier de sauvegardes dans un navigateur : la synchronisation et
    // l'export en tiennent lieu.
    async backup() { return null; },
    /** Version perdante d'un conflit de synchronisation : gardée à part, horodatée. */
    async conserver(nom, octets) {
      const horodatage = maintenant().slice(0, 19).replace(/[:T]/g, '-');
      const chemin = `conflits/${horodatage}-${nomSur(nom)}`;
      await poser('fichiers', chemin, { octets: new Uint8Array(octets).buffer, maj: maintenant() });
      return chemin;
    },
    /** Date de dernière écriture de chaque collection déjà écrite. */
    async dates() {
      const out = {};
      for (const cle of await cles('donnees')) out[cle] = (await lire('donnees', cle))?.maj || null;
      return out;
    },
  };

  // --- Fichiers binaires (images du mur) ----------------------------------------------

  const nomSur = (nom) => String(nom).replace(/[^A-Za-z0-9._-]+/g, '-').slice(0, 80) || 'image';
  const fichiers = {
    async lister() {
      const out = [];
      for (const chemin of await cles('fichiers')) out.push({ chemin, maj: (await lire('fichiers', chemin))?.maj || null });
      return out;
    },
    async lire(chemin) {
      const entree = await lire('fichiers', chemin);
      if (!entree) throw new Error(`fichier absent : ${chemin}`);
      return new Uint8Array(entree.octets);
    },
    async ecrire(chemin, octets) {
      await poser('fichiers', chemin, { octets: new Uint8Array(octets).buffer, maj: maintenant() });
      return true;
    },
    async supprimer(chemin) { await oter('fichiers', chemin); return true; },
  };

  // --- Impression ------------------------------------------------------------------------
  //
  // Pas de `printToPDF` dans un navigateur. On imprime donc la page elle-même,
  // réduite au seul document : il est posé dans un conteneur à part et une
  // feuille de style d'impression masque tout le reste. Ni fenêtre surgissante
  // (bloquée sur téléphone) ni cadre (interdit par la politique de la page).
  // « Enregistrer en PDF » est alors l'une des imprimantes proposées.
  const echapper = (t) => String(t).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  function imprimer({ titre, corps }) {
    document.getElementById('impression')?.remove();
    const feuille = document.createElement('div');
    feuille.id = 'impression';
    feuille.innerHTML = `<h1 class="titre">${echapper(titre || 'Document')}</h1>${corps || ''}`;
    document.body.append(feuille);
    const titreAvant = document.title;
    document.title = String(titre || 'Polya');
    const nettoyer = () => {
      feuille.remove();
      document.title = titreAvant;
      window.removeEventListener('afterprint', nettoyer);
    };
    window.addEventListener('afterprint', nettoyer);
    window.print();
    return { ok: true, message: 'Choisis « Enregistrer en PDF » dans la fenêtre d\'impression.' };
  }

  // --- Sauvegarde dans un fichier ---------------------------------------------------------

  async function exporter() {
    const donnees = await store.getAll();
    const charge = { polya: 'sauvegarde-web', version: (await config()).version, date: maintenant(), donnees };
    const lien = document.createElement('a');
    lien.href = URL.createObjectURL(new Blob([JSON.stringify(charge)], { type: 'application/json' }));
    lien.download = `Polya-${maintenant().slice(0, 10)}.json`;
    lien.click();
    setTimeout(() => URL.revokeObjectURL(lien.href), 4000);
    return { ok: true, fichier: lien.download };
  }

  function importer() {
    return new Promise((resoudre) => {
      const champ = document.createElement('input');
      champ.type = 'file';
      champ.accept = '.json,application/json';
      champ.addEventListener('change', async () => {
        try {
          const fichier = champ.files[0];
          if (!fichier) return resoudre({ ok: false });
          const charge = JSON.parse(await fichier.text());
          if (charge.polya !== 'sauvegarde-web' || !charge.donnees) {
            return resoudre({ ok: false, erreur: 'ce fichier n\'est pas une sauvegarde de la version web' });
          }
          const { defauts } = await config();
          let ecrites = 0;
          for (const cle of Object.keys(defauts)) {
            if (!(cle in charge.donnees)) continue;
            await store.write(cle, charge.donnees[cle]);
            ecrites += 1;
          }
          return resoudre({ ok: true, collections: ecrites });
        } catch (err) {
          return resoudre({ ok: false, erreur: err.message });
        }
      });
      // Fermer la boîte sans choisir ne lève aucun évènement fiable : la
      // promesse reste alors en attente, ce qui est sans conséquence ici.
      champ.click();
    });
  }

  // --- Synchronisation ---------------------------------------------------------------------
  //
  // Le jeton d'accès est gardé dans le stockage du site. Un navigateur n'a pas
  // d'équivalent du coffre de Windows : toute page de la même origine peut le
  // lire. C'est pourquoi l'écran de réglages demande un jeton à portée fine,
  // limité au seul dépôt de synchronisation.
  const CLE_JETON = 'polya-synchro-jeton';
  const racineApi = () => localStorage.getItem('polya-synchro-api') || 'https://api.github.com';
  const synchro = {
    async jetonPresent() { return !!localStorage.getItem(CLE_JETON); },
    async definirJeton(jeton) { localStorage.setItem(CLE_JETON, String(jeton || '').trim()); return true; },
    async oublierJeton() { localStorage.removeItem(CLE_JETON); return true; },
    async requete({ methode = 'GET', chemin, corps = null }) {
      const jeton = localStorage.getItem(CLE_JETON);
      if (!jeton) return { statut: 401, json: { message: 'aucun jeton enregistré' } };
      if (!/^\/(repos|user)(\/|$)/.test(String(chemin))) return { statut: 400, json: { message: 'chemin refusé' } };
      try {
        const reponse = await fetch(racineApi() + chemin, {
          method: methode,
          headers: {
            Accept: 'application/vnd.github+json',
            Authorization: `Bearer ${jeton}`,
            'X-GitHub-Api-Version': '2022-11-28',
            ...(corps ? { 'Content-Type': 'application/json' } : {}),
          },
          body: corps ? JSON.stringify(corps) : undefined,
          cache: 'no-store',
        });
        let json = null;
        try { json = await reponse.json(); } catch { json = null; }
        return { statut: reponse.status, json };
      } catch (err) {
        return { statut: 0, json: { message: `réseau injoignable (${err.message})` } };
      }
    },
  };

  // --- Ce qui n'existe pas ici -----------------------------------------------------------------

  const absent = (quoi) => async () => ({ ok: false, error: `${quoi} : seulement sur l'ordinateur`, erreur: `${quoi} : seulement sur l'ordinateur` });

  window.polya = {
    plateforme: 'web',
    store,
    fichiers,
    synchro,
    content: { load: contenu, reload: contenu },
    mathraining: {
      status: async () => ({ signedIn: false, account: null }),
      signIn: absent('La connexion à Mathraining'),
      signInInteractive: absent('La connexion à Mathraining'),
      signOut: async () => ({ ok: true }),
      sync: absent('La synchronisation Mathraining'),
      hasCredentials: async () => false,
      forgetCredentials: async () => true,
      openChapter: async (id) => { window.open(`https://www.mathraining.be/chapters/${encodeURIComponent(id)}`, '_blank', 'noopener'); },
      openUrl: async (url) => { if (String(url).startsWith('https://www.mathraining.be')) window.open(url, '_blank', 'noopener'); },
    },
    resources: {
      list: async () => [], pick: async () => [], add: async () => [], remove: async () => true,
      update: async () => true, open: async () => false, reveal: async () => false,
      openFolder: async () => false, pathForFile: () => null,
    },
    arbres: {
      lister: async () => [], creer: absent('La création d\'arbres'), ajouter: absent('La modification d\'arbres'),
      retirer: absent('La modification d\'arbres'), entete: absent('La modification d\'arbres'),
      supprimer: absent('La suppression d\'arbres'), importer: absent('L\'import d\'arbres'),
      exporter: absent('L\'export d\'arbres'),
    },
    classement: {
      nouvelleCle: async () => '', verifierAdresse: absent('Le classement'),
      inscrire: absent('Le classement'), publier: absent('Le classement'),
    },
    mfr: { disponible: async () => false, fichier: async () => { throw new Error('reconnaissance de formules : seulement sur l\'ordinateur'); } },
    mur: {
      async ecrireImage(nom, octets) {
        const fichier = `${Date.now().toString(36)}-${nomSur(nom)}`;
        await fichiers.ecrire(`mur/${fichier}`, octets);
        return fichier;
      },
      lireImage: (fichier) => fichiers.lire(`mur/${String(fichier).split('/').pop()}`),
      supprimerImage: (fichier) => fichiers.supprimer(`mur/${String(fichier).split('/').pop()}`),
    },
    carnet: { detacher: null },
    app: {
      async notify(titre, corps) {
        if (!('Notification' in window)) return false;
        if (Notification.permission === 'default') await Notification.requestPermission();
        if (Notification.permission !== 'granted') return false;
        new Notification(titre, { body: corps, icon: 'icones/icone-192.png' });
        return true;
      },
      setProgress: async () => {},
      paths: async () => ({}),
      createShortcuts: absent('Les raccourcis Windows'),
      exportData: exporter,
      importData: importer,
      renduPdf: async (charge) => imprimer(charge || {}),
      restart: async () => { location.reload(); },
      version: async () => {
        const c = await config();
        return { app: c.version, construction: c.construction, electron: null, chrome: null, node: null };
      },
      openExternal: async (url) => { window.open(String(url), '_blank', 'noopener'); },
    },
    on: () => () => {},
  };

  // Hors connexion : le service worker. Pas en développement local, où un cache
  // « d'abord le cache » servirait indéfiniment l'ancienne version du fichier
  // qu'on vient de modifier — sauf à le demander par `?sw=1`.
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
  if ('serviceWorker' in navigator && (!local || new URLSearchParams(location.search).has('sw'))) {
    window.addEventListener('load', () => { navigator.serviceWorker.register('sw.js').catch(() => {}); });
  }
})();
