# Portée

Médiathèque personnelle et privée : films, séries, musique, albums et playlists, livres numériques, livres audio, partitions, photos, vidéos personnelles et documents, sur ordinateur, tablette et téléphone.

Un seul code, deux éditions :

| | Édition cloud (Google Cloud) | Édition locale (GitHub Pages) |
| --- | --- | --- |
| Contenus | toutes les catégories | partitions (PDF, images) |
| Fichiers | bucket Cloud Storage privé à Paris | navigateur de l’appareil (IndexedDB) |
| Comptes | connexion Google, accès sur liste d’autorisation | aucun |
| Synchronisation | entre tous vos appareils | aucune |
| Adresse | `https://<projet>.web.app` après déploiement | [aure58500-pixel.github.io/mediatheque](https://aure58500-pixel.github.io/mediatheque/) |

L’édition est choisie au moment du build : la configuration Firebase présente (`VITE_FIREBASE_*`) donne l’édition cloud, sinon l’édition locale. Le site GitHub Pages reste en place tant que la version Google Cloud n’est pas validée.

**État** : l’édition cloud est développée et testée de bout en bout sur les émulateurs Firebase. Elle n’est **pas encore déployée** : la mise en production demande votre compte Google et l’activation de la facturation, voir [docs/DEPLOIEMENT.md](docs/DEPLOIEMENT.md).

---

## Sommaire

1. [Fonctionnalités de l’édition cloud](#fonctionnalités-de-lédition-cloud)
2. [Architecture et sécurité](#architecture-et-sécurité)
3. [Coûts](#coûts)
4. [Développement](#développement)
5. [Tests](#tests)
6. [Mise en production, migration, restauration](#mise-en-production-migration-restauration)
7. [Lecteur de partitions](#lecteur-de-partitions)
8. [Édition locale (GitHub Pages)](#édition-locale-github-pages)
9. [Limites connues](#limites-connues)
10. [Crédits](#crédits)

---

## Fonctionnalités de l’édition cloud

**Import**
- Glisser-déposer n’importe où dans la fenêtre, ou sélection de fichiers ; plusieurs fichiers à la fois, de toutes catégories.
- Format réel détecté d’après le contenu (un fichier texte renommé `.mp4` est reconnu comme texte), vérifié une seconde fois par le serveur après l’envoi.
- Analyse dans le navigateur : durée, résolution, codecs, pistes audio et sous-titres intégrés (MediaInfo) ; étiquettes ID3 et pochettes ; chapitres des M4B ; titre, auteur et couverture des EPUB ; première page des PDF ; date et appareil des photos (EXIF) ; noms « Série S01E02 » regroupés en séries et saisons ; sous-titres SRT ou VTT déposés avec la vidéo.
- Doublons signalés avant l’envoi, avec « Importer quand même ».
- Envoi direct vers Cloud Storage, par morceaux, avec progression, débit et temps restant ; pause, reprise et annulation ; reprise au dernier octet reçu après une coupure réseau ou un onglet fermé. Fichiers jusqu’à 100 Go.

**Films et séries**
- Lecture en streaming depuis Cloud Storage (requêtes HTTP Range) : démarrage immédiat et avance rapide n’importe où, même dans un fichier de plusieurs Go.
- Reprise à la dernière position, sur n’importe quel appareil ; liste « Reprendre » sur l’accueil ; « À regarder ».
- Épisode suivant avec compte à rebours, saisons, épisodes vus.
- Sous-titres, choix de la piste audio, vitesse de lecture, image dans l’image, plein écran, raccourcis clavier (Espace/K, J/L, flèches, F, P, C, M, Maj+N).
- MP4, WebM et MOV partout ; MKV selon le navigateur. Pour un format non lisible : téléchargement de l’original, ou conversion par la Transcoder API (désactivée par défaut, coût affiché et confirmé à chaque fois).

**Musique** : morceaux, albums, artistes, playlists (ordre modifiable), favoris, file d’attente (« Lire ensuite », « Ajouter à la file »), aléatoire, répétition, pochettes, mini-lecteur persistant pendant la navigation, lecteur plein écran, commandes de l’écran verrouillé et des casques (Media Session).

**Livres** : EPUB (pagination, sommaire, marque-pages, taille du texte, thèmes clair, sépia et sombre, progression) et PDF (zoom, ajustement, pages sombres) ; reprise à la page quittée sur tous les appareils.

**Livres audio** : chapitres, vitesse de 0,75× à 3×, reculer de 15 s et avancer de 30 s, minuteur de sommeil (durée ou fin de chapitre, avec fondu), reprise.

**Partitions** : l’application de partitions d’origine au complet (défilement automatique, compte à rebours, zoom, pédales Bluetooth), avec ses fichiers dans le cloud.

**Photos** : classement par mois de prise de vue, visionneuse (clavier, balayage, zoom au double-clic, informations EXIF).

**Vidéos personnelles et documents** : lecture des vidéos, affichage des PDF, images et textes ; autres formats téléchargés.

**Partout** : recherche dans toute la médiathèque, favoris, collections, renommage et modification des informations, téléchargement de l’original par lien temporaire, corbeille de 30 jours (restauration, suppression définitive), préférences synchronisées, thème clair ou sombre, sauvegarde des métadonnées en JSON, migration des partitions de l’édition locale.

## Architecture et sécurité

Firebase Hosting (site), Firebase Authentication (Google), Firestore et Cloud Storage à Paris (europe-west9), Cloud Functions 2e génération pour les opérations sensibles, Transcoder API en option. Les fichiers vont directement du navigateur à Cloud Storage, et inversement : ils ne transitent jamais par un serveur.

- Médiathèque fermée par défaut : seules les adresses de la liste d’autorisation reçoivent l’accès, vérifié par le serveur et par les règles de sécurité.
- Chaque utilisateur n’accède qu’à ses données ; aucun fichier public, aucun lien permanent (URL signées de 6 heures pour la lecture, 10 minutes pour le téléchargement).
- Aucun secret ni clé de compte de service, ni dans le code ni dans le dépôt.

Détails, modèle de données et correspondance avec l’architecture AWS prévue au départ : [docs/ARCHITECTURE-GCP.md](docs/ARCHITECTURE-GCP.md).

## Coûts

Le stockage (0,023 $ par Go et par mois à Paris) et le transfert sortant (0,12 $ par Go lu) représentent plus de 99 % de la facture. Le reste (Firestore, fonctions, hébergement) tient dans les quotas gratuits pour un foyer.

| Volume stocké | Streaming par mois | Estimation mensuelle (HT) |
| --- | ---: | ---: |
| 100 Go | 25 Go | 5,28 $ |
| 1 To | 121 Go | 38,28 $ |
| 5 To | 383 Go | 164,75 $ |
| 20 To | 833 Go | 575,50 $ |

Tous les scénarios (100 Go à 20 To), la simulation du streaming, la conversion vidéo et les alertes de budget : [docs/COUTS.md](docs/COUTS.md). Recalcul : `npm run costs -- --stockage 3000 --streaming 400`.

## Développement

Prérequis : Node.js 24, npm ; Java 21 ou plus pour les émulateurs Firebase ; ffmpeg pour les tests de bout en bout.

```bash
npm ci && npm ci --prefix functions

npm run dev              # édition locale : http://localhost:5173
npm run emulators        # émulateurs Firebase (Auth, Firestore, Storage, Functions, Hosting)
npm run dev:cloud        # édition cloud branchée sur les émulateurs (dans un second terminal)
```

Les émulateurs utilisent le projet fictif `demo-portee` : aucune ressource Google Cloud n’est contactée. Pour vous autoriser dans l’édition cloud locale : `FIRESTORE_EMULATOR_HOST=127.0.0.1:8085 FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 npm run access -- allow vous@example.com --project demo-portee`.

| Commande | Rôle |
| --- | --- |
| `npm run typecheck` | TypeScript : application, tests, outils et fonctions |
| `npm run lint` | oxlint, échoue au moindre avertissement |
| `npm run build` | build de l’édition locale (`dist/`) |
| `npm run build:cloud` | build de l’édition cloud (après `node infra/web-config.mjs <projet>`) |
| `npm test` | règles de sécurité et fonctions sur émulateurs (Vitest) |
| `npm run test:e2e` | parcours complets dans Chromium sur émulateurs (Playwright) |
| `npm run costs` | estimation des coûts |
| `npm run access` | liste des comptes autorisés |

## Tests

- **`npm test`** (Vitest, émulateurs) : règles Firestore et Storage (isolation, champs autorisés, tailles, types, compteurs en lecture seule), et fonctions (liste d’accès, import préparé puis reprise après interruption vérifiée par SHA-256, refus d’un contenu non conforme, doublons, URL signées et requêtes Range, isolation, corbeille et purge, quota, conversions verrouillées), script `access.mjs`.
- **`npm run test:e2e`** (Playwright, Chromium, émulateurs, site servi par l’émulateur Hosting avec les en-têtes de production) : connexion et refus d’accès, import de toutes les catégories, film de 600 Mio avec coupure et reprise, streaming et avance rapide par requêtes Range, URL expirée remplacée, tous les lecteurs, synchronisation entre deux appareils, isolation entre comptes, corbeille, migration depuis l’édition locale, puis les écrans principaux sur ordinateur, tablette et téléphone (sans défilement horizontal). Aucune violation de la politique de sécurité du contenu n’est tolérée.
- **CI** (GitHub Actions) : vérification des types et lint, build GitHub Pages, tests sur émulateurs, à chaque pull request.

Le détail de ce qui est vérifié, et de ce qui ne peut l’être qu’en production : [docs/TESTS.md](docs/TESTS.md).

## Mise en production, migration, restauration

- [docs/DEPLOIEMENT.md](docs/DEPLOIEMENT.md) : `infra/setup-gcp.sh` (projet, facturation après confirmation, base et bucket à Paris, comptes de service sans clé, budget et alertes), deux réglages dans la console, puis `infra/deploy.sh`.
- [docs/MIGRATION.md](docs/MIGRATION.md) : copier les partitions de l’édition locale, sans perte et sans doublon.
- [docs/RESTAURATION.md](docs/RESTAURATION.md) : retour arrière du site et des fonctions, récupération d’un fichier supprimé, restauration de Firestore, export complet.

## Lecteur de partitions

| Action | Clavier | Tactile / souris |
| --- | --- | --- |
| Lancer / mettre en pause le défilement | `Espace` | bouton lecture |
| Avancer d’un écran (s’arrête au début de la page suivante) | `↓` `→` `Page ↓` | glisser |
| Revenir en arrière | `↑` `←` `Page ↑` | glisser |
| Première / dernière page | `Début` / `Fin` | — |
| Aller à une page | — | toucher « 3 / 12 » |
| Accélérer / ralentir | `Maj + ↑` / `Maj + ↓` | boutons `−` `+` |
| Zoom | `+` / `−`, `Ctrl/⌘ + molette` | pincer |
| Revenir à l’ajustement | `0` | toucher le pourcentage |
| Plein écran | `F` | bouton en haut à droite |
| Afficher les raccourcis | `?` | — |

Les pédales Bluetooth envoient en général les flèches ou Page ↑ / Page ↓ : elles avancent et reculent d’un écran. La vitesse de défilement est relative à la hauteur de page (le niveau 10 fait défiler une page par minute) et chaque partition mémorise la sienne.

## Édition locale (GitHub Pages)

L’édition locale est l’application de partitions d’origine : aucun compte, aucun serveur, les fichiers restent dans le navigateur (base IndexedDB `portee` : magasins `scores`, `collections`, `blobs`). Elle sert aussi de point de départ à la migration (Paramètres → Sauvegarde → Exporter…).

Le workflow [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) la publie sur GitHub Pages à chaque modification de `main`, avec `GITHUB_PAGES=true` : base `/mediatheque/` et `404.html` pour les liens directs. Il faut toujours publier le build (`dist/`), jamais les fichiers du dépôt : le `index.html` du dépôt pointe vers `/src/main.tsx`, ce qui donne un écran blanc.

À savoir sur le stockage dans le navigateur : les données appartiennent à un navigateur sur un appareil ; effacer les données du site les supprime ; le navigateur peut les effacer quand le disque est plein (Paramètres › Stockage › Protection contre l’effacement réduit ce risque) ; Safari peut effacer le stockage d’un site inutilisé pendant 7 jours. Exportez une sauvegarde régulièrement, ou passez à l’édition cloud.

## Limites connues

- **Production non testée** : tous les tests tournent sur les émulateurs Firebase. L’expiration réelle des URL signées, la signature par IAM, la configuration CORS du bucket, la connexion Google réelle et les quotas réels ne seront vérifiés qu’après le déploiement (liste de contrôle dans [docs/DEPLOIEMENT.md](docs/DEPLOIEMENT.md)).
- **Navigateurs testés** : Chromium uniquement. Safari (macOS, iPhone, iPad) et Firefox ne sont pas testés sur appareil réel.
- **Formats vidéo** : MKV, AVI et HEVC dépendent du navigateur ; la conversion est payante et désactivée par défaut. HEIC ne s’affiche que dans Safari.
- **Hors ligne** : la liste de la médiathèque reste disponible sans réseau dans un onglet déjà ouvert, mais l’application ne se lance pas sans connexion, et les fichiers ne sont pas mis en cache pour une lecture hors ligne.
- **Retrait d’un compte** : effectif au plus tard une heure après (durée de vie du jeton).
- **Une région** : les données sont à Paris, sans réplication dans une autre région ; la protection repose sur la suppression réversible de 7 jours, les sauvegardes Firestore quotidiennes et vos propres exports.
- **Édition locale** : 100 Mo par fichier, PDF protégés par mot de passe non pris en charge, plein écran absent sur iPhone.

## Crédits

- [PDF.js](https://mozilla.github.io/pdf.js/) — Mozilla, Apache 2.0. [epub.js](https://github.com/futurepress/epub.js) — BSD-2-Clause. [hls.js](https://github.com/video-dev/hls.js) — Apache 2.0. [MediaInfo](https://mediaarea.net/fr/MediaInfo) / mediainfo.js — BSD-2-Clause. [exifr](https://github.com/MikeKovarik/exifr) — MIT. [fflate](https://github.com/101arrowz/fflate) — MIT.
- [Inter](https://rsms.me/inter/) — Rasmus Andersson, SIL Open Font License. [Lucide](https://lucide.dev/) — ISC. [Radix UI](https://www.radix-ui.com/) — MIT.
- SDK Firebase et Firebase Admin — Google, Apache 2.0.
- Les médias utilisés par les tests sont générés (`tests/e2e/fixtures.mjs`) : mires, tonalités et textes synthétiques.
