# Portée

Bibliothèque personnelle de partitions de guitare : importer des PDF et des images, les organiser, et les lire pendant que l’on joue (défilement automatique, zoom, plein écran, reprise à la dernière position).

Version 1.0 — application web locale : aucun compte, aucun serveur, aucun service cloud. Les fichiers restent dans le navigateur de l’appareil (IndexedDB).

**Essayer en ligne : [aure58500-pixel.github.io/mediatheque](https://aure58500-pixel.github.io/mediatheque/)** (GitHub Pages). Les partitions importées sur ce site restent dans votre navigateur : elles ne sont envoyées nulle part.

---

## Sommaire

1. [Fonctionnalités](#fonctionnalités)
2. [Démarrage](#démarrage)
3. [Utiliser le lecteur](#utiliser-le-lecteur)
4. [Architecture](#architecture)
5. [Stockage local et limites d’IndexedDB](#stockage-local-et-limites-dindexeddb)
6. [Brancher un backend ou un stockage S3](#brancher-un-backend-ou-un-stockage-s3)
7. [Évolution vers une médiathèque](#évolution-vers-une-médiathèque)
8. [Déploiement](#déploiement)
9. [Compatibilité et tests](#compatibilité-et-tests)
10. [Limites connues](#limites-connues)
11. [Crédits](#crédits)

---

## Fonctionnalités

**Importation**
- PDF, PNG, JPG et JPEG ; plusieurs fichiers à la fois ; glisser-déposer n’importe où dans la fenêtre ou sélection classique (photothèque sur téléphone).
- Analyse avant validation : vrai format vérifié par les premiers octets (un `.pdf` renommé est refusé), nombre de pages, aperçu de la première page, taille.
- Titre et artiste proposés à partir du nom de fichier (`Artiste - Titre.pdf`) et des métadonnées PDF, modifiables avant import ; « Appliquer à tous » pour l’artiste.
- Ajout direct à une collection existante ou nouvelle.
- Détection des doublons (empreinte SHA-256) : avertissement si le fichier est déjà dans la bibliothèque, second exemplaire écarté s’il est déposé deux fois.
- Erreurs explicites : format non pris en charge, fichier vide, plus de 100 Mo, PDF endommagé ou protégé par mot de passe, stockage plein.
- Barre de progression réelle (octets lus puis enregistrés).

**Bibliothèque, favoris, collections**
- Grille avec aperçu de la première page, ou liste (collections, pages, date d’ajout).
- Recherche instantanée insensible aux accents, tri (ajout, consultation, titre, artiste, pages), filtres (favoris, type de fichier, collection). L’état est dans l’URL.
- Favoris par l’étoile ou le menu d’actions.
- Collections : création, renommage, suppression (les partitions sont conservées), gestion des membres, import direct dans une collection.
- Menu d’actions : ouvrir, modifier, favoris, collections, retirer de la collection, télécharger l’original, supprimer (avec confirmation).

**Lecteur**
- Rendu PDF net à la densité de l’écran (PDF.js), images en pleine résolution.
- Défilement vertical continu, ajustement à la largeur ou à la page entière, zoom 50–400 % (boutons, clavier, Ctrl/⌘ + molette, pincement sur trackpad ou écran tactile) qui garde le point visé sous le doigt.
- Défilement automatique réglable de 1 à 30 par pas de 0,5. La vitesse est relative à la hauteur de page : le niveau 10 fait défiler une page par minute, sur téléphone comme sur grand écran et à n’importe quel zoom. Chaque partition mémorise sa vitesse.
- Compte à rebours optionnel (3, 5 ou 10 s) avant le défilement.
- Commandes discrètes qui disparaissent après quelques secondes d’inactivité ; toucher la partition les fait réapparaître.
- Plein écran (si le navigateur le permet), écran maintenu allumé (Wake Lock), mode sombre avec pages originales ou inversées.
- Reprise automatique à la dernière position (page, position dans la page, zoom).
- Raccourcis clavier compatibles avec les pédales tourne-pages Bluetooth.

**Paramètres** : thème clair / sombre / automatique, affichage et tri par défaut, vitesse par défaut, compte à rebours, ajustement, apparence des pages en mode sombre, masquage des commandes et délai, reprise de position, écran allumé, espace utilisé, protection contre l’effacement, suppression de toutes les données.

---

## Démarrage

Prérequis : **Node.js 22.22 ou plus récent** (Node 24 LTS recommandé) et npm.

```bash
npm install          # installe les dépendances
npm run dev          # serveur de développement : http://localhost:5173
npm run build        # vérification TypeScript + build de production dans dist/
npm run preview      # sert dist/ : http://localhost:4173
```

Vérifications :

```bash
npm run typecheck    # TypeScript (tsc -b)
npm run lint         # oxlint, échoue au moindre avertissement
npm run check        # les deux, puis le build de production
```

Le site doit être servi en **HTTPS ou depuis `localhost`** pour profiter de toutes les fonctions : détection des doublons (`crypto.subtle`) et écran maintenu allumé (Wake Lock) n’existent pas sur une adresse `http://` du réseau local. Le reste fonctionne.

---

## Utiliser le lecteur

| Action | Clavier | Tactile / souris |
| --- | --- | --- |
| Lancer / mettre en pause le défilement | `Espace` | bouton lecture |
| Avancer d’un écran (s’arrête au début de la page suivante, ne saute jamais de mesure) | `↓` `→` `Page ↓` | glisser |
| Revenir en arrière | `↑` `←` `Page ↑` | glisser |
| Première / dernière page | `Début` / `Fin` | — |
| Aller à une page | — | toucher « 3 / 12 » |
| Accélérer / ralentir | `Maj + ↑` / `Maj + ↓` | boutons `−` `+`, réglage fin en touchant la vitesse |
| Zoom | `+` / `−`, `Ctrl/⌘ + molette` | pincer |
| Revenir à l’ajustement | `0` | toucher le pourcentage |
| Plein écran | `F` | bouton en haut à droite |
| Afficher les raccourcis | `?` | — |

Les pédales Bluetooth envoient en général les flèches ou Page ↑ / Page ↓ : elles avancent et reculent d’un écran.

---

## Architecture

React 19, TypeScript, Vite 8, Tailwind CSS 4, Motion, Lucide, PDF.js 6 (build « legacy »), Radix UI (accessibilité des dialogues, menus, curseurs), TanStack Query (cache des données asynchrones), React Router, `idb` (IndexedDB), Sonner (notifications).

```
src/
├── app/                 Coquille : routes, mise en page, barre latérale, navigation mobile, pages d’erreur
├── components/          Composants partagés (en-têtes, états vides, logo)
│   └── ui/              Système de design : boutons, champs, dialogues, menus, curseur, interrupteur…
├── features/            Une fonctionnalité par dossier
│   ├── home/            Accueil (recherche, reprise de lecture, ajouts récents, favoris)
│   ├── library/         Bibliothèque (filtres et tri dans l’URL)
│   ├── favorites/       Favoris
│   ├── collections/     Collections et détail d’une collection
│   ├── import/          Analyse des fichiers, file d’import, glisser-déposer, dialogue
│   ├── reader/          Lecteur : géométrie, rendu PDF, zoom, défilement, commandes
│   ├── scores/          Cartes, lignes, grilles, menus d’actions partagés
│   ├── dialogs/         Dialogues partagés (modifier, supprimer, collections)
│   └── settings/        Paramètres
└── lib/
    ├── storage/         Contrats de stockage + implémentation IndexedDB
    ├── data/            Hooks TanStack Query (lecture et mutations)
    ├── settings/        Préférences (localStorage, validées au chargement)
    ├── pdf/             Chargement à la demande de PDF.js
    └── …                Formatage, recherche, identifiants, utilitaires
```

Principes :

- **L’interface ne connaît pas IndexedDB.** Les composants passent par des hooks (`lib/data`), qui appellent l’interface `LibraryStorage` (`lib/storage/types.ts`) fournie par `StorageProvider`. Le seul endroit qui choisit l’implémentation est `createLibraryStorage()` dans `lib/storage/index.ts`.
- **Métadonnées et fichiers sont séparés.** Les métadonnées (titre, collections, position de lecture…) et les fichiers binaires (`BlobStore`) passent par deux contrats distincts. Les fichiers sont adressés par des clés au format S3 : `scores/<id>/original`, `scores/<id>/thumbnail`.
- **Chargement à la demande.** Le lecteur, PDF.js, le dialogue d’import, les paramètres et les animations sont dans des fichiers séparés, téléchargés seulement quand on en a besoin.
- **Lecteur.** La géométrie des pages est calculée dans `features/reader/layout.ts` et reproduite en CSS avec une seule variable d’échelle (`--s`) : un zoom ne modifie qu’une propriété, sans nouveau rendu React. Les pages hors de l’écran libèrent leur canvas : sur un PDF de 160 pages, deux canvas au plus existent en même temps.
- **Palette verrouillée.** La palette Tailwind par défaut est supprimée (`src/index.css`) : seules les teintes noir, blanc et gris du thème existent, aucune couleur ne peut apparaître par erreur.

---

## Stockage local et limites d’IndexedDB

Base IndexedDB `portee`, version 1 :

| Magasin | Contenu |
| --- | --- |
| `scores` | métadonnées des partitions (index par empreinte et par collection) |
| `collections` | collections |
| `blobs` | fichiers originaux et vignettes (clés `scores/<id>/…`) |

Les préférences sont dans `localStorage` (clé `portee:settings`).

**À savoir avant de s’y fier au quotidien :**

- **Les données appartiennent à un navigateur sur un appareil.** Rien n’est synchronisé : Chrome et Safari, ou l’ordinateur et le téléphone, ont chacun leur bibliothèque.
- **Effacer les données du site les supprime définitivement** (« Effacer l’historique », « Données de site », nettoyeurs). En navigation privée, tout disparaît à la fermeture de la fenêtre.
- **Le navigateur peut effacer seul les données d’un site** quand l’espace disque manque, en commençant par les sites les moins récemment utilisés ([MDN](https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria)). Le bouton **Paramètres › Stockage › Protection contre l’effacement** demande le mode persistant (`navigator.storage.persist()`), qui exclut le site de ce nettoyage. Chrome et Firefox l’accordent selon leurs propres critères ; Firefox peut demander une autorisation.
- **Safari est plus strict.** Son anti-pistage peut effacer tout le stockage d’un site après 7 jours d’utilisation de Safari sans interaction avec ce site. Depuis Safari 17, un site peut utiliser jusqu’à 60 % du disque, et le mode persistant est accordé selon des critères comme l’ajout à l’écran d’accueil ([WebKit](https://webkit.org/blog/14403/updates-to-storage-policy/)). Sur iPhone et iPad, **ajouter le site à l’écran d’accueil** est la meilleure protection.
- **Quotas.** L’espace utilisé et disponible est affiché dans les paramètres. Si le stockage est plein, l’import s’arrête avec un message clair et rien n’est enregistré à moitié.
- **Gardez vos fichiers originaux** ailleurs (dossier, disque, cloud) tant que la bibliothèque n’est que locale. Chaque partition peut être re-téléchargée depuis son menu.

Fiabilité vérifiée : les fichiers et la position de lecture survivent au rechargement et au redémarrage du navigateur (profil sur disque). Une écriture qui échoue (stockage plein) ne laisse ni partition incomplète ni fichier orphelin. La suppression efface aussi les fichiers.

---

## Brancher un backend ou un stockage S3

Rien dans l’interface n’est à modifier.

1. **Fichiers sur un stockage objet compatible S3** (AWS S3, Cloudflare R2, MinIO, Scaleway…) : écrire une classe qui implémente `BlobStore` (`put`, `get`, `delete`, `clear`), par exemple avec des URL pré-signées délivrées par votre API, puis la passer à `IndexedDbLibraryStorage` à la place d’`IndexedDbBlobStore`. Les clés sont déjà au format objet.
2. **Métadonnées sur un serveur** : implémenter `LibraryStorage` en appelant votre API (REST ou GraphQL), puis la renvoyer depuis `createLibraryStorage()`. Les erreurs doivent être converties en `StorageError` (`not-found`, `quota-exceeded`, `unavailable`, `conflict`) pour garder les messages actuels.
3. Les hooks TanStack Query gèrent déjà le caractère asynchrone (états de chargement, mises à jour optimistes, invalidation). Pour un serveur, retirer `networkMode: 'always'` dans `lib/data/queryClient.ts` afin de profiter de la gestion hors ligne.

Pour une synchronisation multi-appareils, une approche simple consiste à garder IndexedDB comme cache local et à synchroniser avec le serveur en arrière-plan. Ce n’est pas implémenté.

---

## Évolution vers une médiathèque

Le projet reste volontairement centré sur les partitions de guitare. La structure permet d’ajouter d’autres types de contenus (films, séries, musique, livres, photos, documents) sans reconstruire le site :

- **Navigation** : les sections sont décrites dans `app/navigation.ts` et les routes dans `app/router.tsx`. Une nouvelle section, c’est une entrée et une route.
- **Fonctionnalités** : chaque type de contenu aurait son dossier dans `features/`, avec sa propre page de consultation. Le lecteur de partitions est l’équivalent spécialisé de ce qu’un lecteur vidéo ou une liseuse serait pour leur type.
- **Stockage** : un nouveau type ajoute un contrat dans `lib/storage/types.ts` et un magasin IndexedDB via une migration versionnée (`if (oldVersion < 2) { … }` dans `indexeddb/database.ts`). Les fichiers réutilisent le même `BlobStore`, sous un autre préfixe de clé (`movies/<id>/…`).
- **Interface** : boutons, dialogues, menus, champs, états vides, vignettes à chargement différé et thème clair/sombre sont génériques et réutilisables tels quels.
- **Nom** : il est centralisé dans `lib/config.ts` (`APP_NAME`), en plus du titre de `index.html` et de `public/favicon.svg`.

Les collections ne référencent aujourd’hui que des partitions (`collectionIds` sur chaque partition). Des collections mixtes demanderaient une table de liaison générique : c’est la seule évolution de modèle prévisible.

---

## Déploiement

`npm run build` produit un site statique dans `dist/`, hébergeable partout (Netlify, Vercel, Cloudflare Pages, S3 + CloudFront, Nginx…). Aucun choix d’hébergement n’est imposé, mais deux points sont à respecter :

- **Retour vers `index.html`** pour les adresses inconnues (application monopage) : sans cette règle, recharger `/bibliotheque` renvoie une erreur 404. `npm run preview` le fait déjà.
- **HTTPS** (voir [Démarrage](#démarrage)).

### GitHub Pages

Le site public est à l’adresse `https://aure58500-pixel.github.io/mediatheque/`. Le workflow [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) le reconstruit et le publie à chaque modification de `main` (source « GitHub Actions » dans Settings → Pages). Chaque pull request est vérifiée (TypeScript, lint, build) sans être publiée.

Il faut toujours publier le **build** (`dist/`), jamais les fichiers du dépôt tels quels : le `index.html` du dépôt pointe vers `/src/main.tsx`, que le navigateur ne sait pas exécuter, ce qui donne un écran blanc.

GitHub Pages impose deux adaptations, activées par la variable `GITHUB_PAGES=true` au moment du build :

- **Sous-chemin** : le site vit sous `/mediatheque/`. La base Vite devient `/<nom du dépôt>/` (lue dans `GITHUB_REPOSITORY`, fournie par GitHub Actions, `mediatheque` par défaut). Le routeur, les ressources, le worker et les fichiers de PDF.js utilisent tous cette base.
- **Liens directs** : GitHub Pages ne sait pas renvoyer les adresses inconnues vers `index.html`. Le build publie donc aussi `index.html` sous le nom `404.html` : ouvrir ou recharger `/mediatheque/bibliotheque` démarre l’application normalement.

Pour un autre sous-dossier ou un domaine personnalisé, `BASE_PATH` remplace la base calculée (`BASE_PATH=/` pour un domaine à la racine). Les données IndexedDB sont propres à chaque origine : la bibliothèque créée sur `localhost` n’apparaît pas sur le site en ligne, et inversement.

---

## Compatibilité et tests

Navigateurs visés (contraints par PDF.js « legacy ») : Chrome / Edge 125+, Firefox ESR, **Safari 18+** sur macOS, iPadOS et iOS ([FAQ PDF.js](https://github.com/mozilla/pdf.js/wiki/Frequently-Asked-Questions)).

Tests réalisés avec **Chromium sans interface (Playwright)**, sur de vraies partitions du [Mutopia Project](https://www.mutopiaproject.org/) :

- bureau 1440 × 900, tablette 820 × 1180 et 1180 × 820 (émulation tactile), téléphone 390 × 844 (émulation tactile, densité 3) ;
- import par sélection et par glisser-déposer ; erreurs (faux PDF, fichier vide, GIF, TXT, PDF tronqué, fichier de 101 Mo) ; doublons ; stockage plein simulé ;
- PDF de 160 pages et 45 Mo : premier rendu en moins de 0,4 s, deux canvas en mémoire au plus, 20 s de défilement automatique sans image saccadée ;
- vitesse mesurée à 0,2 % près de la valeur attendue ; zoom par pincement ; plein écran ; masquage des commandes ; compte à rebours ;
- persistance après redémarrage complet du navigateur.

**Non testés sur appareil réel** : Safari (macOS, iPhone, iPad), Firefox, et le pincement sur un vrai écran tactile (émulé ici par des événements tactiles). Une vérification rapide sur un iPad avant un usage sur scène est recommandée.

---

## Limites connues

- Données locales à un navigateur, sans sauvegarde automatique ni synchronisation (voir [Stockage local](#stockage-local-et-limites-dindexeddb)).
- Taille maximale de 100 Mo par fichier, pour rester confortable en mémoire sur téléphone.
- PDF protégés par mot de passe non pris en charge.
- Une image importée devient une partition d’une page : plusieurs photos ne peuvent pas encore être regroupées en une seule partition.
- Le plein écran n’existe pas sur iPhone (limite de Safari) : le bouton y est masqué, et le masquage automatique des commandes offre un affichage épuré.
- À la densité 1 (écrans non Retina), la position de défilement est arrondie au pixel par le navigateur : aux vitesses lentes, le défilement avance par pas d’un pixel.
- Le texte des PDF n’est pas sélectionnable (rendu en image, plus rapide et inutile pour une partition).

---

## Crédits

- [PDF.js](https://mozilla.github.io/pdf.js/) — Mozilla, licence Apache 2.0.
- [Inter](https://rsms.me/inter/) — Rasmus Andersson, licence SIL Open Font.
- [Lucide](https://lucide.dev/) — licence ISC. [Radix UI](https://www.radix-ui.com/) — licence MIT.
- Partitions utilisées pour les tests (non incluses) : [Mutopia Project](https://www.mutopiaproject.org/), domaine public / Creative Commons.
