// Synchronisation entre appareils, par un dépôt GitHub privé.
//
// Le dépôt sert de coffre : chaque collection de données y est un fichier
// (`donnees/<nom>.json`), les images du mur aussi (`fichiers/mur/<nom>`), et un
// manifeste (`polya-synchro.json`) dit quel appareil a écrit quoi, et quand.
// Une synchronisation compare trois états de chaque fichier :
//
//     ici            ce que cet appareil a maintenant
//     au dépôt       ce que le dépôt a maintenant
//     la base        ce qu'ils avaient tous les deux à la dernière synchro
//
// d'où il sort toujours l'un de ces cas :
//
//     ici = dépôt                  rien à faire
//     ici = base, dépôt ≠ base     l'autre appareil a travaillé → on reçoit
//     dépôt = base, ici ≠ base     on a travaillé ici            → on envoie
//     les trois diffèrent          conflit
//
// Un conflit ne se fusionne pas : la version la plus récente l'emporte, et
// l'autre est **mise de côté** sur cet appareil, jamais perdue. C'est un choix
// — fusionner deux journaux d'activité ou deux jeux de cartes ligne à ligne
// demanderait une règle par collection, et une fusion fausse est pire qu'un
// conflit signalé. En pratique on synchronise en ouvrant et en quittant, et les
// conflits restent l'exception.
//
// Tout part en **un seul commit** (API « Git Data » : blobs, arbre, commit,
// puis avance de la branche sans forcer). Si un autre appareil a poussé entre-
// temps, l'avance est refusée et l'on recommence depuis le nouvel état : deux
// synchronisations simultanées ne peuvent pas s'écraser.
//
// Ce module est pur : le réseau (`requete`), le stockage (`local`) et l'horloge
// lui sont passés. Il tourne tel quel dans la fenêtre de bureau, dans la
// version web et sous Node pour les tests.

export const MANIFESTE = 'polya-synchro.json';
export const PREFIXE_DONNEES = 'donnees/';
export const PREFIXE_FICHIERS = 'fichiers/';
// Collections qui ne quittent pas l'appareil : le secret du classement, les
// réglages de la machine, l'état de la synchronisation elle-même, et l'index
// des ressources — des chemins de fichiers qui n'existent qu'ici.
export const CLES_LOCALES = ['compte', 'settings', 'synchro', 'resources'];

export class ErreurSynchro extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.code = code;
    Object.assign(this, details);
  }
}

// --- Octets, base64, empreintes -----------------------------------------------------

const encodeur = new TextEncoder();
const decodeur = new TextDecoder();
export const octetsDeTexte = (texte) => encodeur.encode(texte);
export const texteDesOctets = (octets) => decodeur.decode(octets);

export function base64DesOctets(octets) {
  let binaire = '';
  // Par tranches : `String.fromCharCode(...octets)` déborde la pile au-delà de
  // quelques dizaines de milliers d'arguments.
  for (let i = 0; i < octets.length; i += 0x8000) binaire += String.fromCharCode.apply(null, octets.subarray(i, i + 0x8000));
  return btoa(binaire);
}

export function octetsDeBase64(base64) {
  const binaire = atob(String(base64).replace(/\s+/g, ''));
  const octets = new Uint8Array(binaire.length);
  for (let i = 0; i < binaire.length; i += 1) octets[i] = binaire.charCodeAt(i);
  return octets;
}

// SHA-1 en JavaScript. `crypto.subtle` ferait la même chose plus vite, mais il
// n'existe que dans un « contexte sécurisé » : une version web ouverte par
// l'adresse d'une machine du réseau local (http://192.168.…) ne l'a pas, et la
// synchronisation y serait impossible. Les volumes en jeu — quelques mégaoctets
// au plus — ne justifient pas deux chemins de code.
function sha1(octets) {
  const longueur = octets.length;
  const mots = new Uint32Array(((longueur + 8) >> 6) * 16 + 16);
  for (let i = 0; i < longueur; i += 1) mots[i >> 2] |= octets[i] << (24 - (i % 4) * 8);
  mots[longueur >> 2] |= 0x80 << (24 - (longueur % 4) * 8);
  // Longueur en bits, sur 64 bits : la partie haute compte au-delà de 512 Mo.
  mots[mots.length - 2] = Math.floor(longueur / 0x20000000);
  mots[mots.length - 1] = (longueur << 3) >>> 0;
  let [h0, h1, h2, h3, h4] = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0];
  const w = new Uint32Array(80);
  for (let bloc = 0; bloc < mots.length; bloc += 16) {
    for (let t = 0; t < 16; t += 1) w[t] = mots[bloc + t];
    for (let t = 16; t < 80; t += 1) {
      const x = w[t - 3] ^ w[t - 8] ^ w[t - 14] ^ w[t - 16];
      w[t] = (x << 1) | (x >>> 31);
    }
    let [a, b, c, d, e] = [h0, h1, h2, h3, h4];
    for (let t = 0; t < 80; t += 1) {
      let f;
      let k;
      if (t < 20) { f = (b & c) | (~b & d); k = 0x5a827999; }
      else if (t < 40) { f = b ^ c ^ d; k = 0x6ed9eba1; }
      else if (t < 60) { f = (b & c) | (b & d) | (c & d); k = 0x8f1bbcdc; }
      else { f = b ^ c ^ d; k = 0xca62c1d6; }
      const temp = (((a << 5) | (a >>> 27)) + f + e + k + w[t]) >>> 0;
      e = d; d = c; c = ((b << 30) | (b >>> 2)) >>> 0; b = a; a = temp;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0; h4 = (h4 + e) >>> 0;
  }
  return [h0, h1, h2, h3, h4].map((h) => h.toString(16).padStart(8, '0')).join('');
}

/**
 * L'empreinte qu'a ce contenu **dans git** : SHA-1 de « blob <taille>\0 » suivi
 * des octets. La calculer ici permet de comparer un fichier local à celui du
 * dépôt sans le télécharger — l'arbre du dépôt donne déjà les empreintes.
 */
export function empreinte(octets) {
  const entete = octetsDeTexte(`blob ${octets.length}\0`);
  const tout = new Uint8Array(entete.length + octets.length);
  tout.set(entete, 0);
  tout.set(octets, entete.length);
  return sha1(tout);
}

// --- Le dépôt ---------------------------------------------------------------------------

const DEPOT_VALIDE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

/** Accepte « proprietaire/depot » ou l'adresse complète collée depuis le navigateur. */
export function normaliserDepot(saisie) {
  const propre = String(saisie || '').trim()
    .replace(/^https?:\/\/github\.com\//i, '')
    .replace(/\.git$/i, '')
    .replace(/\/+$/, '');
  return DEPOT_VALIDE.test(propre) ? propre : null;
}

function verifier(reponse, contexte) {
  const { statut, json } = reponse || { statut: 0, json: null };
  if (statut >= 200 && statut < 300) return json;
  const detail = json?.message ? ` — ${json.message}` : '';
  if (statut === 0) throw new ErreurSynchro('reseau', `GitHub est injoignable : pas de connexion${detail}.`);
  if (statut === 401) throw new ErreurSynchro('jeton', 'GitHub refuse le jeton : il est absent, invalide ou expiré.');
  if (statut === 403) {
    throw new ErreurSynchro('droits', /rate limit/i.test(json?.message || '')
      ? 'Limite de requêtes GitHub atteinte : réessaie dans quelques minutes.'
      : 'Le jeton n\'a pas le droit d\'écrire dans ce dépôt — il lui faut « Contents : Read and write ».');
  }
  if (statut === 404) throw new ErreurSynchro('depot', 'Dépôt introuvable : vérifie son nom, et que le jeton y donne accès.');
  throw new ErreurSynchro('erreur', `${contexte} : GitHub a répondu ${statut}${detail}.`);
}

function client(requete, depot) {
  const base = `/repos/${depot}`;
  const appel = (methode, chemin, corps = null) => requete({ methode, chemin: base + chemin, corps });
  return {
    async informations() {
      const d = verifier(await appel('GET', ''), 'Lecture du dépôt');
      return { prive: !!d.private, branche: d.default_branch || 'main', ecriture: d.permissions ? !!d.permissions.push : true };
    },

    /** Commit de tête, arbre et empreinte de chaque fichier ; `{ vide: true }` pour un dépôt neuf. */
    async etat(branche) {
      const ref = await appel('GET', `/git/ref/heads/${branche}`);
      // Un dépôt sans aucun commit répond 409 (« Git Repository is empty »),
      // une branche absente 404 : dans les deux cas il n'y a rien à lire.
      if (ref.statut === 409 || ref.statut === 404) return { vide: true };
      const commit = verifier(ref, 'Lecture de la branche').object.sha;
      const arbre = verifier(await appel('GET', `/git/commits/${commit}`), 'Lecture du commit').tree.sha;
      const contenu = verifier(await appel('GET', `/git/trees/${arbre}?recursive=1`), 'Lecture de l\'arbre');
      if (contenu.truncated) throw new ErreurSynchro('erreur', 'Le dépôt contient trop de fichiers pour être lu en une fois.');
      const fichiers = new Map();
      for (const entree of contenu.tree || []) if (entree.type === 'blob') fichiers.set(entree.path, entree.sha);
      return { commit, arbre, fichiers };
    },

    /** Premier commit d'un dépôt vide : l'API « Git Data » ne sait pas en créer un. */
    async initialiser() {
      const texte = '# Données Polya\n\nCe dépôt est tenu par la synchronisation de Polya. Ne pas le modifier à la main :\n'
        + 'un fichier changé ici serait pris pour le travail d\'un autre appareil.\n';
      verifier(await appel('PUT', '/contents/LISEZ-MOI.md', {
        message: 'Initialisation du dépôt de synchronisation Polya',
        content: base64DesOctets(octetsDeTexte(texte)),
      }), 'Initialisation du dépôt');
    },

    async lireBlob(sha) {
      const blob = verifier(await appel('GET', `/git/blobs/${sha}`), 'Lecture d\'un fichier');
      return blob.encoding === 'base64' ? octetsDeBase64(blob.content) : octetsDeTexte(blob.content);
    },

    async creerBlob(octets) {
      return verifier(await appel('POST', '/git/blobs', { content: base64DesOctets(octets), encoding: 'base64' }), 'Envoi d\'un fichier').sha;
    },

    async creerArbre(baseArbre, entrees) {
      return verifier(await appel('POST', '/git/trees', { base_tree: baseArbre, tree: entrees }), 'Écriture de l\'arbre').sha;
    },

    async creerCommit(message, arbre, parent) {
      return verifier(await appel('POST', '/git/commits', { message, tree: arbre, parents: [parent] }), 'Écriture du commit').sha;
    },

    /** Avance la branche **sans forcer**. `false` si un autre appareil a poussé entre-temps. */
    async avancer(branche, commit) {
      const r = await appel('PATCH', `/git/refs/heads/${branche}`, { sha: commit, force: false });
      if (r.statut === 422 || r.statut === 409) return false;
      verifier(r, 'Avance de la branche');
      return true;
    },
  };
}

// --- Décision, fichier par fichier ----------------------------------------------------------

/**
 * Ce qu'il faut faire d'un fichier, d'après ses trois empreintes (`null` =
 * absent). Pur et sans effet : c'est le cœur de la synchronisation, et c'est
 * ce que les tests vérifient cas par cas.
 *
 * `fichier` distingue les fichiers binaires, qui peuvent être supprimés, des
 * collections, qui ne le sont jamais : une collection absente du dépôt est une
 * collection qu'on n'y a pas encore envoyée.
 */
export function decider({ ici, depot, base, fichier = false }) {
  if (ici === depot) return 'rien';
  if (ici === null && depot === null) return 'rien';
  if (ici === base) {
    if (depot === null) return fichier ? 'supprimer-ici' : 'envoyer';
    return 'recevoir';
  }
  if (depot === base) {
    if (ici === null) return fichier ? 'supprimer-depot' : 'recevoir';
    return 'envoyer';
  }
  // Les deux côtés ont bougé depuis la base (ou il n'y a jamais eu de base).
  if (ici === null) return 'recevoir';
  if (depot === null) return 'envoyer';
  return 'conflit';
}

/** Le gagnant d'un conflit : la version la plus récente ; à égalité, celle du dépôt. */
export function arbitrer({ majIci, majDepot, premier = null }) {
  if (premier === 'recevoir') return 'depot';
  if (premier === 'envoyer') return 'ici';
  return String(majIci || '') > String(majDepot || '') ? 'ici' : 'depot';
}

const estSuivi = (chemin) => chemin.startsWith(PREFIXE_DONNEES) || chemin.startsWith(PREFIXE_FICHIERS);

// --- La synchronisation ------------------------------------------------------------------------

/**
 * @param {object} o
 * @param {(demande) => Promise<{statut, json}>} o.requete  appel à l'API GitHub
 * @param {string} o.depot      « proprietaire/depot »
 * @param {object} o.local      { lister, lire, ecrire, supprimer, conserver }
 * @param {object} o.bases      empreintes de la dernière synchro, par chemin
 * @param {string} o.appareil   nom de cet appareil, écrit dans le manifeste
 * @param {'recevoir'|'envoyer'|null} o.premier  qui fait foi au tout premier échange
 * @returns {Promise<object>}   le bilan, dont les nouvelles `bases` à conserver
 */
export async function synchroniser({
  requete, depot, local, bases = {}, appareil = 'appareil', premier = null,
  maintenant = () => new Date().toISOString(),
}) {
  const nom = normaliserDepot(depot);
  if (!nom) throw new ErreurSynchro('depot', 'Nom de dépôt invalide : il s\'écrit « proprietaire/depot ».');
  const github = client(requete, nom);

  const infos = await github.informations();
  // Des données personnelles dans un dépôt public seraient lisibles par tous :
  // on refuse, plutôt que d'avertir après coup.
  if (!infos.prive) {
    throw new ErreurSynchro('public', 'Ce dépôt est public : tes données y seraient lisibles par tout le monde. Passe-le en privé (Settings → General → Danger Zone) ou choisis-en un autre.');
  }
  if (!infos.ecriture) throw new ErreurSynchro('droits', 'Le jeton n\'a pas le droit d\'écrire dans ce dépôt.');

  const bilan = { envoyes: [], recus: [], supprimesIci: [], supprimesDepot: [], conflits: [] };
  const suite = { ...bases };

  for (let tentative = 0; tentative < 4; tentative += 1) {
    let distant = await github.etat(infos.branche);
    if (distant.vide) {
      await github.initialiser();
      distant = await github.etat(infos.branche);
      if (distant.vide) throw new ErreurSynchro('erreur', 'Le dépôt est resté vide après son initialisation.');
    }

    let manifeste = { format: 1, cles: {} };
    if (distant.fichiers.has(MANIFESTE)) {
      try {
        const lu = JSON.parse(texteDesOctets(await github.lireBlob(distant.fichiers.get(MANIFESTE))));
        if (lu && typeof lu.cles === 'object') manifeste = { format: 1, ...lu, cles: { ...lu.cles } };
      } catch { /* manifeste illisible : on repart d'un manifeste vide, les empreintes font foi */ }
    }

    const locaux = new Map((await local.lister()).filter((f) => estSuivi(f.chemin)).map((f) => [f.chemin, f]));
    const chemins = new Set([...locaux.keys(), ...[...distant.fichiers.keys()].filter(estSuivi)]);

    // Première passe : lire ce qui est ici, et décider.
    const plan = [];
    for (const chemin of [...chemins].sort()) {
      const octets = locaux.has(chemin) ? await local.lire(chemin) : null;
      const ici = octets ? empreinte(octets) : null;
      const auDepot = distant.fichiers.get(chemin) ?? null;
      const base = suite[chemin] ?? null;
      const action = decider({ ici, depot: auDepot, base, fichier: chemin.startsWith(PREFIXE_FICHIERS) });
      plan.push({ chemin, octets, ici, auDepot, action });
    }

    // Tout premier échange de cet appareil avec un dépôt déjà rempli : chaque
    // collection présente des deux côtés est un conflit, et les dates ne
    // veulent rien dire — un profil créé il y a une minute sur un téléphone
    // neuf est « plus récent » que des mois de travail. On demande donc qui
    // fait foi, une fois, au lieu de trancher sur l'horloge.
    const sansBase = Object.keys(bases).length === 0;
    const conflitsInitiaux = plan.filter((p) => p.action === 'conflit');
    if (sansBase && conflitsInitiaux.length && !premier) {
      throw new ErreurSynchro('premier', 'Ce dépôt contient déjà des données, et cet appareil aussi.', {
        distant: { appareil: manifeste.appareil || null, date: manifeste.date || null, collections: Object.keys(manifeste.cles).length },
        conflits: conflitsInitiaux.map((p) => p.chemin),
      });
    }

    const aEnvoyer = [];
    const aRetirer = [];
    for (const p of plan) {
      if (p.action === 'rien') { if (p.ici) suite[p.chemin] = p.ici; else delete suite[p.chemin]; continue; }

      let action = p.action;
      if (action === 'conflit') {
        const gagnant = arbitrer({
          majIci: locaux.get(p.chemin)?.maj, majDepot: manifeste.cles[p.chemin]?.maj,
          premier: sansBase ? premier : null,
        });
        if (!bilan.conflits.some((c) => c.chemin === p.chemin)) bilan.conflits.push({ chemin: p.chemin, gagnant });
        if (gagnant === 'depot') {
          // La version d'ici va céder la place : elle est mise de côté d'abord.
          await local.conserver(p.chemin, p.octets, 'conflit');
          action = 'recevoir';
        } else {
          // La version du dépôt reste dans son historique git : rien n'est perdu.
          action = 'envoyer';
        }
      }

      if (action === 'recevoir') {
        await local.ecrire(p.chemin, await github.lireBlob(p.auDepot));
        suite[p.chemin] = p.auDepot;
        if (!bilan.recus.includes(p.chemin)) bilan.recus.push(p.chemin);
      } else if (action === 'supprimer-ici') {
        await local.supprimer(p.chemin);
        delete suite[p.chemin];
        if (!bilan.supprimesIci.includes(p.chemin)) bilan.supprimesIci.push(p.chemin);
      } else if (action === 'envoyer') {
        aEnvoyer.push(p);
      } else if (action === 'supprimer-depot') {
        aRetirer.push(p);
      }
    }

    if (!aEnvoyer.length && !aRetirer.length) {
      return { ok: true, ...bilan, bases: suite, commit: distant.commit, date: maintenant() };
    }

    // Seconde passe : un seul commit pour tout ce qui part.
    const entrees = [];
    for (const p of aEnvoyer) {
      const sha = await github.creerBlob(p.octets);
      entrees.push({ path: p.chemin, mode: '100644', type: 'blob', sha });
      manifeste.cles[p.chemin] = { maj: locaux.get(p.chemin)?.maj || maintenant(), appareil };
    }
    for (const p of aRetirer) {
      entrees.push({ path: p.chemin, mode: '100644', type: 'blob', sha: null });
      delete manifeste.cles[p.chemin];
    }
    manifeste.appareil = appareil;
    manifeste.date = maintenant();
    const shaManifeste = await github.creerBlob(octetsDeTexte(JSON.stringify(manifeste, null, 2)));
    entrees.push({ path: MANIFESTE, mode: '100644', type: 'blob', sha: shaManifeste });

    const arbre = await github.creerArbre(distant.arbre, entrees);
    const n = aEnvoyer.length + aRetirer.length;
    const commit = await github.creerCommit(`Synchro depuis ${appareil} — ${n} fichier(s)`, arbre, distant.commit);
    if (!await github.avancer(infos.branche, commit)) continue; // un autre appareil a poussé : on reprend

    for (const p of aEnvoyer) { suite[p.chemin] = p.ici; if (!bilan.envoyes.includes(p.chemin)) bilan.envoyes.push(p.chemin); }
    for (const p of aRetirer) { delete suite[p.chemin]; if (!bilan.supprimesDepot.includes(p.chemin)) bilan.supprimesDepot.push(p.chemin); }
    return { ok: true, ...bilan, bases: suite, commit, date: maintenant() };
  }

  throw new ErreurSynchro('concurrence', 'Un autre appareil synchronise en même temps : réessaie dans un instant.', { bases: suite });
}

// --- Ce que l'appareil expose à la synchronisation ----------------------------------------------

/**
 * Présente les données de l'appareil sous la forme de fichiers que
 * `synchroniser` attend. Pur, lui aussi : on lui passe les données, la façon
 * de les écrire, et l'accès aux fichiers binaires.
 *
 * @param {object} o
 * @param {object} o.donnees      les collections en mémoire (`S.data`)
 * @param {string[]} o.cles       toutes les collections connues
 * @param {object} o.dates        date de dernière écriture de chacune — une
 *                                collection sans date n'a jamais été écrite ici,
 *                                donc n'existe pas encore pour la synchronisation
 * @param {(cle, valeur) => Promise} o.ecrire
 * @param {object|null} o.fichiers  { lister, lire, ecrire, supprimer } ou null
 * @param {(nom, octets) => Promise} o.conserver  met de côté la version perdante d'un conflit
 */
export function adaptateurLocal({ donnees, cles, dates, ecrire, fichiers = null, conserver = async () => {} }) {
  const suivies = cles.filter((cle) => !CLES_LOCALES.includes(cle));
  const cleDe = (chemin) => chemin.slice(PREFIXE_DONNEES.length).replace(/\.json$/, '');
  return {
    async lister() {
      const out = suivies.filter((cle) => dates[cle]).map((cle) => ({ chemin: `${PREFIXE_DONNEES}${cle}.json`, maj: dates[cle] }));
      // Seules les images du mur voyagent : le reste du magasin de fichiers
      // (les versions mises de côté lors d'un conflit) reste sur l'appareil.
      for (const f of fichiers ? await fichiers.lister() : []) {
        if (f.chemin.startsWith('mur/')) out.push({ chemin: PREFIXE_FICHIERS + f.chemin, maj: f.maj });
      }
      return out;
    },
    async lire(chemin) {
      if (chemin.startsWith(PREFIXE_DONNEES)) return octetsDeTexte(JSON.stringify(donnees[cleDe(chemin)], null, 2));
      return new Uint8Array(await fichiers.lire(chemin.slice(PREFIXE_FICHIERS.length)));
    },
    async ecrire(chemin, octets) {
      if (!chemin.startsWith(PREFIXE_DONNEES)) {
        if (fichiers) await fichiers.ecrire(chemin.slice(PREFIXE_FICHIERS.length), octets);
        return;
      }
      const cle = cleDe(chemin);
      // Une collection que cette version de l'application ne connaît pas — elle
      // vient d'un appareil plus récent — est laissée au dépôt, sans y toucher.
      if (!suivies.includes(cle)) return;
      let valeur;
      try { valeur = JSON.parse(texteDesOctets(octets)); } catch {
        throw new ErreurSynchro('erreur', `Le fichier « ${chemin} » du dépôt n'est pas lisible : il a été modifié à la main ?`);
      }
      donnees[cle] = valeur;
      await ecrire(cle, valeur);
    },
    async supprimer(chemin) {
      if (fichiers && chemin.startsWith(PREFIXE_FICHIERS)) await fichiers.supprimer(chemin.slice(PREFIXE_FICHIERS.length));
    },
    async conserver(chemin, octets) {
      await conserver(chemin.replace(/^[a-z]+\//, '').replace(/\//g, '-'), octets);
    },
  };
}

/** Vérifie le dépôt et le jeton sans rien échanger. */
export async function verifierAcces({ requete, depot }) {
  const nom = normaliserDepot(depot);
  if (!nom) throw new ErreurSynchro('depot', 'Nom de dépôt invalide : il s\'écrit « proprietaire/depot ».');
  const infos = await client(requete, nom).informations();
  return { depot: nom, ...infos };
}
