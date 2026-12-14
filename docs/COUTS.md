# Coûts d’exploitation de Portée sur Google Cloud

Ce document estime ce que coûte chaque mois la médiathèque Portée déployée sur Google Cloud et Firebase, en région europe-west9 (Paris), pour un propriétaire et jusqu’à trois comptes invités. Les prix ont été vérifiés le 14 décembre 2026 sur les pages officielles de Google (voir [Sources](#sources)). Les tableaux de résultats sont la sortie, recopiée telle quelle, de `infra/costs/estimate.mjs` (`npm run costs`).

## En bref : ce qui coûte vraiment, c’est le stockage et le transfert sortant

- **Le stockage des fichiers** : 0,023 $ par Go et par mois à Paris, sans aucune part gratuite. 1 To revient à environ 23,60 $ par mois, 10 To à environ 236 $.
- **Le transfert sortant** : chaque Go lu depuis le bucket (lecture en streaming ou téléchargement) coûte 0,12 $, jusqu’à 10 To par mois. Une heure de film en 1080p à 3 Go/h coûte 0,36 $ ; un remux 4K de 60 Go coûte 7,20 $ à chaque visionnage complet.
- **Tout le reste** (requêtes Cloud Storage, Firestore, fonctions, Hosting, authentification, journaux) coûte moins de 0,25 $ par mois jusqu’à 5 To, et moins de 1,50 $ à 20 To : les quotas gratuits de Firestore, de Cloud Run functions et de Firebase Hosting couvrent l’usage d’un foyer.
- **La conversion vidéo** est désactivée par défaut. Une fois activée, elle se paie à la minute produite : 3,60 $ pour un film de 2 h converti en un MP4 1080p.
- **Il n’y a pas de CDN** : l’équilibreur de charge qu’exige Cloud CDN coûte 18,25 $ par mois même sans trafic. Cette solution ne devient moins chère qu’au-delà de 830 à 850 Go de streaming par mois.

| Volume stocké | Streaming type par mois | Total mensuel estimé (HT) |
| --- | ---: | ---: |
| 100 Go | 25 Go | 5,28 $ |
| 1 To | 121 Go | 38,28 $ |
| 5 To | 383 Go | 164,75 $ |
| 20 To | 833 Go | 575,50 $ |

Le stockage et le transfert représentent plus de 99 % du total dans chacun des scénarios.

## Conventions

- **Devise et taxes.** Montants en dollars US, hors TVA et autres taxes. Google facture dans la devise du compte de facturation : un compte en euros paie les prix publiés en euros dans la liste des SKU de Google Cloud, qui ne sont pas forcément une simple conversion des prix en dollars.
- **Unités.** 1 Go = 1 Gio = 2^30 octets et 1 To = 1 024 Go. C’est l’unité qu’affiche Portée (`src/lib/format.ts`, base 1024) et celle de la facturation de Google (Gio, notés « GB » ou « GiB » selon les pages). Un disque vendu « 1 To » (10^12 octets) contient environ 0,91 To au sens de ce document. Seule exception : Firebase Hosting publie ses quotas en GB décimaux, et le script les traite comme tels.
- **Mois.** 730 heures (convention de Google pour passer d’un prix horaire à un prix mensuel) et 30,4 jours. Les quotas quotidiens de Firestore sont appliqués jour par jour.
- **Arrondis.** Chaque poste est arrondi au cent ; le total est la somme des postes arrondis.

## Prix unitaires vérifiés

Vérifiés le 14 décembre 2026, en USD hors taxes, pour la région europe-west9 sauf mention contraire.

### Cloud Storage (bucket régional europe-west9)

Source : [tarifs Cloud Storage](https://cloud.google.com/storage/pricing), complétée par la page [suppression réversible](https://docs.cloud.google.com/storage/docs/soft-delete).

| Élément | Prix | Remarque |
| --- | --- | --- |
| Stockage Standard | 0,023 $ par Go et par mois | Les objets supprimés restent facturés à ce tarif pendant la suppression réversible (7 jours ici) |
| Stockage Nearline / Coldline / Archive | 0,013 / 0,006 / 0,0025 $ par Go et par mois | Durée minimale 30 / 90 / 365 jours ; récupération 0,01 / 0,02 / 0,05 $ par Go lu |
| Opérations de classe A (écritures, listes) | 0,005 $ pour 1 000 | Nearline 0,01 $, Coldline 0,02 $, Archive 0,05 $ |
| Opérations de classe B (lectures, dont chaque requête HTTP Range) | 0,0004 $ pour 1 000 | Nearline 0,001 $, Coldline 0,01 $, Archive 0,05 $ |
| Envoi reprenable | 1 opération de classe A par objet par l’API JSON ou gRPC | Le cas du point d’accès Firebase utilisé par Portée n’est pas décrit : le script compte prudemment 1 opération A par requête (démarrage, puis chaque bloc de 8 Mio, ou de 32 Mio au-delà de 2 Gio) |
| Requêtes en erreur (307, 4xx, 5xx) | en général non facturées | |
| Transfert sortant vers Internet (destinations hors Asie et Australie) | 0,12 $ par Go de 0 à 10 To par mois ; 0,11 $ de 10 à 150 To ; 0,08 $ au-delà | Paliers mensuels par compte de facturation, sans franchise pour un bucket européen |
| Lecture du bucket par un service d’une autre région d’Europe | 0,02 $ par Go | Cas du Transcoder (europe-west1) qui lit le bucket de Paris |
| Transfert entrant (envois) | gratuit | |
| Offre « Always Free » : 5 Go-mois, 5 000 opérations A, 50 000 opérations B, 100 Go sortants depuis l’Amérique du Nord | — | Réservée aux régions us-west1, us-central1 et us-east1 : **ne s’applique pas** à Paris |

### Firestore (édition Standard, base « (default) » en europe-west9)

Source : [tarifs Firestore](https://cloud.google.com/firestore/pricing).

| Élément | Prix | Quota gratuit |
| --- | --- | --- |
| Lectures de documents | 0,036 $ pour 100 000 | 50 000 par jour |
| Écritures | 0,107 $ pour 100 000 | 20 000 par jour |
| Suppressions | 0,012 $ pour 100 000 | 20 000 par jour |
| Suppressions par TTL (pierres tombales après 180 jours) | 0,012 $ pour 100 000 | aucun |
| Données stockées (métadonnées et index compris) | 0,179 $ par Go et par mois | 1 Gio |
| Transfert sortant | 0,12 $ par Go entre 10 Gio et 1 Tio par mois | 10 Gio par mois |

Les quotas gratuits valent pour une seule base par projet et repartent de zéro chaque jour, vers minuit heure du Pacifique. Chaque requête coûte au moins une lecture, même sans résultat. Une écoute temps réel coupée plus de 30 minutes est refacturée comme une nouvelle requête. Les lectures de documents faites par les règles de sécurité Cloud Storage (`firestore.get()` dans `storage.rules`) sont facturées comme des lectures Firestore ([documentation des règles](https://firebase.google.com/docs/storage/security/rules-conditions)).

### Firebase Hosting (forfait Blaze)

Sources : [tarifs Firebase](https://firebase.google.com/pricing) et [quotas et tarifs Hosting](https://firebase.google.com/docs/hosting/usage-quotas-pricing).

| Élément | Prix | Quota gratuit |
| --- | --- | --- |
| Stockage des versions publiées | 0,026 $ par GB | 10 GB |
| Transfert vers les visiteurs | 0,15 $ par GB | 10 GB par mois (la page des tarifs l’exprime en 360 MB par jour) |

### Backend : fonctions, images, builds, journaux, authentification

| Élément | Prix | Quota gratuit | Source |
| --- | --- | --- | --- |
| Cloud Run functions, vCPU (facturation à la requête, europe-west9 classée « Tier 1 ») | 0,000024 $ par vCPU-seconde | 180 000 vCPU-s par mois | [tarifs Cloud Run](https://cloud.google.com/run/pricing) |
| Cloud Run functions, mémoire | 0,0000025 $ par Gio-seconde | 360 000 Gio-s par mois | idem |
| Cloud Run functions, requêtes | 0,40 $ par million | 2 millions par mois | idem |
| Sortie Internet des fonctions (niveau Premium, vers l’Europe) | 0,12 $ par Go | aucune retenue | [tarifs réseau](https://cloud.google.com/vpc/network-pricing) |
| Artifact Registry (images des fonctions) | 0,10 $ par Go et par mois | 0,5 Go | [tarifs Artifact Registry](https://cloud.google.com/artifact-registry/pricing) |
| Cloud Build (e2-standard-2) | 0,006 $ par minute | 2 500 minutes par mois (offre promotionnelle) | [tarifs Cloud Build](https://cloud.google.com/build/pricing) |
| Cloud Logging | 0,50 $ par Gio ingéré, 30 jours de conservation inclus | 50 Gio par projet et par mois | [tarifs Observability](https://cloud.google.com/stackdriver/pricing) |
| Cloud Monitoring | métriques Google Cloud non facturées | — | idem |
| Firebase Authentication, connexion Google sans Identity Platform | sans frais | — | [tarifs Firebase](https://firebase.google.com/pricing) |
| IAM (signature des URL par l’API IAM Credentials) | sans frais supplémentaires | — | [IAM et facturation](https://docs.cloud.google.com/iam/docs/billing-questions) |

Les fonctions de 2e génération sont facturées comme des services Cloud Run (l’ancienne adresse `cloud.google.com/functions/pricing` redirige vers la page Cloud Run). La gratuité est commune à tous les projets du compte de facturation ; Google l’applique comme une remise calculée au tarif « Tier 1 », qui est aussi celui de Paris. Le temps facturé est arrondi à 100 ms et comprend le démarrage et l’arrêt des instances. Les builds des fonctions utilisent par défaut des machines e2-standard-2 ([présentation de Cloud Run functions](https://docs.cloud.google.com/run/docs/functions/overview)), concernées par les 2 500 minutes gratuites. Si Identity Platform était activé, les 50 000 premiers utilisateurs actifs par mois resteraient sans frais.

### Transcoder API (traitements en europe-west1)

Source : [tarifs Transcoder](https://cloud.google.com/transcoder/pricing). Prix par minute de vidéo produite et par flux vidéo produit.

| Sortie | Prix |
| --- | --- |
| SD (moins de 1280×720) | 0,015 $ par minute |
| HD (de 1280×720 à 1920×1080) | 0,03 $ par minute |
| UHD (au-delà de 1920×1080, jusqu’à 4096×2160) | 0,06 $ par minute |
| Audio seul | 0,005 $ par minute |

### Cloud CDN et équilibreur de charge (non utilisés)

Sources : [tarifs Cloud CDN](https://cloud.google.com/cdn/pricing) et [tarifs Cloud Load Balancing](https://cloud.google.com/load-balancing/pricing).

| Élément | Prix |
| --- | --- |
| Règle de transfert (5 premières règles) | 0,025 $ par heure, soit 18,25 $ par mois |
| Traitement des données par l’équilibreur, europe-west9 | 0,00936 $ par Go entrant et 0,00936 $ par Go sortant |
| Sortie du cache vers l’Europe | 0,08 $ par Go jusqu’à 10 To par mois, 0,055 $ jusqu’à 150 To, 0,03 $ jusqu’à 1 000 To, 0,02 $ au-delà |
| Remplissage du cache à l’intérieur de l’Europe | 0,01 $ par Go |
| Recherches dans le cache (GET, HEAD) | 0,0075 $ pour 10 000 |

Quand Cloud CDN sert un bucket, le transfert sortant de Cloud Storage n’est plus facturé ; en cas d’absence dans le cache, le remplissage et les opérations Cloud Storage s’ajoutent.

### Prix non confirmés exactement pour europe-west9

1. **Sortie Internet des fonctions.** La grille du niveau Premium est publiée par destination, sans ligne propre à Paris, et la franchise de 1 Gio citée par la page Cloud Run ne vise que l’Amérique du Nord. Le script applique 0,12 $ par Go sans franchise. Effet : moins de 0,01 $ par mois.
2. **Envoi reprenable par le point d’accès Firebase.** Google ne précise pas s’il compte une ou plusieurs opérations de classe A. Le script retient l’hypothèse la plus chère ; le tableau d’import montre l’écart.
3. **Firebase Hosting et Transcoder** publient un prix unique, sans région. Le Transcoder n’existe pas à Paris : ses traitements ont lieu en europe-west1.
4. **Gratuités affichées par la page de tarifs Firebase pour Cloud Functions** (400 000 Go-s, 200 000 secondes de CPU, 5 GB sortants, 120 minutes de build par jour à 0,003 $) : elles diffèrent des pages Cloud Run et Cloud Build. Comme les fonctions de 2e génération sont facturées par Cloud Run, le script retient les pages Cloud Run et Cloud Build, plus prudentes.

## Gratuités : ce qui s’applique et ce qui ne s’applique pas

| Service | Gratuité publiée | Pour Portée |
| --- | --- | --- |
| Cloud Storage (« Always Free ») | 5 Go-mois, 5 000 opérations A, 50 000 opérations B, 100 Go sortants depuis l’Amérique du Nord | **Ne s’applique pas** : réservée aux buckets us-central1, us-east1 et us-west1 |
| Cloud Storage for Firebase | quotas sans frais des anciens buckets `*.appspot.com` | **Ne s’applique pas** : les buckets par défaut créés depuis septembre 2024 (`*.firebasestorage.app`) suivent les règles de Cloud Storage, avec une gratuité limitée aux trois régions américaines |
| Firestore | 50 000 lectures, 20 000 écritures, 20 000 suppressions par jour ; 1 Gio stocké ; 10 Gio sortants par mois | S’applique à la base « (default) », quelle que soit sa région ; pas aux suppressions par TTL |
| Cloud Run functions | 180 000 vCPU-s, 360 000 Gio-s, 2 millions de requêtes par mois | S’applique (Paris est en « Tier 1 ») ; partagée avec les autres projets du compte de facturation |
| Firebase Hosting | 10 GB stockés, 10 GB transférés par mois | S’applique |
| Artifact Registry | 0,5 Go | S’applique, par compte de facturation |
| Cloud Build | 2 500 minutes par mois | S’applique aux builds e2-standard-2 du pool par défaut, ceux des fonctions ; offre promotionnelle qui peut changer |
| Cloud Logging | 50 Gio par projet et par mois | S’applique |
| Cloud Monitoring | métriques Google Cloud | S’applique |
| Firebase Authentication | connexion Google sans Identity Platform | Sans frais |
| Transcoder, Cloud CDN, équilibreur de charge | aucune | — |

Sur la date : la [FAQ Cloud Storage for Firebase](https://firebase.google.com/docs/storage/faqs-storage-changes-announced-sept-2024) rattache les buckets `*.firebasestorage.app` et leurs règles de facturation à septembre 2024. Le 30 octobre 2024 est la date à partir de laquelle la création du bucket par défaut ne fixe plus l’emplacement des autres ressources par défaut du projet. Dans les deux cas, un bucket à Paris n’a aucun quota gratuit. La même FAQ indique que le forfait Blaze est obligatoire pour utiliser Cloud Storage for Firebase depuis le 3 février 2026.

## Hypothèses d’usage

Toutes les valeurs sont regroupées dans `HYPOTHESES` et `PROFILS` en tête de `infra/costs/estimate.mjs`, avec un commentaire par ligne.

### Foyer et synchronisation

- 4 comptes (le propriétaire et 3 invités) et 8 appareils.
- 2 ouvertures de l’application par appareil et par jour. Chaque ouverture lance 4 requêtes delta (`syncedAt > curseur`) et lit le profil : au moins 5 lectures facturées, plus les documents modifiés depuis la synchronisation précédente.
- 2 reconnexions par appareil et par jour après une coupure de plus de 30 minutes (mise en veille), refacturées comme une nouvelle requête.
- 2 appareils ouverts reçoivent chaque modification par l’écoute temps réel (1 lecture chacun).
- 1 resynchronisation complète par mois (nouveau navigateur, cache effacé ou absence de plus de 150 jours) : tous les documents sont relus et un quart des vignettes est retéléchargé.
- 8 connexions Google par mois (`activateAccess`), 10 modifications manuelles par jour (favoris, collections, titres, réglages), 4 déploiements par mois.

### Bibliothèque

| Genre | Part du volume stocké | Taille moyenne d’un fichier |
| --- | ---: | --- |
| Films | 50 % | débit vidéo du profil × 2 h (de 4 à 20 Go) |
| Épisodes | 25 % | débit vidéo du profil × 45 min (de 1,5 à 7,5 Go) |
| Vidéos personnelles | 8 % | 300 Mo |
| Musique | 8 % | 15 Mo par morceau |
| Photos | 6 % | 4 Mo |
| Livres audio | 2 % | 250 Mo |
| Livres | 0,4 % | 5 Mo |
| Partitions | 0,1 % | 2 Mo |
| Documents | 0,5 % | 2 Mo |

- Chaque média a une vignette de 55 Ko ; chaque film ou épisode a un fichier de sous-titres de 60 Ko. Le nombre d’objets Cloud Storage est donc proche du double du nombre de médias.
- Firestore : un document par média (3 Ko, plus 7 Ko d’index ; les gros champs sont déjà exclus des index dans `firestore.indexes.json`), 2 % de documents annexes (collections, listes de lecture, séries, profils), et 1 Ko par élément purgé pendant les 180 jours de sa pierre tombale.
- Chaque mois, 2 % du volume est importé et 1 % est purgé de la corbeille. Les octets purgés restent facturés 7 jours (suppression réversible du bucket).
- La composition est la même pour tous les volumes. Une grande bibliothèque contient sans doute moins de photos et de morceaux en proportion : le nombre d’objets, donc le coût des requêtes et de Firestore, est alors surestimé.

### Lecture

- **Vidéo** : séances d’une heure ; 20 requêtes Range par séance (démarrage, index MP4, reprises, déplacements), plus 1 requête par tranche de 8 Mo transférée (Safari et iOS découpent beaucoup la lecture) ; 2 appels à `getMediaUrls` par séance (flux et sous-titres) ; 240 écritures de position par heure (au plus une toutes les 15 s), plus 2 par séance.
- **Musique** : 15 morceaux par heure, avec 1 écriture (`lastOpenedAt`) et 3 requêtes par morceau ; 1 appel à `getMediaUrls` par heure (file d’attente signée par lots de 50, URL valables 6 h).
- **Livres audio** : environ 0,03 Go par heure (64 kbit/s) et 240 écritures de position par heure.
- **Livres et partitions** : 60 écritures de position par heure de lecture.
- **Autres fichiers** (photos, livres, documents, téléchargements d’originaux) : lus par le point d’accès Firebase, 5 Mo en moyenne, 1 opération de classe B chacun.
- Le **profil d’usage** de chaque scénario (heures de vidéo, débit moyen, heures de musique…) figure sous le premier tableau de résultats. Pour un volume quelconque, le script interpole entre les deux profils voisins ; avec `--streaming`, il multiplie toutes les durées pour atteindre le volume demandé.

### Fonctions, hébergement, CDN

- 11 fonctions ; une exécution de 0,25 s, facturée 0,3 s ; 30 % des appels démarrent une instance (3 s facturées) ; 1 vCPU (valeur par défaut de `firebase-functions` jusqu’à 2 Go de mémoire) et 256 Mio par instance. Les appels simultanés, qui partageraient une instance (concurrence de 40), ne sont pas déduits.
- Appels : `getMediaUrls` (voir plus haut), 2 par import, 2 appels de maintenance par appareil et par jour, 1 par connexion Google, 1 `purgeMedia` pour 10 éléments purgés. Réponse de 4 Ko et 2 Ko de journaux par appel.
- 0,4 Go d’images dans Artifact Registry ; 1,5 minute de build par fonction et par déploiement.
- Hosting : 6 Mo téléchargés par appareil après chaque déploiement (2 Mo de JS et CSS au premier chargement, plus PDF.js et mediainfo à la demande), 2 Ko pour `index.html` à chaque ouverture, 50 versions de 12 Mo conservées.
- Alternative CDN : 10 % des octets servis depuis le cache ; le traitement des données par l’équilibreur est compté sur les absences dans le cache, ce qui rend l’alternative un peu plus chère que les seuls exemples de la page Cloud CDN.

## Résultats

Extraits de la sortie de `npm run costs`, recopiés sans modification, avec un commentaire après chaque partie. La sortie complète se termine par un rappel des gratuités, détaillées plus haut.

Estimation des coûts de Portée sur Google Cloud (europe-west9, Paris). Prix vérifiés en décembre 2026, en dollars US, hors TVA et autres taxes.
Unités : 1 Go = 2^30 octets, 1 To = 1 024 Go. Montants mensuels arrondis au cent ; le total est la somme des postes arrondis.
Foyer supposé : 4 comptes, 8 appareils. Hypothèses détaillées dans infra/costs/estimate.mjs et docs/COUTS.md.

### 1. Scénarios de stockage avec un profil d’usage type

| Scénario | Streaming/mois | Stockage | Transfert | Requêtes | Base de données | Hébergement | Backend | Conversion vidéo | CDN | Total/mois |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 100 Go | 25 Go | 2,31 $ | 2,97 $ | 0,00 $ | 0,00 $ | 0,00 $ | 0,00 $ | 0,00 $ | 0,00 $ | **5,28 $** |
| 500 Go | 62 Go | 11,54 $ | 7,47 $ | 0,02 $ | 0,00 $ | 0,00 $ | 0,00 $ | 0,00 $ | 0,00 $ | **19,03 $** |
| 1 To | 121 Go | 23,64 $ | 14,61 $ | 0,03 $ | 0,00 $ | 0,00 $ | 0,00 $ | 0,00 $ | 0,00 $ | **38,28 $** |
| 2 To | 201 Go | 47,28 $ | 24,30 $ | 0,06 $ | 0,00 $ | 0,00 $ | 0,00 $ | 0,00 $ | 0,00 $ | **71,64 $** |
| 5 To | 383 Go | 118,19 $ | 46,35 $ | 0,13 $ | 0,08 $ | 0,00 $ | 0,00 $ | 0,00 $ | 0,00 $ | **164,75 $** |
| 10 To | 588 Go | 236,37 $ | 71,28 $ | 0,26 $ | 0,35 $ | 0,00 $ | 0,01 $ | 0,00 $ | 0,00 $ | **308,27 $** |
| 20 To | 833 Go | 472,75 $ | 101,35 $ | 0,49 $ | 0,90 $ | 0,00 $ | 0,01 $ | 0,00 $ | 0,00 $ | **575,50 $** |

Profil d’usage associé à chaque scénario (par mois) :

| Scénario | Vidéo | Débit vidéo moyen | Musique | Livres audio | Lecture | Autres fichiers | Streaming total |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 100 Go | 8 h | 2,0 Go/h | 30 h | 4 h | 8 h | 2 Go | 25 Go |
| 500 Go | 20 h | 2,5 Go/h | 40 h | 6 h | 10 h | 3 Go | 62 Go |
| 1 To | 35 h | 3,0 Go/h | 50 h | 8 h | 10 h | 5 Go | 121 Go |
| 2 To | 45 h | 4,0 Go/h | 60 h | 8 h | 12 h | 8 Go | 201 Go |
| 5 To | 60 h | 6,0 Go/h | 60 h | 10 h | 12 h | 10 Go | 383 Go |
| 10 To | 70 h | 8,0 Go/h | 60 h | 10 h | 12 h | 15 Go | 588 Go |
| 20 To | 80 h | 10,0 Go/h | 60 h | 10 h | 12 h | 20 Go | 833 Go |

Volumes déduits, pour vérifier les quotas gratuits (Firestore : 50 000 lectures et 20 000 écritures par jour ; fonctions : 180 000 vCPU-s et 2 millions d’appels par mois) :

| Scénario | Médias | Objets | Opérations A/mois | Opérations B/mois | Lectures Firestore/jour | Écritures Firestore/jour | Appels de fonctions/mois | vCPU-s/mois |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 100 Go | 2 536 | 5 101 | 386 | 5 357 | 942 | 144 | 649 | 778 |
| 500 Go | 12 650 | 25 418 | 1 928 | 15 814 | 1 539 | 294 | 1 099 | 1 319 |
| 1 To | 25 868 | 51 936 | 3 453 | 30 805 | 2 257 | 473 | 1 683 | 2 020 |
| 2 To | 51 637 | 103 573 | 6 894 | 54 816 | 3 195 | 638 | 2 770 | 3 324 |
| 5 To | 128 843 | 258 185 | 17 206 | 117 996 | 5 481 | 1 002 | 5 967 | 7 161 |
| 10 To | 257 438 | 515 623 | 34 382 | 210 414 | 8 986 | 1 462 | 11 260 | 13 512 |
| 20 To | 514 577 | 1 030 350 | 68 728 | 373 517 | 15 829 | 2 302 | 21 822 | 26 187 |

Alternative non retenue : flux vidéo et audio servis par un équilibreur de charge avec Cloud CDN (règle de transfert : 18,25 $/mois ; taux de réussite du cache : 10 %) :

| Scénario | Streaming/mois | Stockage | Transfert | Requêtes | Base de données | Hébergement | Backend | Conversion vidéo | CDN | Total/mois | Écart |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 100 Go | 25 Go | 2,31 $ | 0,25 $ | 0,00 $ | 0,00 $ | 0,00 $ | 0,00 $ | 0,00 $ | 20,47 $ | **23,03 $** | +17,75 $ |
| 500 Go | 62 Go | 11,54 $ | 0,39 $ | 0,02 $ | 0,00 $ | 0,00 $ | 0,00 $ | 0,00 $ | 24,00 $ | **35,95 $** | +16,92 $ |
| 1 To | 121 Go | 23,64 $ | 0,67 $ | 0,03 $ | 0,00 $ | 0,00 $ | 0,00 $ | 0,00 $ | 29,59 $ | **53,93 $** | +15,65 $ |
| 2 To | 201 Go | 47,28 $ | 1,09 $ | 0,06 $ | 0,00 $ | 0,00 $ | 0,00 $ | 0,00 $ | 37,11 $ | **85,54 $** | +13,90 $ |
| 5 To | 383 Go | 118,19 $ | 1,53 $ | 0,13 $ | 0,08 $ | 0,00 $ | 0,00 $ | 0,00 $ | 54,67 $ | **174,60 $** | +9,85 $ |
| 10 To | 588 Go | 236,37 $ | 2,46 $ | 0,26 $ | 0,35 $ | 0,00 $ | 0,01 $ | 0,00 $ | 74,18 $ | **313,63 $** | +5,36 $ |
| 20 To | 833 Go | 472,75 $ | 3,73 $ | 0,49 $ | 0,90 $ | 0,00 $ | 0,01 $ | 0,00 $ | 97,58 $ | **575,46 $** | −0,04 $ |

Dans tous les scénarios, le stockage et le transfert font plus de 99 % du total. Firestore commence à coûter à partir de 5 To, quand ses données dépassent 1 Gio et que la resynchronisation complète d’un appareil dépasse les 50 000 lectures gratuites du jour. Le tableau des volumes montre que les quotas gratuits de Firestore (par jour) et des fonctions (par mois) restent loin d’être atteints.

### 2. Simulation du streaming (volume stocké : 1 To)

| Streaming/mois | Stockage | Transfert | Requêtes | Base de données | Hébergement | Backend | Conversion vidéo | CDN | Total/mois | Part du transfert |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 20 Go | 23,64 $ | 2,47 $ | 0,02 $ | 0,00 $ | 0,00 $ | 0,00 $ | 0,00 $ | 0,00 $ | **26,13 $** | 9 % |
| 100 Go | 23,64 $ | 12,07 $ | 0,03 $ | 0,00 $ | 0,00 $ | 0,00 $ | 0,00 $ | 0,00 $ | **35,74 $** | 34 % |
| 500 Go | 23,64 $ | 60,07 $ | 0,05 $ | 0,00 $ | 0,00 $ | 0,00 $ | 0,00 $ | 0,00 $ | **83,76 $** | 72 % |
| 1 To | 23,64 $ | 122,95 $ | 0,08 $ | 0,00 $ | 0,00 $ | 0,00 $ | 0,00 $ | 0,00 $ | **146,67 $** | 84 % |
| 2 To | 23,64 $ | 245,83 $ | 0,14 $ | 0,00 $ | 0,00 $ | 0,00 $ | 0,00 $ | 0,00 $ | **269,61 $** | 91 % |
| 5 To | 23,64 $ | 614,47 $ | 0,32 $ | 0,04 $ | 0,00 $ | 0,00 $ | 0,00 $ | 0,00 $ | **638,47 $** | 96 % |

Même simulation avec Cloud CDN (alternative non retenue) :

| Streaming/mois | Stockage | Transfert | Requêtes | Base de données | Hébergement | Backend | Conversion vidéo | CDN | Total/mois | Écart |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 20 Go | 23,64 $ | 0,17 $ | 0,02 $ | 0,00 $ | 0,00 $ | 0,00 $ | 0,00 $ | 20,12 $ | **43,95 $** | +17,82 $ |
| 100 Go | 23,64 $ | 0,56 $ | 0,03 $ | 0,00 $ | 0,00 $ | 0,00 $ | 0,00 $ | 27,60 $ | **51,83 $** | +16,09 $ |
| 500 Go | 23,64 $ | 2,54 $ | 0,05 $ | 0,00 $ | 0,00 $ | 0,00 $ | 0,00 $ | 65,00 $ | **91,23 $** | +7,47 $ |
| 1 To | 23,64 $ | 5,13 $ | 0,08 $ | 0,00 $ | 0,00 $ | 0,00 $ | 0,00 $ | 114,00 $ | **142,85 $** | −3,82 $ |
| 2 To | 23,64 $ | 10,20 $ | 0,14 $ | 0,00 $ | 0,00 $ | 0,00 $ | 0,00 $ | 209,76 $ | **243,74 $** | −25,87 $ |
| 5 To | 23,64 $ | 25,41 $ | 0,32 $ | 0,04 $ | 0,00 $ | 0,00 $ | 0,00 $ | 497,01 $ | **546,42 $** | −92,05 $ |

### 3. Simulation du streaming (volume stocké : 10 To)

| Streaming/mois | Stockage | Transfert | Requêtes | Base de données | Hébergement | Backend | Conversion vidéo | CDN | Total/mois | Part du transfert |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 20 Go | 236,37 $ | 3,06 $ | 0,23 $ | 0,35 $ | 0,00 $ | 0,01 $ | 0,00 $ | 0,00 $ | **240,02 $** | 1 % |
| 100 Go | 236,37 $ | 12,66 $ | 0,23 $ | 0,35 $ | 0,00 $ | 0,01 $ | 0,00 $ | 0,00 $ | **249,62 $** | 5 % |
| 500 Go | 236,37 $ | 60,66 $ | 0,25 $ | 0,35 $ | 0,00 $ | 0,01 $ | 0,00 $ | 0,00 $ | **297,64 $** | 20 % |
| 1 To | 236,37 $ | 123,54 $ | 0,28 $ | 0,35 $ | 0,00 $ | 0,01 $ | 0,00 $ | 0,00 $ | **360,55 $** | 34 % |
| 2 To | 236,37 $ | 246,42 $ | 0,33 $ | 0,35 $ | 0,00 $ | 0,01 $ | 0,00 $ | 0,00 $ | **483,48 $** | 51 % |
| 5 To | 236,37 $ | 615,06 $ | 0,50 $ | 0,36 $ | 0,00 $ | 0,01 $ | 0,00 $ | 0,00 $ | **852,30 $** | 72 % |

Avec 1 To stocké, le transfert dépasse le stockage à partir d’environ 200 Go de streaming par mois et représente 96 % de la facture à 5 To par mois. Avec 10 To stockés, le stockage reste le premier poste jusqu’à près de 2 To de streaming par mois. Chaque To lu coûte 122,88 $ tant que le total du mois reste sous 10 To.

### 4. Conversion vidéo : exemples (désactivée par défaut, rien n’est facturé sans confirmation)

| Exemple | Mode | Rendus | Minutes facturées | Transcoder | Lecture de la source (europe-west9 vers europe-west1) | Stockage du résultat |
| --- | --- | --- | ---: | ---: | ---: | ---: |
| Film de 2 h, source 1080p (8 Go) | MP4 | 1080p HD | 120 | **3,60 $** | 0,16 $ | 0,12 $/mois |
| Film de 2 h, source 1080p (8 Go) | HLS | 1080p HD + 480p SD | 120 | **5,40 $** | 0,16 $ | 0,15 $/mois |
| Film de 2 h, source 4K (50 Go), sortie limitée à 1080p | MP4 | 1080p HD | 120 | **3,60 $** | 1,00 $ | 0,12 $/mois |
| Épisode de 45 min, source 1080p (2 Go) | MP4 | 1080p HD | 45 | **1,35 $** | 0,04 $ | 0,04 $/mois |
| Saison de 10 épisodes de 45 min | MP4 | 1080p HD | 450 | **13,50 $** | 0,40 $ | 0,45 $/mois |
| 100 films de 2 h | MP4 | 1080p HD | 12 000 | **360,00 $** | 16,00 $ | 11,88 $/mois |

- La conversion n’a lieu qu’après trois verrous : le paramètre de déploiement `CONVERSIONS_ENABLED`, la configuration `config/limits.conversions` (avec un quota de minutes par mois, réservé avant chaque traitement) et la confirmation du coût affiché dans l’application.
- Le prix ne dépend que des minutes et des rendus produits : une source 4K coûte le même prix, car la sortie est limitée au 1080p. Le mode HLS ajoute un rendu 480p, soit 1,5 fois le prix du MP4.
- S’y ajoutent la lecture de la source depuis europe-west1 (0,02 $ par Go) et le stockage du fichier converti, conservé à côté de l’original (environ 5 Go pour 2 h en 1080p à 6 Mbit/s).

### 5. Import initial de toute la bibliothèque (coût unique, transfert entrant gratuit)

| Volume importé | Fichiers | Opérations A (1 par requête) | Requêtes | Base de données | Backend | Total | Requêtes si 1 opération par objet |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 100 Go | 2 536 | 16 783 | 0,09 $ | 0,00 $ | 0,00 $ | **0,09 $** | 0,03 $ |
| 500 Go | 12 650 | 83 771 | 0,44 $ | 0,00 $ | 0,01 $ | **0,45 $** | 0,15 $ |
| 1 To | 25 868 | 146 787 | 0,79 $ | 0,00 $ | 0,02 $ | **0,81 $** | 0,31 $ |
| 2 To | 51 637 | 293 076 | 1,57 $ | 0,00 $ | 0,05 $ | **1,62 $** | 0,62 $ |
| 5 To | 128 843 | 731 446 | 3,92 $ | 0,02 $ | 0,12 $ | **4,06 $** | 1,55 $ |
| 10 To | 257 438 | 1 461 647 | 7,82 $ | 0,76 $ | 0,24 $ | **8,82 $** | 3,09 $ |
| 20 To | 514 577 | 2 921 801 | 15,64 $ | 2,69 $ | 4,30 $ | **22,63 $** | 6,18 $ |

L’envoi des fichiers ne coûte que des requêtes : le transfert entrant est gratuit. La colonne « Opérations A » compte une opération par requête de l’envoi reprenable, hypothèse la plus chère ; la dernière colonne applique la règle documentée pour l’API JSON (une opération par objet). Pour 20 To, l’import étalé sur 30 jours dépasse aussi les quotas quotidiens de Firestore et la gratuité mensuelle des fonctions, ce qui reste de l’ordre de quelques dollars.

## Pourquoi il n’y a pas de CDN

- **Un coût fixe.** Cloud CDN ne fonctionne que derrière un équilibreur de charge d’application externe, dont la règle de transfert coûte 0,025 $ par heure, soit 18,25 $ par mois, trafic ou pas. Pour une bibliothèque de 100 Go, c’est plus que tout le reste de la facture (5,28 $).
- **Une économie qui n’apparaît qu’à fort volume.** Par Go lu, le CDN coûte 0,08 $ en sortie de cache, plus 0,01 $ de remplissage et 0,00936 $ de traitement par l’équilibreur pour chaque Go absent du cache, soit environ 0,097 $ contre 0,12 $ en direct. L’économie, d’environ 0,023 $ par Go, ne rembourse les 18,25 $ fixes qu’au-delà d’environ 810 Go de flux vidéo et audio par mois. Les photos, livres et documents ne passeraient pas par le CDN : cela correspond à 830 à 850 Go de streaming au total selon le profil. La colonne « Écart » des tableaux ci-dessus le confirme : +15,65 $ par mois pour le scénario 1 To, presque rien pour le scénario 20 To (833 Go par mois), et une économie à partir de 1 To lu par mois (−3,82 $), qui atteint −92,05 $ à 5 To par mois.
- **Un cache peu utile ici.** Dans une bibliothèque personnelle, la plupart des fichiers sont lus une fois ; presque chaque lecture passe donc par un remplissage du cache.
- **De la complexité et un secret.** Il faudrait un équilibreur, un nom de domaine et un certificat, un bucket en arrière-plan et des URL ou cookies signés par Cloud CDN, dont la clé de signature serait un secret à stocker et à renouveler. L’architecture actuelle n’a aucun secret : les URL sont signées par l’identité des fonctions.
- Les fichiers de l’application elle-même passent déjà par le CDN de Firebase Hosting, inclus dans ses quotas.

À réexaminer si le streaming dépasse durablement 1 To par mois.

## Budgets et alertes

Configuration prévue : un budget mensuel sur le projet, avec des alertes sur les dépenses réelles à 50 %, 90 %, 100 % et 150 % du montant. Choisir le montant d’après le scénario le plus proche, avec une marge : par exemple 50 $ pour 1 To (38,28 $ estimés), soit des alertes à 25 $, 45 $, 50 $ et 75 $ ; ou 200 $ pour 5 To (164,75 $ estimés).

**Un budget Cloud Billing ne plafonne pas les dépenses et n’arrête rien.** Il envoie seulement des e-mails (aux administrateurs et utilisateurs du compte de facturation, ou aux propriétaires du projet pour un budget de projet) et, si on le configure, des messages Pub/Sub. Une fois les seuils franchis, y compris 150 %, les services continuent de fonctionner et d’être facturés. La documentation de Google le précise pour ces budgets « d’alerte seule », et celle de Firebase Hosting le rappelle.

À savoir aussi :

- **Les coûts arrivent avec retard.** Un budget mensuel continue de suivre les coûts pendant les deux premiers jours du mois suivant. Une alerte peut donc arriver après la dépense ; le seuil de 150 % signale une anomalie déjà en cours.
- **Les taxes comptent.** Si des taxes comme la TVA sont facturées chaque mois, elles entrent dans le calcul des seuils.
- **Les plafonds de dépenses ne couvrent pas les gros postes.** Cloud Billing propose désormais des budgets avec plafond (« spend cap »), qui suspendent un service une fois le montant atteint, mais seulement pour quelques services (API Gemini, Gemini Enterprise Agent Platform, anciennement Vertex AI, Cloud Run et Cloud Run functions), à raison d’un projet et d’un service par budget, sur une période mensuelle. Ils ne couvrent ni Cloud Storage ni Firestore : ils ne peuvent limiter ni le stockage ni le transfert sortant. Un plafond sur Cloud Run functions, que recommande la documentation Firebase, ne protégerait que le poste « Backend » (proche de 0 $) et, une fois déclenché, bloquerait la lecture, faute de nouvelles URL signées. Il n’est pas prévu.
- **Les garde-fous de l’application** : au plus 3 instances par fonction et des limites d’appels par utilisateur ; conversions soumises à trois verrous et à un quota mensuel de minutes ; quota de stockage par utilisateur (`config/limits.maxUserBytes`, 10 To par défaut) ; URL signées limitées à la bibliothèque de l’utilisateur, valables 6 h pour la lecture et 10 min pour un téléchargement.
- **Quand une alerte arrive** : ouvrir les rapports de facturation regroupés par SKU pour identifier le poste (presque toujours le transfert sortant ou le stockage Cloud Storage), consulter les octets envoyés par le bucket dans Cloud Monitoring, puis, si besoin, retirer un compte de la liste `config/access` ou désactiver les conversions.

## Réduire la facture

1. **Classes froides pour les films rarement regardés (non activé).** Une règle de cycle de vie (Object Lifecycle Management) pourrait passer les fichiers anciens en Nearline (0,013 $), Coldline (0,006 $) ou Archive (0,0025 $ par Go et par mois). En contrepartie :
   - chaque Go lu coûte en plus 0,01 $ (Nearline), 0,02 $ (Coldline) ou 0,05 $ (Archive), en plus du transfert sortant habituel ;
   - un fichier supprimé, remplacé ou déplacé avant 30, 90 ou 365 jours est facturé comme s’il était resté jusqu’au bout (frais de suppression anticipée) ; le temps passé en suppression réversible compte dans cette durée ;
   - les opérations sont plus chères, et chaque changement de classe est facturé comme une opération de classe A au tarif de la classe d’arrivée.

   Exemple pour un film de 8 Go : en Coldline, il coûte 0,05 $ par mois au lieu de 0,18 $, mais chaque visionnage complet ajoute 0,16 $. Le passage n’est rentable que pour un fichier lu moins d’une fois toutes les cinq semaines environ, et gardé au moins 90 jours. Les vignettes et petits fichiers doivent rester en Standard.

   Autre possibilité, non activée non plus : **Autoclass**. Les objets non lus depuis 30 jours passent en Nearline (puis, si on le choisit, en Coldline à 90 jours et en Archive à 365 jours) et reviennent en Standard dès qu’on les lit. Il n’y a ni frais de récupération ni frais de suppression anticipée, mais des frais de gestion de 0,0025 $ par tranche de 1 000 objets de plus de 128 Kio et par période de 30 jours (environ 0,06 $ par mois pour 1 To), plus un coût unique à l’activation. Si 60 % d’une bibliothèque de 1 To restait sans lecture pendant 30 jours, l’économie serait d’environ 6 $ par mois.
2. **Garder les conversions désactivées**, et ne convertir que les vidéos que le navigateur ne sait pas lire. Préférer le MP4 au HLS (1,5 fois moins cher). Une conversion ajoute un fichier facturé au stockage. En revanche, dès qu’une conversion est prête, le lecteur lit la version convertie (`src/features/video/VideoPlayerPage.tsx`), plus légère : environ 2,6 Go par heure en 1080p. Pour un remux 4K de 50 Go regardé plusieurs fois, chaque visionnage passe de 6 $ à environ 0,62 $ de transfert, pour une conversion facturée 3,60 $ une fois (plus 1 $ de lecture de la source).
3. **Vider la corbeille.** Un élément dans la corbeille reste facturé jusqu’à sa purge automatique après 30 jours, puis 7 jours de plus pendant la suppression réversible du bucket. Purger tout de suite un film de 50 Go devenu inutile économise environ 1,13 $ (les 30 jours de corbeille ; les 7 jours de suppression réversible restent dus).
4. **Surveiller le transfert sortant.** Télécharger un original coûte autant que le regarder une fois en entier. Pour un usage courant, un fichier 1080p à 3 Go par heure coûte 0,36 $ par heure, contre 3 $ pour un remux 4K à 25 Go par heure.
5. **Entretien.** Une règle de nettoyage des anciennes images des fonctions dans Artifact Registry garde l’espace sous les 0,5 Go gratuits ; limiter le nombre de versions conservées par Firebase Hosting ; laisser les journaux à leur durée de conservation par défaut (30 jours ; au-delà, 0,01 $ par Gio et par mois).
6. **Penser au compte de facturation.** Les gratuités de Cloud Run, d’Artifact Registry et de Cloud Build sont partagées entre tous les projets du compte : d’autres projets peuvent les consommer.

## Recalculer

```sh
npm run costs                                       # tous les tableaux de ce document
npm run costs -- --stockage 3000 --streaming 400    # scénario personnalisé (Go stockés, Go lus par mois)
npm run costs -- --stockage 3000                    # streaming selon le profil type de ce volume
npm run costs -- --json                             # valeurs brutes, non arrondies
node infra/costs/estimate.mjs --aide
```

Sortie de `npm run costs -- --stockage 3000 --streaming 400` :

### Scénario personnalisé (volume stocké : 3 000 Go ; streaming : 400 Go par mois)

Profil d’usage : interpolé entre les scénarios 2 To et 5 To, durées multipliées par 1,59 pour atteindre le streaming demandé.

| Scénario | Streaming/mois | Stockage | Transfert | Requêtes | Base de données | Hébergement | Backend | Conversion vidéo | CDN | Total/mois |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 3 000 Go | 400 Go | 69,25 $ | 48,20 $ | 0,09 $ | 0,01 $ | 0,00 $ | 0,00 $ | 0,00 $ | 0,00 $ | **117,55 $** |
| Avec Cloud CDN (non retenu) | 400 Go | 69,25 $ | 1,84 $ | 0,09 $ | 0,01 $ | 0,00 $ | 0,00 $ | 0,00 $ | 55,92 $ | **127,11 $** |

| Scénario | Vidéo | Débit vidéo moyen | Musique | Livres audio | Lecture | Autres fichiers | Streaming total |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 3 000 Go | 79 h | 4,6 Go/h | 95 h | 14 h | 19 h | 14 Go | 400 Go |

| Scénario | Médias | Objets | Opérations A/mois | Opérations B/mois | Lectures Firestore/jour | Écritures Firestore/jour | Appels de fonctions/mois | vCPU-s/mois |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 3 000 Go | 75 581 | 151 542 | 10 094 | 94 280 | 4 839 | 1 056 | 3 861 | 4 633 |

Pour mettre à jour l’estimation : modifier les prix dans `PRIX` (chaque ligne porte sa source et sa date de vérification) ou l’usage dans `HYPOTHESES` et `PROFILS`, relancer `npm run costs`, puis remplacer les tableaux de ce document.

## Sources

Pages officielles consultées le 14 décembre 2026. Leur contenu est résumé et reformulé ici, sans reprise de passages entiers.

- [Tarifs Cloud Storage](https://cloud.google.com/storage/pricing) : stockage par région et par classe, opérations A et B, envoi reprenable, frais de récupération, durées minimales, transfert sortant et transfert dans Google Cloud, offre « Always Free », unités (Gio).
- [Suppression réversible Cloud Storage](https://docs.cloud.google.com/storage/docs/soft-delete) : facturation des objets supprimés pendant la rétention.
- [Autoclass](https://docs.cloud.google.com/storage/docs/autoclass) : transitions automatiques entre classes et règles de facturation.
- [Tarifs Firestore](https://cloud.google.com/firestore/pricing) : prix de europe-west9, quotas gratuits, facturation des requêtes et des écoutes.
- [Conditions des règles de sécurité Cloud Storage](https://firebase.google.com/docs/storage/security/rules-conditions) : lectures Firestore faites par les règles.
- [Tarifs Firebase](https://firebase.google.com/pricing) : Hosting, Authentication, quotas sans frais de Cloud Storage for Firebase.
- [Quotas et tarifs Firebase Hosting](https://firebase.google.com/docs/hosting/usage-quotas-pricing) : stockage et transfert.
- [FAQ Cloud Storage for Firebase (changements annoncés en septembre 2024)](https://firebase.google.com/docs/storage/faqs-storage-changes-announced-sept-2024) : buckets `*.firebasestorage.app`, forfait Blaze obligatoire.
- [Tarifs Cloud Run](https://cloud.google.com/run/pricing) : fonctions de 2e génération, niveaux de prix par région, gratuité, temps facturé.
- [Présentation de Cloud Run functions](https://docs.cloud.google.com/run/docs/functions/overview) : type de machine des builds.
- [Quotas de Cloud Functions for Firebase](https://firebase.google.com/docs/functions/quotas) : recommandation d’un plafond de dépenses sur Cloud Run functions.
- [Tarifs Artifact Registry](https://cloud.google.com/artifact-registry/pricing).
- [Tarifs Cloud Build](https://cloud.google.com/build/pricing).
- [Tarifs réseau (VPC)](https://cloud.google.com/vpc/network-pricing) : transfert Internet du niveau Premium.
- [Tarifs Transcoder API](https://cloud.google.com/transcoder/pricing).
- [Tarifs Cloud CDN](https://cloud.google.com/cdn/pricing).
- [Tarifs Cloud Load Balancing](https://cloud.google.com/load-balancing/pricing) : règle de transfert, traitement des données en europe-west9.
- [Tarifs Google Cloud Observability](https://cloud.google.com/stackdriver/pricing) : Cloud Logging et Cloud Monitoring.
- [IAM et facturation](https://docs.cloud.google.com/iam/docs/billing-questions).
- [Budgets et alertes Cloud Billing](https://docs.cloud.google.com/billing/docs/how-to/budgets) : seuils, retards de suivi, absence de plafond.
- [Budgets avec plafond de dépenses](https://docs.cloud.google.com/billing/docs/how-to/budgets-spend-caps) : services concernés et limites.
