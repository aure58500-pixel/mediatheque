# Tests

Tous les tests tournent sur les **émulateurs Firebase** (projet fictif `demo-portee`) : aucune ressource Google Cloud réelle n’est contactée. Ils montrent que le code, les règles de sécurité et les parcours fonctionnent ; ils ne remplacent pas la vérification en production (voir [la liste en fin de document](#ce-qui-ne-peut-être-vérifié-quen-production)).

Dernière exécution complète : 14 décembre 2026, Node.js 24, Chromium 160 (Playwright 1.66), firebase-tools 15.39, Java 25.

| Suite | Commande | Résultat |
| --- | --- | --- |
| Types (application, tests, outils, fonctions) | `npm run typecheck` | aucune erreur |
| Lint | `npm run lint` | 0 avertissement, 0 erreur |
| Builds : édition locale, GitHub Pages, édition cloud, fonctions | `vite build`, `GITHUB_PAGES=true vite build`, `vite build --mode emulator`, `npm --prefix functions run build` | réussis, aucun secret dans les fichiers produits |
| Règles et fonctions (Vitest) | `npm test` | **45 / 45** |
| Parcours complets (Playwright) | `npm run test:e2e` | **75 / 75** (5 min) |

## Règles de sécurité et fonctions (`npm test`)

| Fichier | Tests | Ce qui est vérifié |
| --- | ---: | --- |
| `tests/rules/firestore.test.ts` | 17 | refus sans la revendication d’accès ; un utilisateur ne lit ni n’écrit les données d’un autre ; champs modifiables limités, types et tailles validés ; horodatage serveur imposé ; pierres tombales immuables ; compteurs et configuration en lecture seule |
| `tests/rules/storage.test.ts` | 9 | envoi accepté seulement pour un import préparé, avec la taille et le type annoncés, une seule fois ; vignettes, sous-titres et sauvegardes encadrés ; aucune lecture croisée ; aucune suppression par le client |
| `tests/functions/media.test.ts` | 16 | liste d’accès et revendication ; import préparé, envoi par morceaux **interrompu puis repris**, fichier stocké identique (SHA-256) ; contenu non conforme à son format refusé et effacé ; doublons ; URL de lecture avec **requêtes Range (206)** ; aucune URL pour le média d’un autre ; corbeille, purge, espace utilisé ; quota ; conversions verrouillées |
| `tests/functions/access-script.test.ts` | 3 | `npm run access` : ajout (une seule fois, en minuscules), liste, retrait avec suppression de la revendication et révocation des sessions, adresse invalide refusée |

## Parcours complets (`npm run test:e2e`)

Le site est construit en mode émulateurs et servi par l’**émulateur Hosting avec la configuration de production** (réécritures et en-têtes de sécurité, y compris la CSP, à laquelle seules les adresses des émulateurs sont ajoutées). Toute violation de la CSP fait échouer le test concerné. Les médias de test sont générés par `tests/e2e/fixtures.mjs` (ffmpeg) : film de 601 Mio, épisodes avec sous-titres SRT, WebM, MKV à deux pistes audio, MP3 étiquetés avec pochette, livre audio M4B à chapitres, EPUB, PDF, photos avec EXIF, textes.

| Fichier | Tests | Parcours |
| --- | ---: | --- |
| `01-acces.spec.ts` | 4 | écran de connexion (y compris sur un lien profond), compte non autorisé refusé par l’interface **et** par le backend appelé directement, propriétaire accepté, déconnexion et reconnexion |
| `02-imports.spec.ts` | 11 | import dans chaque catégorie par le vrai sélecteur de fichiers ; titre, année, durée, codecs ; épisodes regroupés en série ; SRT converti et stocké ; MKV signalé ; étiquettes ID3 avec accents, pochettes, albums ; chapitres M4B ; EPUB et PDF ; partitions ; EXIF ; format réel détecté (texte renommé `.mp4`) ; doublon écarté ; glisser-déposer ; chaque fichier stocké vérifié par SHA-256 |
| `03-lecture.spec.ts` | 14 | film en streaming par URL signée, avance au clavier, vitesse, reprise ; sous-titres affichés, épisode suivant, épisode vu ; WebM, MKV ; musique (file d’attente, mini-lecteur, Media Session, lecture pendant la navigation, lecteur plein écran) ; playlists et favoris ; livre audio (vitesse, minuteur, chapitres, reprise après rechargement) ; EPUB (pages, sommaire, marque-page, taille, thème sombre, reprise) ; PDF repris à la même page ; partitions ; photos ; textes ; modification, favoris, « À regarder », recherche ; original téléchargé identique (lien de 10 minutes) ; conversion verrouillée avec estimation |
| `04-grand-film.spec.ts` | 3 | film de 601 Mio envoyé à 25 Mio/s, **onglet rechargé à 33 %**, import signalé comme interrompu, **reprise à l’octet 209 500 000** (52 morceaux envoyés ensuite), fichier identique ; lecture en 3,4 s depuis le clic, avance à 75 % par requêtes Range (toutes en 206) ; **URL expirée** (refus 403 simulé) remplacée et lecture poursuivie |
| `05-synchronisation.spec.ts` | 4 | ordinateur + téléphone sur le même compte : favori, import et préférences visibles sur l’autre appareil sans recharger ; lecture commencée sur l’ordinateur reprise au même endroit sur le téléphone |
| `06-isolation.spec.ts` | 2 | un autre compte autorisé a une médiathèque vide ; avec son jeton, lecture d’un original, d’une vignette, liste du dossier, écrasement d’un fichier, lecture, liste et modification des fiches Firestore, URL signée et purge du propriétaire : tout est refusé, rien n’a changé |
| `07-corbeille.spec.ts` | 3 | mise à la corbeille, annulation, restauration ; suppression définitive (fichiers effacés de Cloud Storage, pierre tombale, espace libéré) ; vider la corbeille après confirmation |
| `08-migration.spec.ts` | 4 | édition locale réelle (build GitHub Pages) : import, favori, export ZIP ; import dans le compte cloud, fichier identique, second import sans doublon ; copie de la bibliothèque IndexedDB du navigateur avec collection, favori et vitesse, source intacte ; sauvegarde des métadonnées deux fois de suite |
| `responsive.spec.ts` | 10 × 3 | sur **ordinateur** (1440 × 900), **tablette** (820 × 1180, tactile) et **téléphone** (Pixel 7, tactile) : connexion, navigation adaptée (barre latérale, icônes seules, barre d’onglets), accueil, films, fiche, lecteur vidéo, séries, musique et lecteur plein écran, livre audio, EPUB, PDF, partitions, photos, import, réglages ; **aucun défilement horizontal** sur aucun écran |

Les captures de chaque écran sont produites dans `test-results/screenshots/` (`E2E_SCREENSHOTS` pour un autre dossier).

## Défauts trouvés par ces tests, et corrigés

- La fonction `getMediaUrls` refusait les requêtes du navigateur (le SDK envoie `null` pour un champ facultatif) : **aucune lecture audio ni vidéo n’aurait fonctionné en production**.
- Écritures Firestore en boucle possibles (position d’un livre audio en pause, lecteur vidéo d’un fichier converti) : coût inutile évité.
- Accents des étiquettes MP3 illisibles (« Lumi�res ») : lecteur ID3 intégré.
- Chapitres des M4B non détectés (deux pistes « Menu ») ; analyses MediaInfo simultanées qui se mélangeaient.
- La CSP bloquait les styles et polices des EPUB, et une requête de la connexion Google.
- Échap dans un menu du lecteur vidéo quittait le lecteur.
- Page Séries sans bouton d’import ; libellé de vitesse non localisé ; mise en page de l’import sur téléphone ; seconde sauvegarde des métadonnées du même jour refusée ; reprise d’URL expirée limitée aux erreurs réseau.

## Ce qui ne peut être vérifié qu’en production

- Connexion avec de vrais comptes Google (l’émulateur simule la fenêtre de connexion), en particulier sur Safari et iPhone.
- Signature réelle des URL V4 par l’API IAM Credentials et leur **expiration réelle** (l’émulateur ne signe ni n’expire les URL ; l’expiration est simulée par un refus 403).
- Configuration CORS du bucket, en-tête `Content-Disposition` des téléchargements, droits IAM des comptes de service et de l’agent des règles inter-services.
- Règle TTL des pierres tombales, sauvegardes quotidiennes de Firestore, suppression réversible de Cloud Storage.
- Transcoder API (jamais appelée : les conversions sont verrouillées).
- Débits, latence et démarrages à froid réels en europe-west9 ; cache de Firebase Hosting.
- Navigateurs autres que Chromium, appareils réels.
- Budget et alertes de facturation.

La liste de contrôle à dérouler après le déploiement est dans [DEPLOIEMENT.md](DEPLOIEMENT.md#5-vérifier-en-production).

## Lancer les tests

```bash
npm ci && npm ci --prefix functions
npm test                                   # Java 21+ requis
FFMPEG=/chemin/vers/ffmpeg npm run test:e2e # + Chromium : npx playwright install chromium
npm run test:e2e -- 04-grand-film          # un seul fichier
```

`E2E_LARGE_MIB` change la taille du grand film (600 Mio par défaut).
