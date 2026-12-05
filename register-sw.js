// Rend l'appli installable et utilisable hors connexion (sauf la publication), et sert l'aperçu du site
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
