// Éditeur de sites d'amicales de locataires (version web installable)
// Stockage, fichiers du site, sauvegardes .zip, conversion des PDF en images.
//
// Deux modes de stockage, comme l'appli « La Gazette de l'Amicale » :
//  - « dossier » : un dossier du disque choisi une fois (ex. un dossier kDrive synchronisé).
//    Même organisation que la version Windows : site/ (le site web) et sauvegardes/ (les .zip).
//  - « navigateur » : les fichiers restent dans ce navigateur (IndexedDB), sur cet appareil.
(() => {
  const DB_NAME = 'editeur-sites-amicales';
  const NB_SAUVEGARDES_MAX = 20;
  const FICHIERS_IGNORES = new Set(['Thumbs.db', 'desktop.ini', '.DS_Store']);

  // ---------- IndexedDB (réglages de l'appli, fichiers du mode navigateur) ----------
  let dbPromise = null;
  function db() {
    if (!dbPromise) {
      dbPromise = new Promise((resolve, reject) => {
        const r = indexedDB.open(DB_NAME, 1);
        r.onupgradeneeded = () => {
          r.result.createObjectStore('kv');
          r.result.createObjectStore('fichiers');
        };
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
      });
    }
    return dbPromise;
  }
  async function idb(storeName, mode, fn) {
    const d = await db();
    return new Promise((resolve, reject) => {
      const tx = d.transaction(storeName, mode);
      const req = fn(tx.objectStore(storeName));
      tx.oncomplete = () => resolve(req && req.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  }
  const kvGet = (k) => idb('kv', 'readonly', (s) => s.get(k));
  const kvSet = (k, v) => idb('kv', 'readwrite', (s) => s.put(v, k));
  const kvDel = (k) => idb('kv', 'readwrite', (s) => s.delete(k));

  const enBlob = (c) => (c instanceof Blob ? c : new Blob([c]));
  const parties = (p) => p.split('/').filter(Boolean);

  // ---------- Backends : read / write / remove / list / removeTree, chemins « site/data/content.json » ----------
  const dossierPossible = typeof window.showDirectoryPicker === 'function';

  function folderBackend(racine) {
    async function dir(segments, create) {
      let d = racine;
      for (const s of segments) d = await d.getDirectoryHandle(s, { create });
      return d;
    }
    async function fileHandle(path, create) {
      const p = parties(path);
      const nom = p.pop();
      return (await dir(p, create)).getFileHandle(nom, { create });
    }
    async function walk(d, prefixe, out) {
      for await (const [nom, h] of d.entries()) {
        if (h.kind === 'file') out.push(prefixe + nom);
        else if (nom !== '.git') await walk(h, prefixe + nom + '/', out);
      }
    }
    const absent = (e) => e && (e.name === 'NotFoundError' || e.name === 'TypeMismatchError');
    return {
      kind: 'folder',
      label: racine.name,
      async read(path) {
        try { return await (await fileHandle(path, false)).getFile(); } catch (e) { if (absent(e)) return null; throw e; }
      },
      async write(path, contenu) {
        const w = await (await fileHandle(path, true)).createWritable();
        await w.write(enBlob(contenu));
        await w.close();
      },
      async remove(path) {
        const p = parties(path);
        const nom = p.pop();
        try { await (await dir(p, false)).removeEntry(nom); } catch (e) { if (!absent(e)) throw e; }
      },
      async removeTree(path) {
        const p = parties(path);
        const nom = p.pop();
        try { await (await dir(p, false)).removeEntry(nom, { recursive: true }); } catch (e) { if (!absent(e)) throw e; }
      },
      async list(prefix) {
        const out = [];
        try { await walk(await dir(parties(prefix), false), prefix.replace(/\/?$/, '/'), out); } catch (e) { if (!absent(e)) throw e; }
        return out;
      },
    };
  }

  function browserBackend() {
    return {
      kind: 'browser',
      label: 'Ce navigateur (sur cet appareil)',
      read: async (path) => (await idb('fichiers', 'readonly', (s) => s.get(path))) || null,
      write: (path, contenu) => idb('fichiers', 'readwrite', (s) => s.put(enBlob(contenu), path)),
      remove: (path) => idb('fichiers', 'readwrite', (s) => s.delete(path)),
      async removeTree(path) {
        const p = path.replace(/\/?$/, '/');
        await idb('fichiers', 'readwrite', (s) => s.delete(IDBKeyRange.bound(p, p + '￿')));
      },
      async list(prefix) {
        const p = prefix.replace(/\/?$/, '/');
        return idb('fichiers', 'readonly', (s) => s.getAllKeys(IDBKeyRange.bound(p, p + '￿')));
      },
    };
  }

  let store = null;

  // ---------- Fichiers du site (chemins relatifs au dossier site/) ----------
  const site = {
    read: (rel) => store.read('site/' + rel),
    async readText(rel) { const b = await store.read('site/' + rel); return b ? b.text() : null; },
    write: (rel, contenu) => store.write('site/' + rel, contenu),
    remove: (rel) => store.remove('site/' + rel),
    exists: async (rel) => (await store.read('site/' + rel)) !== null,
    async list() {
      const tout = await store.list('site');
      return tout.map((p) => p.slice(5))
        .filter((rel) => !FICHIERS_IGNORES.has(rel.split('/').pop()) && !rel.split('/').includes('.git'))
        .sort();
    },
  };

  // ---------- Choix des fichiers ----------
  function pickFiles({ accept, multiple }) {
    return new Promise((resolve) => {
      const inp = document.createElement('input');
      inp.type = 'file';
      if (accept) inp.accept = accept;
      inp.multiple = !!multiple;
      inp.addEventListener('change', () => resolve([...inp.files]));
      inp.addEventListener('cancel', () => resolve([]));
      inp.click();
    });
  }

  // Enregistre un fichier .zip à l'endroit choisi (le sélecteur exige un clic récent : il est ouvert avant la fabrication)
  async function saveBlob(makeBlob, suggestedName, description) {
    if (window.showSaveFilePicker) {
      let handle;
      try {
        handle = await window.showSaveFilePicker({ id: 'editeur-amicales-export', suggestedName, types: [{ description, accept: { 'application/zip': ['.zip'] } }] });
      } catch (e) {
        if (e.name === 'AbortError') return null;
        throw e;
      }
      const blob = await makeBlob();
      const w = await handle.createWritable();
      await w.write(blob);
      await w.close();
      return { name: handle.name, size: blob.size };
    }
    const blob = await makeBlob();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = suggestedName;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    return { name: suggestedName + ' (dans Téléchargements)', size: blob.size };
  }

  // ---------- Sauvegardes .zip (même format que la version Windows) ----------
  const deux = (n) => String(n).padStart(2, '0');
  function horodatage(d = new Date()) {
    return `${d.getFullYear()}-${deux(d.getMonth() + 1)}-${deux(d.getDate())}_${deux(d.getHours())}-${deux(d.getMinutes())}-${deux(d.getSeconds())}`;
  }

  async function zipDuSite() {
    const zip = new JSZip();
    for (const rel of await site.list()) {
      const b = await site.read(rel);
      if (b) zip.file(rel, b);
    }
    return zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } });
  }

  async function listeSauvegardes() {
    const noms = (await store.list('sauvegardes')).map((p) => p.split('/').pop());
    return noms.filter((n) => n.startsWith('site_') && n.endsWith('.zip')).sort().reverse();
  }

  async function creerSauvegarde(motif = 'manuelle') {
    motif = motif.toLowerCase().replace(/[^a-z0-9-]+/g, '-');
    const nom = `site_${horodatage()}_${motif}.zip`;
    const blob = await zipDuSite();
    await store.write('sauvegardes/' + nom, blob);
    for (const vieux of (await listeSauvegardes()).slice(NB_SAUVEGARDES_MAX)) {
      await store.remove('sauvegardes/' + vieux).catch(() => {});
    }
    return { nom, blob };
  }

  // La dernière version publiée sert de point de départ si le site disparaît
  const marquerDerniereVersion = (blob) => store.write('sauvegardes/derniere_version.zip', blob);
  const lireDerniereVersion = () => store.read('sauvegardes/derniere_version.zip');
  const lireSauvegarde = (nom) => store.read('sauvegardes/' + nom);

  // Lit un .zip de site : le site peut être à la racine ou dans un seul sous-dossier
  // (archive « Download ZIP » de GitHub). Renvoie [[chemin, Blob], ...]
  async function lireZipDeSite(fichier) {
    let zip;
    try { zip = await JSZip.loadAsync(fichier); } catch { throw new Error("Ce fichier n'est pas une archive .zip lisible."); }
    const noms = Object.values(zip.files).filter((e) => !e.dir).map((e) => e.name);
    let prefixe = '';
    if (!noms.includes('index.html')) {
      const candidats = noms.filter((n) => n.endsWith('/index.html') && n.split('/').length === 2).map((n) => n.slice(0, -'index.html'.length));
      if (!candidats.length) throw new Error('Ce fichier ne contient pas de site valide (index.html absent).');
      prefixe = candidats[0];
    }
    const out = [];
    for (const n of noms) {
      if (!n.startsWith(prefixe)) continue;
      const rel = n.slice(prefixe.length);
      const p = rel.replace(/\\/g, '/').split('/').filter(Boolean);
      if (!p.length || p.some((x) => x === '..' || x === '.' || x.includes(':')) || rel === 'README.md') continue;
      out.push([p.join('/'), await zip.file(n).async('blob')]);
    }
    return out;
  }

  // Remplace tout le site par ces fichiers (à appeler après avoir sauvegardé l'état actuel)
  async function remplacerSite(fichiers) {
    if (!fichiers.some(([rel]) => rel === 'index.html')) throw new Error('Site invalide (index.html absent).');
    await store.removeTree('site');
    for (const [rel, blob] of fichiers) await site.write(rel, blob);
  }

  async function restaurerZip(blob) { await remplacerSite(await lireZipDeSite(blob)); }

  // ---------- Images et PDF ----------
  function nomFichierPropre(nom) {
    const m = /^(.*?)(\.[^.]*)?$/.exec(nom.split(/[\\/]/).pop());
    let base = (m[1] || '').normalize('NFKD').replace(/[^\x00-\x7f]/g, '');
    base = base.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'fichier';
    return base.slice(0, 60) + (m[2] || '').toLowerCase();
  }

  async function importerFichier(fichier, sousDossier) {
    const nom = nomFichierPropre(fichier.name);
    const m = /^(.*?)(\.[^.]*)?$/.exec(nom);
    let cible = nom;
    for (let i = 2; await site.exists(sousDossier + '/' + cible); i++) cible = `${m[1]}-${i}${m[2] || ''}`;
    await site.write(sousDossier + '/' + cible, fichier);
    return sousDossier + '/' + cible;
  }

  let pdfPret = false;
  function pdfjs() {
    if (!window.pdfjsLib) throw new Error('le lecteur PDF (PDF.js) n’est pas chargé');
    if (!pdfPret) { window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdf.worker.min.js'; pdfPret = true; }
    return window.pdfjsLib;
  }

  const versBlob = (canvas, type, q) => new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('image impossible à créer'))), type, q));

  // Une image JPG par page (1240 px de large environ, comme la version Windows)
  async function convertirPdf(chemin) {
    const blob = await site.read(chemin);
    if (!blob) throw new Error('fichier introuvable');
    const pdf = await pdfjs().getDocument({ data: new Uint8Array(await blob.arrayBuffer()), isEvalSupported: false }).promise;
    const base = chemin.replace(/\.[^./]*$/, '');
    const pages = [];
    try {
      for (let i = 1; i <= pdf.numPages; i++) {
        const page = await pdf.getPage(i);
        const largeur = page.getViewport({ scale: 1 }).width;
        const vp = page.getViewport({ scale: Math.max(1, Math.min(3, 1240 / Math.max(largeur, 1))) });
        const cv = document.createElement('canvas');
        cv.width = Math.round(vp.width);
        cv.height = Math.round(vp.height);
        const ctx = cv.getContext('2d');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, cv.width, cv.height);
        await page.render({ canvasContext: ctx, viewport: vp }).promise;
        const rel = `${base}-page${i}.jpg`;
        await site.write(rel, await versBlob(cv, 'image/jpeg', 0.82));
        pages.push(rel);
        page.cleanup();
      }
    } catch (e) {
      for (const rel of pages) await site.remove(rel).catch(() => {});
      throw e;
    } finally {
      pdf.destroy();
    }
    if (!pages.length) throw new Error('le PDF ne contient aucune page');
    return pages;
  }

  // Miniature (URL d'image) d'une image ou de la 1re page d'un PDF
  async function miniature(blob, estPdf, largeur = 220) {
    if (!blob) return null;
    if (!estPdf) return URL.createObjectURL(blob);
    try {
      const pdf = await pdfjs().getDocument({ data: new Uint8Array(await blob.arrayBuffer()), isEvalSupported: false }).promise;
      const page = await pdf.getPage(1);
      const vp0 = page.getViewport({ scale: 1 });
      const vp = page.getViewport({ scale: Math.max(0.3, (2 * largeur) / vp0.width) });
      const cv = document.createElement('canvas');
      cv.width = Math.round(vp.width);
      cv.height = Math.round(vp.height);
      await page.render({ canvasContext: cv.getContext('2d'), viewport: vp }).promise;
      const out = URL.createObjectURL(await versBlob(cv, 'image/jpeg', 0.8));
      pdf.destroy();
      return out;
    } catch {
      return null;
    }
  }

  // Logo : PNG de 1600 px de large au plus. Renvoie { blob, largeur, hauteur }
  async function preparerLogo(fichier) {
    let img;
    try { img = await createImageBitmap(fichier); } catch { throw new Error('Cette image n’est pas lisible (PNG, JPG ou WebP).'); }
    let w = img.width, h = img.height;
    if (w > 1600) { h = Math.round((h * 1600) / w); w = 1600; }
    const cv = document.createElement('canvas');
    cv.width = w;
    cv.height = h;
    const ctx = cv.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, w, h);
    return { blob: await versBlob(cv, 'image/png'), largeur: w, hauteur: h };
  }

  // ---------- Modèle de site (livré avec l'appli, dossier modele_site/) ----------
  const MODELE = [
    '.nojekyll', 'robots.txt', 'index.html', 'archives.html', 'mentions-legales.html', 'style.css',
    'app.js', 'archives.js', 'commun.js', 'contact.js', 'mentions.js', 'visionneuse.js',
    'affiches/.gitkeep', 'assets/.gitkeep', 'gazettes/.gitkeep', 'importantes/.gitkeep',
  ];
  async function fichiersDuModele() {
    const out = [];
    for (const rel of MODELE) {
      const r = await fetch('modele_site/' + rel, { cache: 'no-cache' });
      if (!r.ok) throw new Error('Le modèle de site est incomplet (' + rel + ' introuvable).');
      out.push([rel, await r.blob()]);
    }
    return out;
  }

  // ---------- Aperçu : les fichiers du site sont copiés dans le cache du service worker ----------
  const CACHE_APERCU = 'editeur-amicales-apercu';
  async function preparerApercu() {
    if (!('serviceWorker' in navigator) || !navigator.serviceWorker.controller) {
      throw new Error('L’aperçu a besoin de l’appli installée ou ouverte en https (ou http://localhost). Rechargez la page puis réessayez.');
    }
    await caches.delete(CACHE_APERCU);
    const c = await caches.open(CACHE_APERCU);
    const base = new URL('apercu/', location.href);
    for (const rel of await site.list()) {
      const b = await site.read(rel);
      if (!b) continue;
      const type = typeDe(rel);
      await c.put(new URL(rel.split('/').map(encodeURIComponent).join('/'), base).href,
        new Response(b, { headers: { 'Content-Type': type, 'Cache-Control': 'no-store' } }));
    }
    return base.href;
  }
  const TYPES = {
    html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8',
    json: 'application/json', txt: 'text/plain; charset=utf-8', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg',
    gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', pdf: 'application/pdf', ico: 'image/x-icon',
  };
  const typeDe = (rel) => TYPES[(/\.([a-z0-9]+)$/i.exec(rel) || [])[1]?.toLowerCase()] || 'application/octet-stream';

  // ---------- Dossier des données ----------
  async function choisirDossier() {
    if (!dossierPossible) throw new Error('Ce navigateur ne permet pas de choisir un dossier. Utilisez Edge ou Chrome sur PC.');
    let handle;
    try {
      handle = await window.showDirectoryPicker({ id: 'editeur-amicales-donnees', mode: 'readwrite' });
    } catch (e) {
      if (e.name === 'AbortError') return null;
      throw e;
    }
    const b = folderBackend(handle);
    const aSite = (await b.read('site/index.html')) !== null;
    const estLeSite = !aSite && (await b.read('index.html')) !== null && (await b.read('data/content.json')) !== null;
    return { handle, name: handle.name, aSite, estLeSite };
  }

  async function utiliserDossier(handle) {
    const cible = folderBackend(handle);
    await cible.write('.test-ecriture', 'ok');
    await cible.remove('.test-ecriture').catch(() => {});
    await kvSet('dirHandle', handle);
    await kvSet('mode', 'folder');
    store = cible;
  }

  async function utiliserNavigateur() {
    await kvDel('dirHandle');
    await kvSet('mode', 'browser');
    store = browserBackend();
  }

  // Copie le site et les sauvegardes dans un autre dossier (changement de dossier des données)
  async function copierVers(handle) {
    const cible = folderBackend(handle);
    for (const prefixe of ['site', 'sauvegardes']) {
      for (const p of await store.list(prefixe)) {
        const b = await store.read(p);
        if (b) await cible.write(p, b);
      }
    }
  }

  // Configuration de la version Windows (configuration.json dans le même dossier) : reprise du dépôt et du jeton
  async function lireConfigWindows() {
    if (!store || store.kind !== 'folder') return null;
    const b = await store.read('configuration.json');
    if (!b) return null;
    try {
      const c = JSON.parse(await b.text());
      let jeton = c.jeton || '';
      if (c.jeton_enc) {
        try { jeton = new TextDecoder().decode(Uint8Array.from(atob([...c.jeton_enc].reverse().join('')), (x) => x.charCodeAt(0))); } catch { jeton = ''; }
      }
      return { proprietaire: c.proprietaire || '', depot: c.depot || '', branche: c.branche || 'main', jeton };
    } catch {
      return null;
    }
  }

  // ---------- Écran d'ouverture (avant le chargement du site) ----------
  function gate(build) {
    return new Promise((resolve) => {
      const box = document.createElement('div');
      box.className = 'modal-box';
      const wrap = document.createElement('div');
      wrap.className = 'modal';
      wrap.append(box);
      document.body.append(wrap);
      build(box, (v) => { wrap.remove(); resolve(v); });
    });
  }
  function el(tag, attrs, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (k === 'onclick') e.addEventListener('click', v);
      else e.setAttribute(k, v);
    }
    for (const k of kids) if (k != null) e.append(k);
    return e;
  }

  async function choisirEtUtiliser(err, done) {
    try {
      const r = await choisirDossier();
      if (!r) return;
      if (r.estLeSite) {
        err.textContent = `« ${r.name} » est le dossier du site lui-même. Choisissez le dossier qui le contient (celui où se trouvent « site » et « sauvegardes »).`;
        return;
      }
      await utiliserDossier(r.handle);
      done();
    } catch (e) { err.textContent = e.message; }
  }

  async function ready() {
    const mode = await kvGet('mode');
    const handle = await kvGet('dirHandle');
    if (mode === 'folder' && handle) {
      let perm = await handle.queryPermission({ mode: 'readwrite' });
      if (perm === 'granted') { store = folderBackend(handle); return; }
      await gate((box, done) => {
        const err = el('p', { class: 'gate-err' });
        box.append(
          el('img', { class: 'gate-logo', src: 'icons/icon-192.png', alt: '' }),
          el('h2', null, 'Ouvrir le site'),
          el('p', null, 'Le site et ses sauvegardes sont dans le dossier :'),
          el('p', null, el('code', null, handle.name)),
          el('p', { class: 'gate-hint' }, 'Le navigateur va demander l’autorisation d’y accéder. Choisissez « Autoriser à chaque visite » pour ne plus avoir cette question.'),
          err,
          el('div', { class: 'big' },
            el('button', { class: 'primary', onclick: async () => {
              try { perm = await handle.requestPermission({ mode: 'readwrite' }); } catch (e) { err.textContent = e.message; return; }
              if (perm === 'granted') { store = folderBackend(handle); done(); } else err.textContent = 'Accès refusé. Réessayez, ou choisissez un autre dossier.';
            } }, 'Ouvrir le dossier'),
            el('button', { onclick: () => choisirEtUtiliser(err, done) }, 'Choisir un autre dossier…')));
      });
      return;
    }
    if (mode === 'browser' || !dossierPossible) { store = browserBackend(); return; }
    // Premier lancement : où enregistrer ?
    await gate((box, done) => {
      const err = el('p', { class: 'gate-err' });
      box.append(
        el('img', { class: 'gate-logo', src: 'icons/icon-192.png', alt: '' }),
        el('h2', null, 'Où enregistrer le site ?'),
        el('p', null, 'Choisissez de préférence un dossier synchronisé (kDrive, OneDrive…) : l’appli y range le site (dossier « site ») et ses sauvegardes (dossier « sauvegardes »).'),
        el('p', { class: 'gate-hint' }, 'Si vous utilisez déjà la version Windows du logiciel, choisissez son dossier des données : le site existant est repris tel quel.'),
        err,
        el('div', { class: 'big' },
          el('button', { class: 'primary', onclick: () => choisirEtUtiliser(err, done) },
            'Choisir un dossier…', el('small', null, 'Dossier kDrive, clé USB, disque…')),
          el('button', { onclick: async () => { await utiliserNavigateur(); done(); } },
            'Garder le site dans ce navigateur', el('small', null, 'Pensez alors à exporter des sauvegardes régulièrement (menu ☰ Plus).'))));
    });
  }

  window.api = {
    ready,
    dossierPossible,
    kvGet,
    kvSet,
    kvDel,
    site,
    storageKind: () => store.kind,
    storageLabel: () => store.label,
    choisirDossier,
    utiliserDossier,
    utiliserNavigateur,
    copierVers,
    lireConfigWindows,
    pickFiles,
    saveBlob,
    zipDuSite,
    listeSauvegardes,
    creerSauvegarde,
    marquerDerniereVersion,
    lireDerniereVersion,
    lireSauvegarde,
    lireZipDeSite,
    remplacerSite,
    restaurerZip,
    horodatage,
    importerFichier,
    convertirPdf,
    miniature,
    preparerLogo,
    fichiersDuModele,
    preparerApercu,
    typeDe,
  };
})();
