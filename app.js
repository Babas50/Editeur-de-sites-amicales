/* Éditeur de sites d'amicales de locataires (version web installable) */
'use strict';

const APP_NOM = 'Éditeur de sites d’amicales de locataires';
const VERSION = '1.0';
const CLE_JETON = 'editeur-sites-amicales.jeton-github';

const CONTENU_DEFAUT = {
  accueil: { titre: 'Bienvenue sur le site de l\'amicale', sous_titre: '', texte: '', bandeau: '', pied: '', important_titre: 'Information importante' },
  contact: '',
  mentions: { association: '', adresse: '', directeur: '', rna: '', siret: '', declaration: '', complement: '', maj: '' },
  importantes: [],
  affiches: [],
  gazettes: [],
  registre_gazettes: {},
};
const COLLECTIONS = ['importantes', 'affiches', 'gazettes'];
const TYPES_ARCHIVE = { importantes: 'Info importante', affiches: 'Affiche', gazettes: 'Gazette' };
const PAGES_HTML = ['index.html', 'archives.html', 'mentions-legales.html'];
const SECTIONS = [
  ['accueil', 'Accueil'],
  ['importantes', 'Information importante'],
  ['affiches', 'À la une'],
  ['gazettes', 'La gazette'],
  ['archives', 'Archives'],
  ['mentions', 'Mentions légales'],
  ['publication', 'Publication et sauvegardes'],
];

const state = {
  data: null,
  section: 'accueil',
  nonPublie: false,
  occupe: false,
  sauverFormulaire: null, // formulaire modifié et pas encore enregistré
  urls: [], // URL d'images à libérer au changement de section
};

// ---------------------------------------------------------------------------
// Outils

function h(tag, attrs, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'style' && typeof v === 'object') Object.assign(e.style, v);
    else if (k === 'value') e.value = v;
    else if (k === 'checked') e.checked = !!v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) e.append(k);
  return e;
}
const copie = (o) => JSON.parse(JSON.stringify(o));
const $ = (id) => document.getElementById(id);

function toast(msg, err) {
  const t = h('div', { class: 'toast' + (err ? ' err' : '') }, msg);
  $('toasts').append(t);
  setTimeout(() => t.remove(), err ? 8000 : 3500);
}
function toastOk(msg) {
  const t = h('div', { class: 'toast ok' }, '✓ ' + msg);
  $('toasts').append(t);
  setTimeout(() => t.remove(), 6000);
}
const errTexte = (e) => String((e && e.message) || e).replace(/^Error:\s*/, '');

function isoVersFr(iso) {
  const m = /^(\d{4})-(\d\d)-(\d\d)/.exec(iso || '');
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso || '';
}
function aujourdhui() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function tailleLisible(n) {
  for (const u of ['o', 'Ko', 'Mo', 'Go']) {
    if (n < 1024) return u === 'o' ? `${Math.round(n)} o` : `${n.toFixed(1).replace('.', ',')} ${u}`;
    n /= 1024;
  }
  return `${n.toFixed(1)} To`;
}
const estPdf = (f) => /\.pdf$/i.test(f || '');
const estImage = (f) => /\.(png|jpe?g|gif|webp)$/i.test(f || '');
const idAleatoire = () => [...crypto.getRandomValues(new Uint8Array(5))].map((x) => x.toString(16).padStart(2, '0')).join('');

// Fenêtres : chacune a son propre fond, elles peuvent s'empiler (confirmation au-dessus d'un formulaire)
function modal(build, { large } = {}) {
  const box = h('div', { class: 'modal-box' + (large ? ' large' : '') });
  const fond = h('div', { class: 'modal' }, box);
  document.body.append(fond);
  const close = () => fond.remove();
  build(box, close);
  return close;
}
function confirmBox(titre, texte, ok, { danger } = {}) {
  return new Promise((resolve) => {
    modal((box, close) => {
      box.append(h('h2', null, titre), ...String(texte).split('\n\n').map((p) => h('p', null, p)), h('div', { class: 'actions' },
        h('button', { onclick: () => { close(); resolve(false); } }, 'Annuler'),
        h('button', { class: danger ? 'primary danger-bg' : 'primary', onclick: () => { close(); resolve(true); } }, ok)));
    });
  });
}
function alerte(titre, texte) {
  return new Promise((resolve) => {
    modal((box, close) => {
      box.append(h('h2', null, titre), h('p', { class: 'pre' }, texte), h('div', { class: 'actions' },
        h('button', { class: 'primary', onclick: () => { close(); resolve(); } }, 'OK')));
    });
  });
}

// Empêche deux opérations longues en même temps
async function tache(fn) {
  if (state.occupe) { toast('Une opération est en cours, patientez quelques instants.', true); return undefined; }
  state.occupe = true;
  document.body.classList.add('occupe');
  try {
    return await fn();
  } finally {
    state.occupe = false;
    document.body.classList.remove('occupe');
  }
}

// ---------------------------------------------------------------------------
// Contenu du site (site/data/content.json + content.js), repris de la version Windows

const D = () => state.data;

async function chargerSite() {
  const txt = await api.site.readText('data/content.json');
  let data = copie(CONTENU_DEFAUT);
  if (txt) data = JSON.parse(txt);
  for (const [k, v] of Object.entries(CONTENU_DEFAUT)) if (data[k] === undefined) data[k] = copie(v);
  for (const [k, v] of Object.entries(CONTENU_DEFAUT.accueil)) if (data.accueil[k] === undefined) data.accueil[k] = v;
  for (const [k, v] of Object.entries(CONTENU_DEFAUT.mentions)) if (data.mentions[k] === undefined) data.mentions[k] = v;
  state.data = data;
  for (const cle of ['importantes', 'affiches']) normaliserOrdre(cle);
  for (const g of data.gazettes) if (data.registre_gazettes[g.id] === undefined) data.registre_gazettes[g.id] = g.titre || '';
}

async function enregistrer({ modifie = true } = {}) {
  const texte = JSON.stringify(D(), null, 2);
  await api.site.write('data/content.json', texte);
  await api.site.write('data/content.js', 'window.SITE_DATA = ' + texte + ';\n');
  await mettreAJourPages();
  if (modifie) await marquerNonPublie(true);
}

// Échappements HTML (identiques à html.escape / html.unescape de Python)
const echapper = (s, quote) => {
  let r = String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  if (quote) r = r.replace(/"/g, '&quot;').replace(/'/g, '&#x27;');
  return r;
};
function desechapper(s) {
  const t = document.createElement('textarea');
  t.innerHTML = s;
  return t.value;
}

// Reporte le nom, l'adresse et l'e-mail de l'amicale dans les pages HTML du modèle (balises data-gabarit),
// change le numéro de version de content.js et du logo (rafraîchissement des navigateurs),
// et règle les dimensions du logo.
async function mettreAJourPages(dimsLogo) {
  const m = D().mentions || {};
  const valeurs = {
    nom: (m.association || '').trim() || 'Amicale des locataires',
    adresse: (m.adresse || '').trim(),
    email: (D().contact || '').trim(),
  };
  const remplir = (gab) => {
    let r = desechapper(gab);
    for (const [k, v] of Object.entries(valeurs)) r = r.split(`{${k}}`).join(v);
    return r.trim().replace(/^[·–—]+|[·–—]+$/g, '').trim();
  };
  const balise = (tag) => {
    for (const [, attr, gab] of tag.matchAll(/\sdata-gabarit-([a-z]+)="([^"]*)"/g)) {
      let val = echapper(remplir(gab), true);
      if (attr === 'href' && gab.startsWith('mailto:')) val = 'mailto:' + echapper(valeurs.email, true);
      const re = new RegExp(`(\\s${attr}=")[^"]*(")`);
      if (re.test(tag)) tag = tag.replace(re, (_x, a, b) => a + val + b);
    }
    return tag;
  };
  const v = api.horodatage().replace(/[-_]/g, '');
  for (const nom of PAGES_HTML) {
    const contenu = await api.site.readText(nom);
    if (contenu === null) continue;
    let neuf = contenu;
    if (neuf.includes('data-gabarit')) {
      neuf = neuf.replace(/<[a-zA-Z][^>]*\sdata-gabarit-[a-z]+="[^"]*"[^>]*>/g, balise);
      neuf = neuf.replace(/(<([a-zA-Z0-9]+)\b[^>]*\sdata-gabarit="([^"]*)"[^>]*>)([\s\S]*?)(<\/\2>)/g,
        (_x, ouv, _t, gab, _in, ferm) => ouv + echapper(remplir(gab), false) + ferm);
    }
    neuf = neuf.replace(/(data\/content\.js)(\?v=[^"]*)?"/g, `$1?v=${v}"`);
    neuf = neuf.replace(/(assets\/logo\.png)(\?v=[^"]*)?"/g, `$1?v=${v}"`);
    if (dimsLogo) {
      neuf = neuf.replace(/(assets\/logo\.png[^"]*"[^>]*?width=")\d+("[^>]*?height=")\d+/g, `$1${dimsLogo[0]}$2${dimsLogo[1]}`);
    }
    if (neuf !== contenu) await api.site.write(nom, neuf);
  }
}

// ----- ordre d'affichage (« À la une » et « Information importante ») -----
function actifsOrdonnes(cle) {
  const liste = D()[cle].filter((e) => !e.archive);
  liste.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  liste.sort((a, b) => (Number.isInteger(a.ordre) ? a.ordre : 1e9) - (Number.isInteger(b.ordre) ? b.ordre : 1e9));
  return liste;
}
function numeroter(cle, ordonnes) {
  ordonnes.forEach((e, i) => { e.ordre = i; });
  for (const e of D()[cle]) if (e.archive) delete e.ordre;
}
const normaliserOrdre = (cle) => numeroter(cle, actifsOrdonnes(cle));
function insererChrono(cle, e) {
  const autres = actifsOrdonnes(cle).filter((x) => x !== e);
  let pos = autres.length;
  for (let i = 0; i < autres.length; i++) {
    if ((autres[i].date || '') <= (e.date || '')) { pos = i; break; }
  }
  autres.splice(pos, 0, e);
  numeroter(cle, autres);
}
async function deplacer(cle, id, delta) {
  const liste = actifsOrdonnes(cle);
  const pos = liste.findIndex((e) => e.id === id);
  const nouv = pos + delta;
  if (pos < 0 || nouv < 0 || nouv >= liste.length) return;
  liste.splice(nouv, 0, liste.splice(pos, 1)[0]);
  numeroter(cle, liste);
  await enregistrer();
  rendre();
}
async function trierParDate(cle) {
  if (!(await confirmBox('Trier par date', 'Remettre les documents du plus récent au plus ancien ?\n\nL’ordre choisi à la main sera remplacé.', 'Trier'))) return;
  const liste = D()[cle].filter((e) => !e.archive);
  liste.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  numeroter(cle, liste);
  await enregistrer();
  rendre();
}

// ----- documents (affiches, informations importantes, gazettes) -----
const element = (cle, id) => D()[cle].find((e) => e.id === id) || null;

async function supprimerSiOrphelin(chemin) {
  if (!chemin) return;
  for (const k of COLLECTIONS) {
    for (const e of D()[k]) if (e.fichier === chemin || (e.pages || []).includes(chemin)) return;
  }
  await api.site.remove(chemin);
}

// (Re)crée les pages d'un document PDF. Renvoie null si tout va bien, sinon un avertissement.
async function preparerPages(e) {
  const anciennes = e.pages || [];
  delete e.pages;
  for (const a of anciennes) await supprimerSiOrphelin(a);
  if (!estPdf(e.fichier)) return null;
  try {
    e.pages = await api.convertirPdf(e.fichier);
  } catch (err) {
    return `« ${e.titre || ''} » : les pages n’ont pas pu être créées (${errTexte(err)}).\nLe PDF reste disponible en téléchargement, mais sans couverture ni lecture en ligne.`;
  }
  return null;
}

async function ajouter(cle, champs, fichier) {
  const e = { ...champs, id: idAleatoire(), fichier: await api.importerFichier(fichier, cle), archive: false };
  const avert = await preparerPages(e);
  D()[cle].push(e);
  if (cle === 'gazettes') D().registre_gazettes[e.id] = e.titre || '';
  else insererChrono(cle, e);
  await enregistrer();
  return avert;
}

async function modifier(cle, id, champs, nouveauFichier) {
  const e = element(cle, id);
  Object.assign(e, champs);
  if (cle === 'gazettes') D().registre_gazettes[id] = e.titre || '';
  let avert = null;
  if (nouveauFichier) {
    const anciens = [e.fichier, ...(e.pages || [])];
    delete e.pages;
    e.fichier = await api.importerFichier(nouveauFichier, cle);
    for (const a of anciens) await supprimerSiOrphelin(a);
    avert = await preparerPages(e);
  }
  await enregistrer();
  return avert;
}

async function supprimer(cle, id) {
  const e = element(cle, id);
  if (!(await confirmBox('Supprimer', `Supprimer définitivement « ${e.titre} » et son fichier ?\n\nCette action ne peut pas être annulée (sauf en restaurant une sauvegarde).`, 'Supprimer', { danger: true }))) return;
  D()[cle] = D()[cle].filter((x) => x.id !== id);
  for (const chemin of [e.fichier, ...(e.pages || [])]) await supprimerSiOrphelin(chemin);
  if (cle !== 'gazettes') normaliserOrdre(cle);
  await enregistrer();
  rendre();
}

async function archiver(cle, id, oui = true) {
  const e = element(cle, id);
  if (oui && !(await confirmBox('Archiver', `Déplacer « ${e.titre} » dans les Archives ?`, 'Archiver'))) return;
  e.archive = oui;
  if (oui) e.date_archivage = aujourdhui();
  else delete e.date_archivage;
  if (cle !== 'gazettes') {
    if (oui) normaliserOrdre(cle);
    else insererChrono(cle, e);
  }
  await enregistrer();
  rendre();
}

async function recreerPages(cle, id) {
  const e = element(cle, id);
  if (!estPdf(e.fichier)) { toast('Ce document n’est pas un PDF : il n’y a rien à convertir.'); return; }
  await tache(async () => {
    toast('Création des pages…');
    const avert = await preparerPages(e);
    await enregistrer();
    rendre();
    if (avert) await alerte('Pages', avert);
    else toastOk('Pages recréées.');
  });
}

async function ouvrirFichier(chemin) {
  const fen = window.open('', '_blank');
  const b = await api.site.read(chemin);
  if (!b) { fen?.close(); toast('Fichier introuvable : ' + chemin, true); return; }
  const url = URL.createObjectURL(new Blob([b], { type: api.typeDe(chemin) }));
  if (fen) fen.location.href = url; else window.open(url, '_blank');
  setTimeout(() => URL.revokeObjectURL(url), 10 * 60000);
}

// ---------------------------------------------------------------------------
// État « modifications non publiées »

async function marquerNonPublie(oui) {
  state.nonPublie = oui;
  await api.kvSet('nonPublie', oui);
  majEtat();
}
function majEtat(texte) {
  const e = $('saveState');
  if (texte) { e.textContent = texte; e.className = 'save-state busy-text'; return; }
  e.textContent = state.nonPublie ? 'Modifications non publiées' : 'Site en ligne à jour';
  e.className = 'save-state' + (state.nonPublie ? ' dirty' : '');
  e.title = state.nonPublie ? 'Cliquez sur « Publier sur GitHub » pour mettre en ligne les modifications.' : '';
}

// ---------------------------------------------------------------------------
// Rendu

function libererUrls() {
  for (const u of state.urls) URL.revokeObjectURL(u);
  state.urls = [];
}
async function urlImage(chemin) {
  const b = chemin ? await api.site.read(chemin) : null;
  if (!b) return null;
  const u = URL.createObjectURL(new Blob([b], { type: api.typeDe(chemin) }));
  state.urls.push(u);
  return u;
}

function rendreNav() {
  const nav = $('nav');
  nav.innerHTML = '';
  const compte = (cle) => D()[cle].filter((e) => !e.archive).length;
  const nbArch = COLLECTIONS.reduce((n, c) => n + D()[c].filter((e) => e.archive).length, 0);
  nav.append(h('h3', null, 'Le site'));
  for (const [cle, titre] of SECTIONS) {
    if (cle === 'publication') nav.append(h('h3', null, 'Mise en ligne'));
    const n = COLLECTIONS.includes(cle) ? compte(cle) : cle === 'archives' ? nbArch : null;
    nav.append(h('div', { class: 'nav-item' + (state.section === cle ? ' active' : ''), onclick: () => allerA(cle) },
      h('span', { class: 'txt' }, titre), n !== null ? h('span', { class: 'nb' }, String(n)) : null));
  }
  nav.append(h('div', { class: 'nav-actions' },
    h('button', { onclick: apercu }, 'Aperçu du site'),
    h('button', { onclick: () => apercu('mentions-legales.html') }, 'Voir les mentions légales')));
}

async function allerA(cle) {
  if (state.sauverFormulaire) {
    const f = state.sauverFormulaire;
    state.sauverFormulaire = null;
    await f(true);
  }
  state.section = cle;
  rendre();
  $('contenu').scrollTop = 0;
}

let rendu = 0;
async function rendre() {
  const n = ++rendu;
  rendreNav();
  libererUrls();
  const c = h('div', { class: 'section' });
  const s = state.section;
  if (s === 'accueil') await sectionAccueil(c);
  else if (COLLECTIONS.includes(s)) await sectionListe(c, s);
  else if (s === 'archives') await sectionArchives(c);
  else if (s === 'mentions') sectionMentions(c);
  else if (s === 'publication') await sectionPublication(c);
  if (n !== rendu) return;
  $('contenu').replaceChildren(c);
  $('siteNom').textContent = (D().mentions.association || '').trim() || 'Nouveau site';
}

function champ(libelle, input, aide) {
  return h('div', { class: 'champ' }, h('label', null, libelle), input, aide ? h('p', { class: 'hint' }, aide) : null);
}

// Garde la trace d'un formulaire modifié : il est enregistré si l'on change de section
function suivreFormulaire(racine, sauver, bouton) {
  racine.addEventListener('input', () => {
    state.sauverFormulaire = sauver;
    bouton.classList.add('a-enregistrer');
  });
}

// ----- Accueil -----
async function sectionAccueil(c) {
  const a = D().accueil;
  const inp = (v, attrs) => h('input', { type: 'text', value: v || '', ...attrs });
  const f = {
    titre: inp(a.titre),
    sous_titre: inp(a.sous_titre),
    texte: h('textarea', { rows: 8 }),
    bandeau: inp(a.bandeau),
    contact: h('input', { type: 'email', value: D().contact || '' }),
    pied: inp(a.pied),
  };
  f.texte.value = a.texte || '';
  const bouton = h('button', { class: 'primary' }, 'Enregistrer l’accueil');
  const sauver = async (silencieux) => {
    const mail = f.contact.value.trim();
    if (mail && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(mail)) { toast('L’adresse e-mail de contact semble invalide.', true); return; }
    for (const k of ['titre', 'sous_titre', 'bandeau', 'pied']) a[k] = f[k].value.trim();
    a.texte = f.texte.value.trim();
    D().contact = mail;
    await enregistrer();
    state.sauverFormulaire = null;
    bouton.classList.remove('a-enregistrer');
    if (!silencieux) toastOk('Page d’accueil enregistrée. Cliquez sur « Publier sur GitHub » pour la mettre en ligne.');
  };
  bouton.addEventListener('click', () => sauver(false));

  const logoUrl = await urlImage('assets/logo.png');
  const logo = h('div', { class: 'logo-box' },
    logoUrl ? h('img', { src: logoUrl, alt: 'Logo du site' }) : h('p', { class: 'hint' }, 'Aucun logo : le nom de l’amicale s’affiche à la place.'),
    h('div', { class: 'col' },
      h('button', { onclick: changerLogo }, 'Ajouter / remplacer le logo…'),
      h('button', { class: 'danger', onclick: supprimerLogo }, 'Supprimer le logo'),
      h('p', { class: 'hint' }, 'Image PNG, JPG ou WebP (fond transparent conseillé).')));

  const form = h('div', { class: 'carte' },
    champ('Titre de bienvenue', f.titre),
    champ('Sous-titre', f.sous_titre),
    champ('Texte de présentation', f.texte, 'Laissez une ligne vide entre deux paragraphes.'),
    champ('Bandeau d’information', f.bandeau, 'Message en jaune en haut du site (laisser vide pour le masquer).'),
    champ('E-mail « Nous contacter »', f.contact),
    champ('Texte du pied de page', f.pied, 'Ex. : permanences le 1er samedi du mois, local de l’amicale.'),
    h('div', { class: 'actions-g' }, bouton));
  suivreFormulaire(form, sauver, bouton);
  c.append(
    h('h2', null, 'Page d’accueil'),
    h('p', { class: 'hint' }, 'Textes affichés en haut du site, sous le logo.'),
    form,
    h('h4', null, 'Logo du site'),
    h('div', { class: 'carte' }, logo));
}

async function changerLogo() {
  const [f] = await api.pickFiles({ accept: 'image/png,image/jpeg,image/webp,image/gif' });
  if (!f) return;
  if (await api.site.exists('assets/logo.png') && !(await confirmBox('Logo', 'Remplacer le logo actuel du site par ce fichier ?', 'Remplacer'))) return;
  await tache(async () => {
    try {
      const l = await api.preparerLogo(f);
      await api.site.write('assets/logo.png', l.blob);
      await mettreAJourPages([l.largeur, l.hauteur]);
      await enregistrer();
      toastOk('Logo enregistré. Cliquez sur « Publier sur GitHub » pour le mettre en ligne.');
    } catch (e) { toast(errTexte(e), true); }
  });
  rendre();
}

async function supprimerLogo() {
  if (!(await api.site.exists('assets/logo.png'))) { toast('Il n’y a pas de logo à supprimer.'); return; }
  if (!(await confirmBox('Logo', 'Supprimer le logo du site ?\n\nLe nom de l’amicale s’affichera en texte à la place.', 'Supprimer', { danger: true }))) return;
  await api.site.remove('assets/logo.png');
  await enregistrer();
  rendre();
}

// ----- Listes de documents -----
const AIDES = {
  importantes: 'Zone placée tout en haut du site, sous forme d’affiche. Elle n’apparaît sur le site que si au moins un document est présent dans cette liste.',
  affiches: 'Affiches montrées en entier sur le site, les unes sous les autres, dans l’ordre de cette liste (le n° 1 est affiché en premier).',
  gazettes: 'Gazettes (PDF) affichées dans « La gazette » et lisibles en ligne. La plus récente est mise en avant sur l’accueil.',
};

async function vignette(e) {
  const p = (e.pages && e.pages[0]) || (estImage(e.fichier) ? e.fichier : null);
  const u = p ? await urlImage(p) : null;
  return h('div', { class: 'vignette' }, u ? h('img', { src: u, alt: '', loading: 'lazy' }) : h('span', { class: 'pdf' }, estPdf(e.fichier) ? 'PDF' : '?'));
}

async function ligneDocument(cle, e, i, n, { archives } = {}) {
  const pages = (e.pages || []).length;
  const infos = [
    archives ? TYPES_ARCHIVE[cle] : null,
    e.date ? isoVersFr(e.date) : null,
    cle === 'gazettes' && e.numero ? 'n° ' + e.numero : null,
    pages ? `${pages} page${pages > 1 ? 's' : ''} pour la lecture en ligne` : null,
    archives && e.date_archivage ? 'archivé le ' + isoVersFr(e.date_archivage) : null,
  ].filter(Boolean).join(' · ');
  const avert = estPdf(e.fichier) && !pages ? h('p', { class: 'warn-inline' }, 'Pages non créées : le PDF sera seulement téléchargeable.', ' ', h('button', { class: 'small', onclick: () => recreerPages(cle, e.id) }, 'Recréer les pages')) : null;
  const ordre = !archives && cle !== 'gazettes';
  return h('div', { class: 'doc' },
    ordre ? h('div', { class: 'ordre' },
      h('button', { class: 'small', title: 'Monter', disabled: i === 0, onclick: () => deplacer(cle, e.id, -1) }, '▲'),
      h('span', null, String(i + 1)),
      h('button', { class: 'small', title: 'Descendre', disabled: i === n - 1, onclick: () => deplacer(cle, e.id, 1) }, '▼')) : null,
    await vignette(e),
    h('div', { class: 'doc-corps' },
      h('div', { class: 'doc-titre' }, e.titre || '(sans titre)'),
      h('div', { class: 'doc-infos' }, infos),
      e.description ? h('div', { class: 'doc-desc' }, e.description) : null,
      h('div', { class: 'doc-fichier' }, e.fichier || ''),
      avert),
    h('div', { class: 'doc-actions' },
      archives
        ? h('button', { class: 'primary', onclick: () => archiver(cle, e.id, false) }, 'Remettre en ligne')
        : null,
      h('button', { onclick: () => formulaireDocument(cle, e) }, 'Modifier'),
      archives ? null : h('button', { onclick: () => archiver(cle, e.id, true) }, 'Archiver'),
      h('button', { onclick: () => ouvrirFichier(e.fichier) }, 'Ouvrir le fichier'),
      estPdf(e.fichier) && pages ? h('button', { onclick: () => recreerPages(cle, e.id) }, 'Recréer les pages') : null,
      h('button', { class: 'danger', onclick: () => supprimer(cle, e.id) }, 'Supprimer')));
}

async function sectionListe(c, cle) {
  const titre = SECTIONS.find(([k]) => k === cle)[1];
  const elems = cle === 'gazettes'
    ? D().gazettes.filter((e) => !e.archive).sort((a, b) => (b.date || '').localeCompare(a.date || ''))
    : actifsOrdonnes(cle);
  const outils = h('div', { class: 'barre' },
    h('button', { class: 'primary', onclick: () => formulaireDocument(cle, null) }, '＋ Ajouter'),
    cle !== 'gazettes' && elems.length > 1 ? h('button', { onclick: () => trierParDate(cle) }, 'Trier par date (récent en haut)') : null);
  c.append(h('h2', null, titre), h('p', { class: 'hint' }, AIDES[cle]));
  if (cle === 'importantes') {
    const t = h('input', { type: 'text', value: D().accueil.important_titre || '' });
    const b = h('button', null, 'Enregistrer le titre');
    const sauver = async (silencieux) => {
      D().accueil.important_titre = t.value.trim() || 'Information importante';
      await enregistrer();
      state.sauverFormulaire = null;
      b.classList.remove('a-enregistrer');
      if (!silencieux) toastOk('Titre enregistré.');
    };
    b.addEventListener('click', () => sauver(false));
    const zone = h('div', { class: 'carte ligne-titre' }, h('label', null, 'Titre de la zone sur le site'), t, b);
    suivreFormulaire(zone, sauver, b);
    c.append(zone);
  }
  c.append(outils);
  if (!elems.length) {
    c.append(h('div', { class: 'vide' }, 'Aucun document pour le moment. Cliquez sur « ＋ Ajouter ».'));
    return;
  }
  const liste = h('div', { class: 'docs' });
  for (let i = 0; i < elems.length; i++) liste.append(await ligneDocument(cle, elems[i], i, elems.length));
  c.append(liste);
}

async function sectionArchives(c) {
  const elems = COLLECTIONS.flatMap((cle) => D()[cle].filter((e) => e.archive).map((e) => [cle, e]));
  elems.sort((a, b) => (b[1].date || '').localeCompare(a[1].date || ''));
  c.append(h('h2', null, 'Archives'), h('p', { class: 'hint' }, 'Documents archivés, visibles sur la page « Archives » du site (une page à part).'));
  if (!elems.length) { c.append(h('div', { class: 'vide' }, 'Aucun document archivé.')); return; }
  const liste = h('div', { class: 'docs' });
  for (const [cle, e] of elems) liste.append(await ligneDocument(cle, e, 0, 1, { archives: true }));
  c.append(liste);
}

// Formulaire d'ajout / modification d'un document
function formulaireDocument(cle, e) {
  const gaz = cle === 'gazettes';
  const nom = { gazettes: ' une gazette', importantes: ' une information importante' }[cle] || ' une affiche';
  let source = null;
  modal((box, close) => {
    const titre = h('input', { type: 'text', value: e?.titre || '' });
    const date = h('input', { type: 'date', value: e?.date || aujourdhui() });
    const numero = h('input', { type: 'text', value: e?.numero || '', style: { width: '120px' } });
    const desc = h('textarea', { rows: 3 });
    desc.value = e?.description || '';
    const nomFichier = h('span', { class: 'fichier-nom' }, e?.fichier || 'Aucun fichier choisi');
    const apercuBox = h('div', { class: 'apercu-doc' });
    const err = h('p', { class: 'gate-err' });
    const montrer = async (blob, pdf) => {
      apercuBox.innerHTML = '';
      const u = await api.miniature(blob, pdf, 160);
      if (u) apercuBox.append(h('img', { src: u, alt: 'Aperçu' }));
    };
    if (e) {
      const p = (e.pages && e.pages[0]) || (estImage(e.fichier) ? e.fichier : null);
      if (p) api.site.read(p).then((b) => b && montrer(b, false));
      else if (estPdf(e.fichier)) api.site.read(e.fichier).then((b) => b && montrer(b, true));
    }
    const choisir = async () => {
      const [f] = await api.pickFiles({ accept: gaz ? '.pdf,application/pdf' : 'image/jpeg,image/png,image/gif,image/webp,.pdf,application/pdf' });
      if (!f) return;
      err.textContent = '';
      if (gaz && !estPdf(f.name)) { err.textContent = 'Choisissez un fichier PDF.'; return; }
      if (!gaz && !estPdf(f.name) && !estImage(f.name)) { err.textContent = 'Choisissez une image (JPG, PNG, GIF, WebP) ou un PDF.'; return; }
      if (f.size > 50 * 1024 * 1024) {
        err.textContent = `Ce fichier fait ${tailleLisible(f.size)}. GitHub limite les fichiers à 50 Mo environ. Réduisez sa taille (export PDF « taille réduite », image compressée).`;
        return;
      }
      if (f.size > 10 * 1024 * 1024) toast(`Ce fichier fait ${tailleLisible(f.size)} : il sera long à ouvrir sur téléphone. Il est conseillé de le compresser.`, true);
      source = f;
      nomFichier.textContent = f.name;
      if (!titre.value.trim()) titre.value = f.name.replace(/\.[^.]*$/, '').replace(/_/g, ' ');
      montrer(f, estPdf(f.name));
    };
    const valider = h('button', { class: 'primary' }, 'Enregistrer');
    valider.addEventListener('click', async () => {
      const t = titre.value.trim();
      if (!t) { err.textContent = 'Indiquez un titre.'; return; }
      if (!date.value) { err.textContent = 'Indiquez une date.'; return; }
      if (!e && !source) { err.textContent = 'Choisissez le fichier à publier.'; return; }
      const champs = { titre: t, date: date.value, description: desc.value.trim() };
      if (gaz) champs.numero = numero.value.trim();
      await tache(async () => {
        valider.disabled = true;
        valider.textContent = source && estPdf(source.name) ? 'Préparation des pages…' : 'Enregistrement…';
        try {
          const avert = e ? await modifier(cle, e.id, champs, source) : await ajouter(cle, champs, source);
          close();
          rendre();
          if (avert) await alerte('Attention', avert);
          else toastOk('Enregistré. Cliquez sur « Publier sur GitHub » pour le mettre en ligne.');
        } catch (x) {
          err.textContent = 'Enregistrement impossible : ' + errTexte(x);
          valider.disabled = false;
          valider.textContent = 'Enregistrer';
        }
      });
    });
    box.append(...[
      h('h2', null, (e ? 'Modifier' : 'Ajouter') + nom),
      champ('Titre *', titre),
      h('div', { class: 'deux' }, champ('Date *', date), gaz ? champ('Numéro', numero) : h('div')),
      champ('Description', desc),
      champ(gaz ? 'Fichier PDF *' : 'Fichier (image ou PDF) *', h('div', { class: 'fichier' }, nomFichier, h('button', { onclick: choisir }, 'Choisir…'))),
      apercuBox,
      gaz ? null : h('p', { class: 'hint' }, 'L’affiche est montrée en entier sur le site, avec toutes ses pages les unes sous les autres. Un PDF est converti en images (une par page) pour être lisible directement.'),
      err,
      h('div', { class: 'actions' }, h('button', { onclick: close }, 'Annuler'), valider)].filter(Boolean));
    setTimeout(() => titre.focus(), 50);
  });
}

// ----- Mentions légales -----
function sectionMentions(c) {
  const m = D().mentions;
  const f = {};
  const champs = [
    ['Nom de l’association', 'association', ''],
    ['Adresse du siège', 'adresse', ''],
    ['Directeur(trice) de la publication', 'directeur', 'Nom et prénom du/de la président(e) de l’association (ou de la personne qui publie le site).'],
    ['Numéro RNA (W…)', 'rna', 'Facultatif. Figure sur le récépissé de déclaration en préfecture.'],
    ['Numéro SIRET', 'siret', 'Facultatif.'],
    ['Déclarée en préfecture le', 'declaration', 'Facultatif. Par exemple : 12/03/1995, préfecture des Hauts-de-Seine.'],
  ];
  const form = h('div', { class: 'carte' });
  for (const [lib, k, aide] of champs) {
    f[k] = h('input', { type: 'text', value: m[k] || '' });
    form.append(champ(lib, f[k], aide));
  }
  f.complement = h('textarea', { rows: 5 });
  f.complement.value = m.complement || '';
  form.append(champ('Informations complémentaires', f.complement, 'Facultatif. Ajouté à la fin de la page (laissez une ligne vide entre deux paragraphes).'));
  const bouton = h('button', { class: 'primary' }, 'Enregistrer les mentions légales');
  const sauver = async (silencieux) => {
    for (const [, k] of champs) m[k] = f[k].value.trim();
    m.complement = f.complement.value.trim();
    m.maj = aujourdhui();
    await enregistrer();
    state.sauverFormulaire = null;
    bouton.classList.remove('a-enregistrer');
    $('siteNom').textContent = m.association || 'Nouveau site';
    if (!silencieux) {
      toastOk('Mentions légales enregistrées. Cliquez sur « Publier sur GitHub » pour les mettre en ligne.');
      if (!m.directeur) toast('Le nom du/de la directeur(trice) de la publication n’est pas renseigné. Il est recommandé de l’indiquer.', true);
    }
  };
  bouton.addEventListener('click', () => sauver(false));
  form.append(h('div', { class: 'actions-g' }, bouton, h('button', { onclick: async () => { if (state.sauverFormulaire) await sauver(true); apercu('mentions-legales.html'); } }, 'Voir la page')));
  suivreFormulaire(form, sauver, bouton);
  c.append(h('h2', null, 'Mentions légales'),
    h('p', { class: 'hint' }, 'Page « Mentions légales » du site (lien en bas de chaque page). Le texte standard (éditeur, hébergeur, propriété intellectuelle, données personnelles) est généré automatiquement à partir de ces informations. Le nom, l’adresse et l’e-mail sont aussi repris en bas de chaque page du site.'),
    form);
}

// ---------------------------------------------------------------------------
// Publication et sauvegardes

function lireJeton() { return localStorage.getItem(CLE_JETON) || sessionStorage.getItem(CLE_JETON) || ''; }
function ecrireJeton(j, memoriser) {
  localStorage.removeItem(CLE_JETON);
  sessionStorage.removeItem(CLE_JETON);
  if (j) (memoriser ? localStorage : sessionStorage).setItem(CLE_JETON, j);
}
async function lireConnexion() {
  const c = (await api.kvGet('github')) || null;
  if (c) return { ...c, jeton: lireJeton(), source: null };
  const w = await api.lireConfigWindows();
  if (w && (w.proprietaire || w.depot)) return { ...w, jeton: lireJeton() || w.jeton, source: 'windows' };
  return { proprietaire: '', depot: '', branche: 'main', jeton: lireJeton(), source: null };
}
async function gh() {
  const c = await lireConnexion();
  if (!c.proprietaire || !c.depot || !c.jeton) {
    await alerte('Connexion à GitHub', 'Renseignez d’abord la connexion à GitHub (nom d’utilisateur, dépôt et jeton), puis cliquez « Enregistrer et tester la connexion ».');
    if (state.section !== 'publication') allerA('publication');
    return null;
  }
  return new GitHubSite.GitHub(c.proprietaire, c.depot, c.jeton, c.branche);
}

// Nom de domaine personnalisé : fichier CNAME à la racine du site
async function lireDomaine() { return ((await api.site.readText('CNAME')) || '').trim().split(/\s+/)[0] || ''; }
async function adresseSite(g) { const d = await lireDomaine(); return d ? `https://${d}/` : g.urlSite; }

function progression(texte, pct) {
  const p = $('progression');
  if (p) {
    p.hidden = false;
    p.querySelector('.prog-texte').textContent = texte;
    if (pct != null) p.querySelector('.prog-barre > div').style.width = Math.round(pct) + '%';
  }
  majEtat(texte);
}
function finProgression(texte) {
  const p = $('progression');
  if (p) p.querySelector('.prog-texte').textContent = texte;
  majEtat();
}

async function publier() {
  if (state.sauverFormulaire) { const f = state.sauverFormulaire; state.sauverFormulaire = null; await f(true); }
  const g = await gh();
  if (!g) return;
  if (!(await api.site.exists('index.html'))) { toast('Aucun site à publier.', true); return; }
  if (!(await confirmBox('Publier', `Mettre en ligne la version actuelle du site sur GitHub Pages ?\n\nDépôt : ${g.o}/${g.r}`, 'Publier'))) return;
  if (state.section !== 'publication') await allerA('publication');
  await tache(async () => {
    try {
      const fichiers = [];
      for (const rel of await api.site.list()) fichiers.push([rel, await api.site.read(rel)]);
      const d = new Date();
      const message = `Mise à jour du site – ${isoVersFr(aujourdhui())} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
      const res = await g.publier(fichiers, message, progression);
      const s = await api.creerSauvegarde('publication');
      await api.marquerDerniereVersion(s.blob);
      await marquerNonPublie(false);
      finProgression(res.inchange ? 'Le site en ligne était déjà à jour.' : 'Publication terminée.');
      rendre();
      const adr = await adresseSite(g);
      if (res.inchange) await alerte('Publication', `Le site en ligne était déjà à jour.\n\n${adr}`);
      else await alerte('Publication', `Site publié avec succès !\n${res.envoyes} fichier(s) envoyé(s), ${res.supprimes} supprimé(s).\n\nIl sera visible d’ici 1 à 2 minutes à l’adresse :\n${adr}`);
    } catch (e) {
      finProgression('Échec.');
      if (e.code === 401 || e.code === 404) {
        progression('Recherche de la cause…');
        const diag = await g.diagnostiquer().catch(() => GitHubSite.GitHub.message(e));
        finProgression('Échec.');
        await alerte('Publication impossible', diag);
      } else await alerte('Publication impossible', e instanceof GitHubSite.ErreurGitHub ? GitHubSite.GitHub.message(e) : 'Erreur inattendue : ' + errTexte(e));
    }
  });
}

async function recupererDepuisGitHub(g, { sansConfirmation } = {}) {
  if (!sansConfirmation && !(await confirmBox('Récupérer', 'Remplacer le site de cet ordinateur par la version en ligne sur GitHub ?\n\nLe site actuel sera d’abord sauvegardé.', 'Récupérer'))) return false;
  return tache(async () => {
    try {
      const fichiers = await g.telechargerSite(progression);
      progression('Enregistrement…', 92);
      if (await api.site.exists('index.html')) await api.creerSauvegarde('avant-recuperation');
      await api.remplacerSite(fichiers);
      const s = await api.creerSauvegarde('depuis-github');
      await api.marquerDerniereVersion(s.blob);
      await chargerSite();
      await marquerNonPublie(false);
      finProgression('Site récupéré depuis GitHub.');
      toastOk('Le site a été récupéré depuis GitHub.');
      return true;
    } catch (e) {
      finProgression('Échec.');
      await alerte('Récupération impossible', e instanceof GitHubSite.ErreurGitHub ? GitHubSite.GitHub.message(e) : errTexte(e));
      return false;
    }
  });
}

function formatNomSauvegarde(n) {
  const m = /^site_(\d{4})-(\d\d)-(\d\d)_(\d\d)-(\d\d)-(\d\d)_(.*)\.zip$/.exec(n);
  return m ? `${m[3]}/${m[2]}/${m[1]} ${m[4]}:${m[5]}  (${m[7].replace(/-/g, ' ')})` : n;
}

async function sauvegarderMaintenant() {
  if (!(await api.site.exists('index.html'))) { toast('Aucun site à sauvegarder.', true); return; }
  await tache(async () => {
    const s = await api.creerSauvegarde('manuelle');
    toastOk(`Sauvegarde créée : ${s.nom} (${tailleLisible(s.blob.size)})`);
  });
  if (state.section === 'publication') rendre();
}

async function revenirDerniere() {
  const z = await api.lireDerniereVersion();
  if (!z) { toast('Aucune version publiée n’a encore été sauvegardée.', true); return; }
  if (!(await confirmBox('Revenir à la dernière version publiée', 'Annuler toutes les modifications faites depuis la dernière publication ?\n\nL’état actuel sera d’abord sauvegardé.', 'Revenir'))) return;
  await tache(async () => {
    if (await api.site.exists('index.html')) await api.creerSauvegarde('avant-retour');
    await api.restaurerZip(z);
    await chargerSite();
    await marquerNonPublie(false);
  });
  rendre();
  toastOk('Le site est revenu à la dernière version publiée.');
}

async function restaurerSauvegarde() {
  const liste = await api.listeSauvegardes();
  if (!liste.length) { await alerte('Restaurer', 'Aucune sauvegarde dans le dossier « sauvegardes ».\nPour un fichier venant d’ailleurs, utilisez « Importer une sauvegarde (.zip)… ».'); return; }
  modal((box, close) => {
    const sel = h('select', { size: Math.min(14, liste.length + 1), class: 'liste-sauvegardes' }, liste.map((n) => h('option', { value: n }, formatNomSauvegarde(n))));
    sel.value = liste[0];
    box.append(h('h2', null, 'Restaurer une sauvegarde'), h('p', null, 'Choisissez la sauvegarde à restaurer :'), sel,
      h('div', { class: 'actions' },
        h('button', { onclick: close }, 'Annuler'),
        h('button', { class: 'primary', onclick: async () => {
          const nom = sel.value;
          if (!nom || !(await confirmBox('Restaurer', 'Remplacer le site actuel par cette sauvegarde ?\n\nL’état actuel sera d’abord sauvegardé.', 'Restaurer'))) return;
          close();
          await tache(async () => {
            try {
              const z = await api.lireSauvegarde(nom);
              const fichiers = await api.lireZipDeSite(z);
              if (await api.site.exists('index.html')) await api.creerSauvegarde('avant-restauration');
              await api.remplacerSite(fichiers);
              await chargerSite();
              await marquerNonPublie(true);
              toastOk('Sauvegarde restaurée. Publiez pour la remettre en ligne.');
            } catch (e) { await alerte('Restauration impossible', errTexte(e)); }
          });
          rendre();
        } }, 'Restaurer')));
  });
}

async function importerSauvegarde({ premierLancement } = {}) {
  const [f] = await api.pickFiles({ accept: '.zip,application/zip' });
  if (!f) return false;
  const existe = await api.site.exists('index.html');
  if (existe && !premierLancement && !(await confirmBox('Importer', 'Remplacer le site actuel par cette sauvegarde ?\n\nL’état actuel sera d’abord sauvegardé.', 'Importer'))) return false;
  const ok = await tache(async () => {
    try {
      const fichiers = await api.lireZipDeSite(f);
      if (existe) await api.creerSauvegarde('avant-import');
      await api.remplacerSite(fichiers);
      const s = await api.creerSauvegarde('importee');
      if (premierLancement) await api.marquerDerniereVersion(s.blob);
      await chargerSite();
      await marquerNonPublie(!premierLancement);
      return true;
    } catch (e) {
      await alerte('Import impossible', errTexte(e));
      return false;
    }
  });
  if (ok && !premierLancement) { rendre(); toastOk('Sauvegarde importée. Publiez pour la mettre en ligne.'); }
  return ok;
}

async function exporterCopie() {
  if (!(await api.site.exists('index.html'))) { toast('Aucun site à exporter.', true); return; }
  try {
    const r = await api.saveBlob(() => api.zipDuSite(), `site_${api.horodatage()}_export.zip`, 'Sauvegarde du site');
    if (r) toastOk(`Copie du site enregistrée : ${r.name} (${tailleLisible(r.size)})`);
  } catch (e) { toast(errTexte(e), true); }
}

async function changerDossier() {
  let r;
  try { r = await api.choisirDossier(); } catch (e) { toast(errTexte(e), true); return; }
  if (!r) return;
  if (r.estLeSite) { await alerte('Dossier des données', `« ${r.name} » est le dossier du site lui-même. Choisissez le dossier qui le contient (celui où se trouvent « site » et « sauvegardes »).`); return; }
  if (r.aSite) {
    if (!(await confirmBox('Dossier des données', `Le dossier « ${r.name} » contient déjà un site.\n\nL’appli va ouvrir ce site. Le site actuel reste dans l’ancien emplacement.`, 'Ouvrir ce site'))) return;
    await api.utiliserDossier(r.handle);
  } else {
    const copier = await confirmBox('Dossier des données', `Copier le site actuel et ses sauvegardes dans « ${r.name} » ?\n\nL’ancien emplacement n’est pas effacé.`, 'Copier et utiliser ce dossier');
    if (!copier) return;
    await tache(async () => {
      await api.copierVers(r.handle);
      await api.utiliserDossier(r.handle);
    });
  }
  await chargerSite();
  rendre();
  toastOk(`Le dossier des données est maintenant « ${r.name} ».`);
}

async function sectionPublication(c) {
  const conn = await lireConnexion();
  const f = {
    proprietaire: h('input', { type: 'text', value: conn.proprietaire, placeholder: 'ex. : amicale-du-parc' }),
    depot: h('input', { type: 'text', value: conn.depot, placeholder: 'ex. : amicale-du-parc.github.io' }),
    branche: h('input', { type: 'text', value: conn.branche || 'main', style: { width: '140px' } }),
    jeton: h('input', { type: 'password', value: conn.jeton, placeholder: 'github_pat_…', autocomplete: 'off' }),
    memoriser: h('input', { type: 'checkbox', checked: !sessionStorage.getItem(CLE_JETON) }),
  };
  const url = h('a', { target: '_blank', rel: 'noopener' });
  const domaineActuel = await lireDomaine();
  const domaine = h('input', { type: 'text', value: domaineActuel, placeholder: 'ex. : www.mon-amicale.fr (facultatif)' });
  const majUrl = () => {
    const d = domaine.value.trim();
    const n = GitHubSite.nettoyerSaisie(f.proprietaire.value, f.depot.value);
    const u = d ? `https://${d}/` : n.o && n.r ? new GitHubSite.GitHub(n.o, n.r, '').urlSite : '';
    if (u) { url.href = u; url.textContent = u; } else { url.removeAttribute('href'); url.textContent = '(renseignez le nom d’utilisateur et le dépôt)'; }
  };
  domaine.addEventListener('input', majUrl);
  const enregistrerDomaine = async () => {
    const d = domaine.value.trim().replace(/^https?:\/\//i, '').replace(/\/.*$/, '').toLowerCase();
    domaine.value = d;
    if (d && !/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(d)) { toast('Nom de domaine invalide (exemple : www.mon-amicale.fr).', true); return; }
    if (d === domaineActuel) { toast('Aucun changement.'); return; }
    if (d) await api.site.write('CNAME', d + '\n'); else await api.site.remove('CNAME');
    await marquerNonPublie(true);
    majUrl();
    toastOk(d ? 'Domaine enregistré. Publiez, puis réglez le DNS du domaine (documentation GitHub « Managing a custom domain for your GitHub Pages site »).' : 'Domaine personnalisé retiré. Publiez pour l’appliquer.');
  };
  majUrl();
  f.proprietaire.addEventListener('input', majUrl);
  f.depot.addEventListener('input', majUrl);
  const enregistrerConnexion = async () => {
    const n = GitHubSite.nettoyerSaisie(f.proprietaire.value, f.depot.value, f.jeton.value, f.branche.value);
    f.proprietaire.value = n.o; f.depot.value = n.r; f.jeton.value = n.jeton; f.branche.value = n.b;
    await api.kvSet('github', { proprietaire: n.o, depot: n.r, branche: n.b });
    ecrireJeton(n.jeton, f.memoriser.checked);
    majUrl();
    return new GitHubSite.GitHub(n.o, n.r, n.jeton, n.b);
  };
  const tester = async () => {
    const g = await enregistrerConnexion();
    if (!g.o || !g.r || !g.jeton) { toast('Renseignez le nom d’utilisateur, le dépôt et le jeton.', true); return; }
    await tache(async () => {
      majEtat('Test de la connexion…');
      try {
        const info = await g.tester();
        toastOk(`Connexion réussie au dépôt « ${info.full_name || g.r} ».`);
      } catch (e) {
        await alerte('Connexion', (e.code === 401 || e.code === 404) ? await g.diagnostiquer() : GitHubSite.GitHub.message(e));
      } finally { majEtat(); }
    });
  };
  const oublier = async () => {
    if (!(await confirmBox('Oublier le jeton', 'Effacer le jeton GitHub de ce navigateur ?\n\nIl faudra le coller à nouveau pour publier.', 'Effacer'))) return;
    ecrireJeton('', false);
    f.jeton.value = '';
    toastOk('Jeton effacé de ce navigateur.');
  };

  const sauvegardes = await api.listeSauvegardes();
  const derniere = await api.lireDerniereVersion();

  c.append(
    h('h2', null, 'Publication et sauvegardes'),
    h('h4', null, 'Connexion à GitHub'),
    h('div', { class: 'carte' },
      conn.source === 'windows' ? h('p', { class: 'info' }, 'Connexion reprise du fichier configuration.json de la version Windows. Cliquez « Enregistrer et tester la connexion » pour la garder dans cette appli.') : null,
      h('div', { class: 'deux' }, champ('Nom d’utilisateur GitHub', f.proprietaire), champ('Nom du dépôt', f.depot)),
      h('div', { class: 'deux' }, champ('Jeton d’accès', f.jeton), champ('Branche', f.branche)),
      h('label', { class: 'check' }, f.memoriser, 'Mémoriser le jeton dans ce navigateur (sinon, il est oublié à la fermeture de l’appli)'),
      h('p', { class: 'hint' }, 'Le jeton reste dans ce navigateur, sur cet ordinateur : il n’est jamais écrit dans le dossier des données ni envoyé ailleurs qu’à GitHub. Il n’est pas chiffré : utilisez un jeton limité au seul dépôt du site.'),
      h('div', { class: 'actions-g' },
        h('button', { class: 'primary', onclick: tester }, 'Enregistrer et tester la connexion'),
        h('button', { onclick: () => window.open('https://github.com/settings/personal-access-tokens/new', '_blank', 'noopener') }, 'Créer un jeton sur GitHub…'),
        h('button', { class: 'danger', onclick: oublier }, 'Oublier le jeton')),
      h('p', { class: 'hint' }, 'Jeton « fine-grained » : Repository access = Only select repositories (le dépôt du site) ; Permissions : Contents = Read and write, Pages = Read and write ; expiration 1 an.')),
    h('h4', null, 'Mise en ligne'),
    h('div', { class: 'carte' },
      h('p', null, 'Adresse du site : ', url),
      h('div', { class: 'ligne-titre' }, h('label', null, 'Nom de domaine personnalisé'), domaine, h('button', { onclick: enregistrerDomaine }, 'Enregistrer le domaine')),
      h('p', { class: 'hint' }, 'Laissez vide pour utiliser l’adresse github.io. Ce réglage est enregistré dans le fichier CNAME du site, publié avec lui.'),
      h('div', { class: 'actions-g' },
        h('button', { class: 'primary green', onclick: publier }, 'Publier sur GitHub'),
        h('button', { onclick: async () => { await enregistrerConnexion(); const g = await gh(); if (g && await recupererDepuisGitHub(g)) rendre(); } }, 'Récupérer le site depuis GitHub')),
      h('div', { id: 'progression', class: 'progression', hidden: true },
        h('div', { class: 'prog-barre' }, h('div')), h('div', { class: 'prog-texte' })),
      h('p', { class: 'hint' }, 'Seuls les fichiers modifiés sont envoyés. Le dépôt GitHub reçoit exactement le contenu du site : un fichier présent seulement sur GitHub est retiré.')),
    h('h4', null, 'Sauvegardes'),
    h('div', { class: 'carte' },
      h('p', { class: 'hint' }, `Une sauvegarde est faite automatiquement à chaque publication (« dernière version »). Les ${20} sauvegardes les plus récentes sont gardées dans le dossier « sauvegardes ».`),
      h('p', null, `${sauvegardes.length} sauvegarde(s)` + (sauvegardes.length ? `, la plus récente : ${formatNomSauvegarde(sauvegardes[0])}` : '') + (derniere ? '. Dernière version publiée disponible.' : '.')),
      h('div', { class: 'actions-g wrap' },
        h('button', { onclick: sauvegarderMaintenant }, 'Sauvegarder maintenant'),
        h('button', { onclick: revenirDerniere }, 'Revenir à la dernière version publiée'),
        h('button', { onclick: restaurerSauvegarde }, 'Restaurer une sauvegarde…'),
        h('button', { onclick: () => importerSauvegarde() }, 'Importer une sauvegarde (.zip)…'),
        h('button', { onclick: exporterCopie }, 'Exporter une copie (.zip)…'))),
    h('h4', null, 'Dossier des données'),
    h('div', { class: 'carte' },
      h('p', null, api.storageKind() === 'folder'
        ? ['Le site et ses sauvegardes sont dans le dossier ', h('b', null, api.storageLabel()), ' (sous-dossiers « site » et « sauvegardes »).']
        : ['Le site et ses sauvegardes sont gardés dans ', h('b', null, 'ce navigateur'), '. Exportez régulièrement une copie (.zip), ou choisissez un dossier.']),
      api.dossierPossible ? h('div', { class: 'actions-g' }, h('button', { onclick: changerDossier }, 'Choisir un autre dossier…')) : null,
      h('p', { class: 'hint' }, 'N’ouvrez pas le même dossier dans deux applis en même temps (par exemple la version Windows et cette appli) : la dernière écriture l’emporte.')),
    h('p', { class: 'version' }, `${APP_NOM}, version web ${VERSION}`));
}

// ---------------------------------------------------------------------------
// Aperçu

async function apercu(page = 'index.html') {
  if (state.sauverFormulaire) { const f = state.sauverFormulaire; state.sauverFormulaire = null; await f(true); }
  const fen = window.open('', '_blank');
  try {
    const base = await api.preparerApercu();
    const u = base + page;
    if (fen) fen.location.href = u; else window.open(u, '_blank');
  } catch (e) {
    fen?.close();
    await alerte('Aperçu', errTexte(e));
  }
}

// ---------------------------------------------------------------------------
// Premier lancement : aucun site dans le dossier des données

function premierLancement() {
  return new Promise((resolve) => {
    modal((box, close) => {
      const err = h('p', { class: 'gate-err' });
      const fin = () => { close(); resolve(); };
      box.append(
        h('img', { class: 'gate-logo', src: 'icons/icon-192.png', alt: '' }),
        h('h2', null, 'Bienvenue !'),
        h('p', null, api.storageKind() === 'folder'
          ? ['Aucun site n’est encore présent dans le dossier ', h('b', null, api.storageLabel()), '. Comment voulez-vous commencer ?']
          : 'Aucun site n’est encore présent dans ce navigateur. Comment voulez-vous commencer ?'),
        err,
        h('div', { class: 'big' },
          h('button', { class: 'primary', onclick: async () => { if (await importerSauvegarde({ premierLancement: true })) fin(); } },
            'Importer une sauvegarde (.zip)…', h('small', null, 'Un fichier « derniere_version.zip » ou « site_….zip » venant d’un autre ordinateur ou d’une clé USB. Une archive « Download ZIP » de GitHub est aussi acceptée.')),
          h('button', { onclick: () => formulaireGitHubDepart(fin) },
            'Récupérer le site depuis GitHub', h('small', null, 'Le site est déjà en ligne sur GitHub Pages.')),
          h('button', { onclick: () => formulaireNouveauSite(fin) },
            'Créer un nouveau site', h('small', null, 'Site vierge, à compléter dans l’appli.'))));
    });
  });
}

function formulaireNouveauSite(fin) {
  modal((box, close) => {
    const nom = h('input', { type: 'text', placeholder: 'Amicale des locataires de la résidence…' });
    const adresse = h('input', { type: 'text' });
    const email = h('input', { type: 'email' });
    const err = h('p', { class: 'gate-err' });
    const ok = h('button', { class: 'primary' }, 'Créer le site');
    ok.addEventListener('click', async () => {
      if (!nom.value.trim()) { err.textContent = 'Indiquez le nom de l’amicale.'; return; }
      const mail = email.value.trim();
      if (mail && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(mail)) { err.textContent = 'L’adresse e-mail semble invalide.'; return; }
      ok.disabled = true;
      try {
        await api.remplacerSite(await api.fichiersDuModele());
        await chargerSite();
        D().mentions.association = nom.value.trim();
        D().mentions.adresse = adresse.value.trim();
        D().contact = mail;
        await enregistrer();
        close();
        fin();
        toastOk('Site créé. Complétez l’accueil, puis publiez.');
      } catch (e) {
        err.textContent = 'Création impossible : ' + errTexte(e);
        ok.disabled = false;
      }
    });
    box.append(h('h2', null, 'Nouveau site'),
      champ('Nom de l’amicale *', nom),
      champ('Adresse du siège', adresse, 'Facultatif.'),
      champ('E-mail de contact de l’amicale', email, 'Facultatif.'),
      h('p', { class: 'hint' }, 'Ces informations apparaissent en bas de chaque page et dans les mentions légales. Elles restent modifiables ensuite.'),
      err,
      h('div', { class: 'actions' }, h('button', { onclick: close }, 'Retour'), ok));
    setTimeout(() => nom.focus(), 50);
  });
}

function formulaireGitHubDepart(fin) {
  modal(async (box, close) => {
    const conn = await lireConnexion();
    const o = h('input', { type: 'text', value: conn.proprietaire });
    const r = h('input', { type: 'text', value: conn.depot, placeholder: 'ex. : amicale-du-parc.github.io' });
    const b = h('input', { type: 'text', value: conn.branche || 'main' });
    const j = h('input', { type: 'password', value: conn.jeton, placeholder: 'github_pat_…', autocomplete: 'off' });
    const err = h('p', { class: 'gate-err' });
    const ok = h('button', { class: 'primary' }, 'Récupérer le site');
    ok.addEventListener('click', async () => {
      const n = GitHubSite.nettoyerSaisie(o.value, r.value, j.value, b.value);
      if (!n.o || !n.r) { err.textContent = 'Indiquez le nom d’utilisateur et le nom du dépôt.'; return; }
      await api.kvSet('github', { proprietaire: n.o, depot: n.r, branche: n.b });
      if (n.jeton) ecrireJeton(n.jeton, true);
      ok.disabled = true;
      const g = new GitHubSite.GitHub(n.o, n.r, n.jeton, n.b);
      if (await recupererDepuisGitHub(g, { sansConfirmation: true })) { close(); fin(); } else ok.disabled = false;
    });
    box.append(h('h2', null, 'Récupérer le site depuis GitHub'),
      conn.source === 'windows' ? h('p', { class: 'info' }, 'Connexion reprise du fichier configuration.json de la version Windows.') : '',
      h('div', { class: 'deux' }, champ('Nom d’utilisateur GitHub', o), champ('Nom du dépôt', r)),
      h('div', { class: 'deux' }, champ('Jeton d’accès', j, 'Nécessaire pour publier ensuite. Il reste dans ce navigateur.'), champ('Branche', b)),
      h('div', { id: 'progression', class: 'progression', hidden: true }, h('div', { class: 'prog-barre' }, h('div')), h('div', { class: 'prog-texte' })),
      err,
      h('div', { class: 'actions' }, h('button', { onclick: close }, 'Retour'), ok));
  });
}

// ---------------------------------------------------------------------------
// Démarrage

async function init() {
  await api.ready();
  if (!(await api.site.exists('index.html'))) {
    const z = await api.lireDerniereVersion();
    if (z) {
      await api.restaurerZip(z);
      toastOk('Le site a été restauré à partir de la dernière version sauvegardée.');
    } else {
      await premierLancement();
    }
  }
  await chargerSite();
  state.nonPublie = !!(await api.kvGet('nonPublie'));
  majEtat();
  rendre();

  $('btnPublier').addEventListener('click', publier);
  $('btnApercu').addEventListener('click', () => apercu());
  const menu = $('menu');
  $('btnMenu').addEventListener('click', (e) => { e.stopPropagation(); menu.classList.toggle('hidden'); });
  document.addEventListener('click', () => menu.classList.add('hidden'));
  menu.addEventListener('click', async (e) => {
    const act = e.target.closest('button')?.dataset.act;
    if (!act) return;
    menu.classList.add('hidden');
    if (act === 'publication') allerA('publication');
    if (act === 'sauver') sauvegarderMaintenant();
    if (act === 'exporter') exporterCopie();
    if (act === 'importer') importerSauvegarde();
    if (act === 'restaurer') restaurerSauvegarde();
    if (act === 'dossier') { if (api.dossierPossible) changerDossier(); else toast('Ce navigateur ne permet pas de choisir un dossier. Utilisez Edge ou Chrome sur PC.', true); }
  });
  window.addEventListener('beforeunload', (e) => {
    if (state.occupe || state.sauverFormulaire) { e.preventDefault(); e.returnValue = ''; }
  });

  // Accès pour les tests automatiques
  window.__editeur = { state, enregistrer, chargerSite, ajouter, modifier, archiver, mettreAJourPages, actifsOrdonnes };
}

init().catch((e) => toast('Erreur au démarrage : ' + errTexte(e), true));
