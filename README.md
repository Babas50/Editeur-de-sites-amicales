# Éditeur de sites d'amicales de locataires (version web installable)

Application gratuite pour créer et tenir à jour le site web d'une amicale (ou association) de
locataires, sans connaissances techniques. Le site est hébergé gratuitement sur **GitHub Pages**.
Installable sur PC Windows (Edge ou Chrome). Même fonctionnement que la version Windows (Python),
avec les mêmes fichiers : les deux versions peuvent ouvrir le même dossier des données.

Ce que permet l'appli :

- page d'accueil (titre, texte de présentation, bandeau d'information, e-mail de contact, logo) ;
- zone « Information importante » et affiches « À la une » (JPG, PNG ou PDF, ordre réglable) ;
- gazettes en PDF, lisibles en ligne (les pages sont converties en images dans le navigateur) ;
- archives ;
- page « Mentions légales » générée automatiquement ;
- aperçu du site avant publication ;
- sauvegardes automatiques, restauration, import et export (.zip) ;
- publication sur GitHub en un clic (seuls les fichiers modifiés sont envoyés), nom de domaine personnalisé.

## Installer

1. Ouvrir l'adresse GitHub Pages de ce dépôt dans Edge ou Chrome, sur PC.
2. Cliquer sur l'icône « Installer » dans la barre d'adresse (ou menu ⋯ > Applications > Installer).

Tester sans publier : double-cliquer sur `Tester en local.bat` (Python 3 doit être installé), puis
ouvrir <http://localhost:8765> dans Edge ou Chrome. L'appli peut aussi y être installée.

## Premier lancement

1. **Où enregistrer le site ?**
   - **Choisir un dossier** (recommandé) : par exemple un dossier kDrive ou OneDrive. L'appli y range
     `site\` (le site web) et `sauvegardes\` (les .zip). Si vous utilisez déjà la version Windows,
     choisissez son dossier des données : le site existant est repris tel quel.
   - **Garder le site dans ce navigateur** : les fichiers restent sur cet appareil. Exportez alors
     régulièrement une copie (menu ☰ Plus).
2. Si le dossier ne contient pas de site, l'appli propose :
   - **Importer une sauvegarde (.zip)** : `derniere_version.zip`, `site_….zip`, ou une archive
     « Download ZIP » de GitHub ;
   - **Récupérer le site depuis GitHub** : si le site est déjà en ligne ;
   - **Créer un nouveau site** : nom, adresse et e-mail de l'amicale, puis site vierge (modèle `modele_site`).

Si le dossier `site` a disparu mais que `sauvegardes\derniere_version.zip` existe, le site est restauré automatiquement.

## Créer l'hébergement GitHub Pages (une seule fois)

1. Créez un compte sur <https://github.com> (de préférence avec l'adresse de l'amicale).
2. Créez un dépôt **Public** nommé `VOTRE-NOM.github.io` (ou un autre nom), sans rien cocher d'autre.
3. Créez un jeton : <https://github.com/settings/personal-access-tokens/new>
   - Expiration : 1 an (notez la date) ;
   - Repository access : « Only select repositories », puis le dépôt du site ;
   - Permissions : **Contents** = Read and write, **Pages** = Read and write.
4. Dans l'appli, « Publication et sauvegardes » : nom d'utilisateur, dépôt, jeton,
   « Enregistrer et tester la connexion », puis « Publier sur GitHub ».

## Le jeton GitHub : où il est gardé, et les limites

- Le jeton est enregistré **dans le navigateur** (stockage local de l'appli), sur cet ordinateur seulement.
  Il n'est jamais écrit dans le dossier des données, jamais dans le code, et n'est envoyé qu'à `api.github.com`.
- Case « Mémoriser le jeton » décochée : il est oublié à la fermeture de l'appli (à recoller à chaque session).
- Bouton « Oublier le jeton » pour l'effacer.
- **Limites** : il n'est pas chiffré. Une personne qui utilise votre session Windows peut le lire
  (outils de développement du navigateur). Et le stockage est partagé par toutes les applis publiées à la
  même adresse `https://VOTRE-NOM.github.io/` : une autre appli hébergée sur ce même compte GitHub Pages
  pourrait techniquement le lire. D'où la règle : **un jeton limité au seul dépôt du site, avec expiration**.
  En cas de doute, supprimez-le sur GitHub et créez-en un nouveau.
- Si le dossier contient le `configuration.json` de la version Windows, l'appli en reprend le dépôt et le jeton
  pour pré-remplir la connexion (sans jamais modifier ce fichier).

## Sauvegardes

- À chaque publication, le site est sauvegardé dans `sauvegardes\` ; `derniere_version.zip` sert de point de départ.
- Les 20 sauvegardes les plus récentes sont gardées. « Restaurer une sauvegarde… » revient à l'une d'elles.
- « Exporter une copie (.zip) » enregistre le site où vous voulez (clé USB, autre dossier).
- Les .zip sont au même format que ceux de la version Windows : ils s'importent dans l'une comme dans l'autre.

## Précautions

- N'ouvrez pas le même dossier dans deux applis en même temps : la dernière écriture l'emporte.
- Le dépôt GitHub du **site** est public : n'y mettez aucune donnée personnelle de locataires.
- Le dépôt reçoit exactement le contenu du dossier `site` : un fichier ajouté seulement sur GitHub est retiré à la publication.
- Gardez les fichiers sous 10 Mo (GitHub refuse au-delà de 100 Mo).

## Contenu

`index.html`, `style.css`, `app.js` (interface et contenu du site), `web-api.js` (stockage, sauvegardes,
conversion des PDF), `github.js` (publication), `sw.js` (hors connexion et aperçu), `manifest.webmanifest`,
`modele_site/` (site vierge), `vendor/` (JSZip, PDF.js), `icons/`.
Aucune donnée d'amicale n'est dans ce dépôt (voir `.gitignore`).
