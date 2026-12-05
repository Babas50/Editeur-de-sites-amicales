// Éditeur de sites d'amicales de locataires (version web installable)
// Publication sur GitHub Pages par l'API GitHub (reprise de la version Windows).
(() => {
  const API = 'https://api.github.com';

  class ErreurGitHub extends Error {
    constructor(code, message) {
      super(message);
      this.code = code;
    }
  }

  // Corrige les erreurs de saisie courantes : adresse complète collée à la place du nom, « .git » à la fin,
  // « utilisateur/dépôt » dans un seul champ, adresse du site github.io, « Bearer » devant le jeton…
  function nettoyerSaisie(proprietaire, depot, jeton = '', branche = 'main') {
    let o = (proprietaire || '').trim().replace(/^\/+|\/+$/g, '').replace(/^@+/, '');
    let r = (depot || '').trim().replace(/^\/+|\/+$/g, '');
    let trouve = false;
    for (const champ of [r, o]) {
      let m = /github\.com[/:]+([^/\s]+)\/([^/\s#?]+)/i.exec(champ);
      if (m) { o = m[1]; r = m[2]; trouve = true; break; }
      m = /([A-Za-z0-9-]+)\.github\.io(?:\/([^/\s#?]+))?/i.exec(champ);
      if (m) { o = m[1]; r = m[2] || `${m[1]}.github.io`; trouve = true; break; }
    }
    if (!trouve) {
      o = o.replace(/^https?:\/\/(www\.)?github\.com\//i, '').replace(/^\/+|\/+$/g, '');
      if (r.includes('/')) {
        const i = r.indexOf('/');
        const o2 = r.slice(0, i);
        r = r.slice(i + 1);
        o = o || o2;
      }
    }
    if (r.toLowerCase().endsWith('.git')) r = r.slice(0, -4);
    let j = (jeton || '').trim().replace(/^(bearer|token)\s+/i, '').trim().replace(/^["']+|["']+$/g, '');
    j = j.replace(/\s+/g, '');
    return { o: o.trim(), r: r.trim().replace(/ /g, '-'), jeton: j, b: (branche || 'main').trim() || 'main' };
  }

  // Empreinte SHA-1 telle que Git la calcule pour un fichier
  async function shaBlobGit(octets) {
    const entete = new TextEncoder().encode(`blob ${octets.byteLength}\0`);
    const tout = new Uint8Array(entete.length + octets.byteLength);
    tout.set(entete, 0);
    tout.set(octets, entete.length);
    const h = await crypto.subtle.digest('SHA-1', tout);
    return [...new Uint8Array(h)].map((x) => x.toString(16).padStart(2, '0')).join('');
  }

  function enBase64(octets) {
    let s = '';
    for (let i = 0; i < octets.length; i += 0x8000) s += String.fromCharCode.apply(null, octets.subarray(i, i + 0x8000));
    return btoa(s);
  }

  class GitHub {
    constructor(proprietaire, depot, jeton, branche = 'main') {
      const n = nettoyerSaisie(proprietaire, depot, jeton, branche);
      this.o = n.o;
      this.r = n.r;
      this.jeton = n.jeton;
      this.b = n.b;
      this.scopes = null;
    }

    get urlSite() {
      if (this.r.toLowerCase() === `${this.o}.github.io`.toLowerCase()) return `https://${this.r.toLowerCase()}/`;
      return `https://${this.o.toLowerCase()}.github.io/${this.r}/`;
    }

    get chemin() { return `/repos/${this.o}/${this.r}`; }

    async req(methode, chemin, corps, { brut = false } = {}) {
      const headers = { Accept: brut ? 'application/vnd.github.raw+json' : 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' };
      if (this.jeton) headers.Authorization = 'Bearer ' + this.jeton;
      if (corps !== undefined) headers['Content-Type'] = 'application/json';
      let rep;
      try {
        rep = await fetch(chemin.startsWith('http') ? chemin : API + chemin, {
          method: methode, headers, body: corps !== undefined ? JSON.stringify(corps) : undefined, cache: 'no-store',
        });
      } catch (e) {
        throw new ErreurGitHub(0, 'Connexion impossible : ' + e.message);
      }
      const s = rep.headers.get('x-oauth-scopes');
      this.scopes = s === null ? null : s.split(',').map((x) => x.trim()).filter(Boolean);
      if (!rep.ok) {
        let msg = '';
        try { msg = (await rep.json()).message || ''; } catch { /* corps vide */ }
        throw new ErreurGitHub(rep.status, msg || rep.statusText);
      }
      if (brut) return new Uint8Array(await rep.arrayBuffer());
      const t = await rep.text();
      return t ? JSON.parse(t) : {};
    }

    static message(err) {
      const code = err.code ?? 0;
      if (code === 401) return 'Jeton GitHub refusé (401). Vérifiez qu’il est correct et non expiré.';
      if (code === 403) return 'Accès refusé (403) : le jeton n’a pas les droits nécessaires (Contents : Read and write).\n' + err.message;
      if (code === 404) return 'Dépôt introuvable (404). Vérifiez le nom d’utilisateur, le nom du dépôt et les droits du jeton.';
      if (code === 0) return err.message + '\nVérifiez la connexion Internet.';
      return `Erreur GitHub ${code} : ${err.message}`;
    }

    // Cherche la cause d'un échec de connexion et renvoie une explication en français
    async diagnostiquer() {
      const lignes = [];
      const anonyme = new GitHub(this.o, this.r, '', this.b);
      let login = '';
      try {
        login = (await this.req('GET', '/user')).login || '';
      } catch (e) {
        if (e.code === 401) {
          return 'Le jeton est refusé par GitHub : il est invalide, expiré, supprimé ou mal copié.\n\n'
            + 'Créez un nouveau jeton (bouton « Créer un jeton sur GitHub… »), copiez-le en entier et collez-le dans le champ « Jeton d’accès ».';
        }
        if (e.code === 0) return GitHub.message(e);
      }
      const portees = this.scopes;
      if (login && login.toLowerCase() !== this.o.toLowerCase()) {
        lignes.push(`• Le jeton appartient au compte GitHub « ${login} », mais le nom d’utilisateur saisi est « ${this.o} ».`);
      }
      if (portees !== null && !portees.some((p) => p === 'repo' || p === 'public_repo')) {
        lignes.push('• Le jeton (classique) n’a pas la case « repo » cochée : il ne peut rien publier. Créez un nouveau jeton en cochant « repo ».');
      }
      let compteExiste = true;
      try { await anonyme.req('GET', `/users/${this.o}`); } catch (e) { if (e.code === 404) compteExiste = false; }
      let depotPublic = false;
      if (compteExiste) {
        try { await anonyme.req('GET', anonyme.chemin); depotPublic = true; } catch { depotPublic = false; }
      }
      if (!compteExiste) {
        lignes.push(`• Le compte GitHub « ${this.o} » n’existe pas. Indiquez votre nom d’utilisateur GitHub exact `
          + `(visible en haut à droite sur github.com, menu de votre photo)${login ? `. D’après le jeton, c’est « ${login} »` : ''}.`);
      } else if (depotPublic) {
        if (portees === null) {
          lignes.push(`• Le dépôt « ${this.o}/${this.r} » existe bien, mais le jeton n’y a pas accès.\n`
            + '  Sur GitHub, modifiez le jeton : « Repository access », « Only select repositories », sélectionnez ce dépôt '
            + '(un dépôt créé APRÈS le jeton n’y est pas inclus automatiquement), puis « Repository permissions » : '
            + 'Contents = Read and write, Pages = Read and write. Enregistrez (« Update »).');
        } else if (!lignes.length) {
          lignes.push(`• Le dépôt « ${this.o}/${this.r} » existe bien, mais ce jeton ne peut pas y écrire.`);
        }
      } else {
        lignes.push(`• Aucun dépôt public nommé « ${this.r} » n’existe sur le compte « ${this.o} ».`);
        let noms = [];
        try { noms = (await anonyme.req('GET', `/users/${this.o}/repos?per_page=100&sort=updated`)).map((d) => d.name); } catch { /* ignoré */ }
        lignes.push(noms.length ? '  Dépôts publics de ce compte : ' + noms.slice(0, 15).join(', ') : '  Ce compte n’a encore aucun dépôt public.');
        lignes.push('  Vérifiez l’orthographe exacte du nom du dépôt, et qu’il est bien « Public » (dans le dépôt : Settings, General, tout en bas « Change visibility »).');
      }
      if (!lignes.length) lignes.push('• Cause non identifiée. Vérifiez le nom d’utilisateur, le nom du dépôt et les droits du jeton.');
      return `Connexion impossible au dépôt « ${this.o}/${this.r} ».\n\n` + lignes.join('\n');
    }

    async tester() {
      const info = await this.req('GET', this.chemin);
      const portees = this.scopes;
      if (portees !== null && !portees.some((p) => p === 'repo' || p === 'public_repo')) {
        throw new ErreurGitHub(403, 'Le jeton classique n’a pas la case « repo » cochée : créez un nouveau jeton en cochant « repo ».');
      }
      if (info.permissions && !info.permissions.push) throw new ErreurGitHub(403, 'Le jeton ne permet pas d’écrire dans ce dépôt.');
      return info;
    }

    async ref() {
      try {
        return (await this.req('GET', `${this.chemin}/git/ref/heads/${this.b}`)).object.sha;
      } catch (e) {
        if (e.code === 404 || e.code === 409) return null;
        throw e;
      }
    }

    // Un dépôt vide n'accepte pas l'API Git : on y crée un premier fichier
    async initialiserDepot() {
      const contenu = enBase64(new TextEncoder().encode("Site d'une amicale de locataires (Éditeur de sites d'amicales de locataires)\n"));
      await this.req('PUT', `${this.chemin}/contents/README.md`, { message: 'Initialisation', content: contenu, branch: this.b });
    }

    // Remplace tout le contenu de la branche par `fichiers` ([[chemin, Blob]]) en un seul commit.
    // Seuls les fichiers modifiés sont envoyés.
    async publier(fichiers, message, progression = () => {}) {
      progression('Connexion à GitHub…', 2);
      await this.tester();
      let parent = await this.ref();
      if (parent === null) {
        progression('Initialisation du dépôt…', 4);
        try { await this.initialiserDepot(); } catch (e) { if (e.code !== 422) throw e; }
        parent = await this.ref();
        if (parent === null) throw new ErreurGitHub(404, `Branche « ${this.b} » introuvable.`);
      }
      const commit = await this.req('GET', `${this.chemin}/git/commits/${parent}`);
      const arbre = await this.req('GET', `${this.chemin}/git/trees/${commit.tree.sha}?recursive=1`);
      const distants = new Map((arbre.tree || []).filter((e) => e.type === 'blob').map((e) => [e.path, e.sha]));

      progression('Comparaison avec le site en ligne…', 5);
      const entrees = [];
      const aEnvoyer = [];
      for (const [rel, blob] of fichiers) {
        const octets = new Uint8Array(await blob.arrayBuffer());
        const sha = await shaBlobGit(octets);
        entrees.push({ path: rel, mode: '100644', type: 'blob', sha });
        if (distants.get(rel) !== sha) aEnvoyer.push([rel, octets]);
      }
      const total = Math.max(aEnvoyer.length, 1);
      for (let i = 0; i < aEnvoyer.length; i++) {
        const [rel, octets] = aEnvoyer[i];
        progression(`Envoi ${i + 1}/${aEnvoyer.length} : ${rel}`, 5 + (80 * (i + 1)) / total);
        await this.req('POST', `${this.chemin}/git/blobs`, { content: enBase64(octets), encoding: 'base64' });
      }
      const nouveaux = new Set(fichiers.map(([r]) => r));
      const supprimes = [...distants.keys()].filter((p) => !nouveaux.has(p));
      if (!aEnvoyer.length && !supprimes.length && distants.size === nouveaux.size) {
        progression('Le site en ligne est déjà à jour.', 100);
        return { inchange: true, envoyes: 0, supprimes: 0 };
      }
      progression('Création de la nouvelle version…', 88);
      const arbreNeuf = await this.req('POST', `${this.chemin}/git/trees`, { tree: entrees });
      const nouveau = await this.req('POST', `${this.chemin}/git/commits`, { message, tree: arbreNeuf.sha, parents: [parent] });
      progression('Mise en ligne…', 94);
      await this.req('PATCH', `${this.chemin}/git/refs/heads/${this.b}`, { sha: nouveau.sha });
      await this.activerPages();
      progression('Publication terminée.', 100);
      return { inchange: false, envoyes: aEnvoyer.length, supprimes: supprimes.length };
    }

    // Active GitHub Pages sur la branche si ce n'est pas déjà fait (ignore les erreurs de droits)
    async activerPages() {
      try {
        await this.req('GET', `${this.chemin}/pages`);
        return true;
      } catch (e) {
        if (e.code !== 404) return false;
      }
      try {
        await this.req('POST', `${this.chemin}/pages`, { source: { branch: this.b, path: '/' } });
        return true;
      } catch {
        return false;
      }
    }

    // Télécharge tous les fichiers du site en ligne. Renvoie [[chemin, Blob]] (sans le README.md)
    async telechargerSite(progression = () => {}) {
      progression('Lecture du dépôt…', 5);
      const parent = await this.ref();
      if (parent === null) throw new ErreurGitHub(404, `Le dépôt est vide ou la branche « ${this.b} » n’existe pas.`);
      const commit = await this.req('GET', `${this.chemin}/git/commits/${parent}`);
      const arbre = await this.req('GET', `${this.chemin}/git/trees/${commit.tree.sha}?recursive=1`);
      const blobs = (arbre.tree || []).filter((e) => e.type === 'blob' && e.path !== 'README.md');
      if (!blobs.some((e) => e.path === 'index.html')) throw new Error('Le dépôt GitHub ne contient pas encore de site (index.html absent).');
      const out = [];
      let fait = 0;
      const file = blobs.slice();
      const travailleur = async () => {
        while (file.length) {
          const e = file.shift();
          const octets = await this.req('GET', `${this.chemin}/git/blobs/${e.sha}`, undefined, { brut: true });
          out.push([e.path, new Blob([octets], { type: window.api.typeDe(e.path) })]);
          fait++;
          progression(`Téléchargement ${fait}/${blobs.length} : ${e.path}`, 5 + (85 * fait) / blobs.length);
        }
      };
      await Promise.all(Array.from({ length: 6 }, travailleur));
      return out;
    }
  }

  window.GitHubSite = { GitHub, ErreurGitHub, nettoyerSaisie };
})();
