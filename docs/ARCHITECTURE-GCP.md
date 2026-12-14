# Architecture Google Cloud de Portée

Portée est une médiathèque privée : films, séries, musique, livres, livres audio, partitions, photos, vidéos personnelles et documents. Ce document décrit l’édition cloud, déployée sur Google Cloud et Firebase en région **europe-west9 (Paris)**. L’édition locale (GitHub Pages, fichiers gardés dans le navigateur) partage le même code et reste disponible ; elle est décrite dans le [README](../README.md).

## Vue d’ensemble

```
Navigateur (ordinateur, tablette, téléphone)
 │
 ├─ HTTPS ─► Firebase Hosting ............ application web statique (CDN Firebase inclus)
 ├─ HTTPS ─► Firebase Authentication ..... connexion Google
 ├─ HTTPS ─► Firestore (europe-west9) .... fiches des médias, progression, collections ; temps réel
 ├─ HTTPS ─► Cloud Functions (europe-west9) appels sensibles : accès, imports, URL signées, purge
 └─ HTTPS ─► Cloud Storage (europe-west9)  fichiers originaux :
               • envoi direct, reprenable, par morceaux (protocole Firebase Storage + règles)
               • lecture des petits fichiers avec le jeton de l’utilisateur (règles)
               • streaming vidéo / audio par URL signée V4 de courte durée (requêtes Range)

Transcoder API (europe-west1) ........... conversion vidéo, désactivée par défaut, payante à l’usage
Cloud Logging / Monitoring .............. journaux structurés sans donnée personnelle, métriques
Cloud Billing ........................... budget et alertes (50 / 90 / 100 / 150 %)
```

Les fichiers ne passent jamais par les fonctions : le navigateur les envoie et les lit directement dans Cloud Storage. Les fonctions ne traitent que des métadonnées et des autorisations.

## Correspondance avec l’architecture AWS prévue au départ

| Prévu sur AWS | Retenu sur Google Cloud | Pourquoi |
| --- | --- | --- |
| S3 | Cloud Storage, bucket par défaut Firebase en europe-west9 | règles de sécurité par utilisateur, envoi reprenable depuis le navigateur |
| Amplify | Firebase Hosting | site statique, en-têtes de sécurité, réécriture SPA, retour arrière en un clic |
| Cognito | Firebase Authentication (Google) + liste d’accès | compte Google existant, aucun mot de passe à gérer |
| DynamoDB | Firestore (europe-west9) | synchronisation temps réel et cache hors ligne dans le SDK web |
| Lambda | Cloud Functions for Firebase 2e génération (Cloud Run functions) | appels authentifiés (« callables »), zéro instance au repos |
| API Gateway | aucun | les callables vérifient eux-mêmes le jeton ; une passerelle n’ajouterait que du coût |
| MediaConvert | Transcoder API, en europe-west1 | seulement sur demande, après affichage du coût ; absente de Paris |
| CloudWatch | Cloud Logging et Cloud Monitoring | inclus, journaux structurés |
| Budgets | Cloud Billing, budgets et alertes | alertes à plusieurs seuils (ce n’est pas un plafond) |
| IAM | IAM, comptes de service dédiés, fédération d’identité GitHub | aucune clé de compte de service |
| Secrets Manager | aucun | l’application n’a aucun secret : rien à stocker |
| CloudFront | aucun (Cloud CDN non retenu) | l’équilibreur requis coûte 18,25 $/mois même sans trafic, voir [COUTS.md](COUTS.md) |

## Accès privé

1. N’importe quel compte Google peut se connecter, mais la médiathèque reste fermée.
2. La fonction `activateAccess` compare l’adresse e-mail (vérifiée) à la liste `config/access.emails` de Firestore. Cette liste n’est modifiable par personne depuis l’application : seulement par le propriétaire du projet (`npm run access`, console Firebase).
3. Si l’adresse est autorisée, la fonction ajoute la revendication `portee: true` au compte. Le navigateur rafraîchit son jeton, puis ouvre la médiathèque.
4. **Toutes** les règles Firestore et Storage, et toutes les fonctions sauf `activateAccess`, exigent cette revendication. Sans elle, aucune donnée n’est lisible, même en appelant les API directement (vérifié par les tests).
5. Retirer un compte (`npm run access -- revoke`) supprime la revendication et révoque ses sessions : l’accès cesse au plus tard à l’expiration de son jeton (1 heure).

## Données

### Firestore

| Chemin | Contenu | Écriture |
| --- | --- | --- |
| `config/access` | `emails` : comptes autorisés | propriétaire du projet uniquement |
| `config/limits` | quota par utilisateur, conversions (activées, minutes par mois) | propriétaire du projet uniquement |
| `users/{uid}` | profil, préférences synchronisées, espace utilisé | préférences par l’utilisateur ; compteurs par les fonctions |
| `users/{uid}/media/{id}` | une fiche par fichier : catégorie, titre, métadonnées, pistes, chapitres, progression, favoris, corbeille | création et validation par les fonctions ; champs modifiables par l’utilisateur limités et typés par les règles |
| `users/{uid}/collections`, `playlists`, `series` | regroupements | utilisateur, avec validation stricte |
| `users/{uid}/private/quota` | compteurs de conversion | fonctions uniquement |

Chaque écriture porte un horodatage serveur `syncedAt`, imposé par les règles. C’est la base de la synchronisation entre appareils.

### Cloud Storage

```
users/{uid}/{movies|series|music|books|audiobooks|scores|photos|videos|documents}/{id}/original.{ext}
users/{uid}/{dossier}/{id}/converted/…        versions converties (Transcoder, facultatif)
users/{uid}/thumbnails/{id}.webp               affiches, pochettes, premières pages
users/{uid}/subtitles/{id}/{piste}.vtt         sous-titres (SRT converti en WebVTT à l’import)
users/{uid}/metadata/metadonnees-….json        sauvegardes des métadonnées (Paramètres)
```

Le bucket est en accès uniforme, avec la prévention de l’accès public et une suppression réversible de 7 jours. Aucun objet n’est public ; il n’existe aucun lien de téléchargement permanent.

## Parcours principaux

### Import (fichiers volumineux compris)

1. **Analyse dans le navigateur** : format réel détecté par les premiers octets (jamais l’extension seule), durée, résolution, codecs, pistes audio et sous-titres (MediaInfo), étiquettes ID3, chapitres M4B, couverture EPUB, EXIF des photos, première page des PDF, vignette. Les doublons sont signalés grâce à une empreinte SHA-256 (complète jusqu’à 128 Mio, échantillonnée au-delà).
2. **`prepareUpload`** vérifie catégorie, format, type MIME, taille (100 Go au plus), quota et doublons, puis crée la fiche en état `uploading` avec son chemin.
3. **Envoi direct** à Cloud Storage par morceaux de 8 Mio (32 Mio au-delà de 2 Gio), avec reprise automatique après une erreur réseau. Les règles n’acceptent que le chemin préparé, avec exactement la taille et le type annoncés. L’adresse de la session d’envoi est gardée sur l’appareil : après un onglet fermé ou une coupure, choisir à nouveau le même fichier reprend au dernier octet reçu par Google.
4. **`completeUpload`** relit l’objet stocké (taille, format réel par ses premiers octets), rattache vignette et sous-titres, puis passe la fiche en `ready` et met à jour l’espace utilisé. Un contenu qui ne correspond pas à son format est supprimé.

### Lecture

- **Vidéo et audio** : `getMediaUrls` signe une URL V4 valable 6 heures pour l’objet demandé, après avoir vérifié qu’il appartient à l’appelant. Le lecteur lit directement Cloud Storage avec des requêtes HTTP Range : démarrage immédiat et avance rapide n’importe où, sans télécharger le fichier. Une URL expirée est remplacée automatiquement et la lecture reprend au même endroit. La signature passe par l’API IAM Credentials avec l’identité de la fonction : aucune clé.
- **Téléchargement de l’original** : URL signée valable 10 minutes, avec `Content-Disposition: attachment`.
- **Livres, PDF, photos, vignettes, sous-titres** : lus avec le jeton de l’utilisateur ; les règles Storage vérifient le propriétaire à chaque requête. Les vignettes sont gardées sur l’appareil.
- **Versions converties en HLS** (facultatif) : lues par hls.js avec le jeton de l’utilisateur.

### Synchronisation

Le SDK Firestore garde une copie locale (IndexedDB). Au démarrage, l’application demande seulement les fiches modifiées depuis sa dernière visite (`syncedAt > curseur`), puis écoute les changements en temps réel. Une suppression définitive laisse une « pierre tombale » (supprimée par une règle TTL après 180 jours) pour que tous les appareils l’apprennent. La position de lecture est écrite au plus toutes les 15 secondes pendant la lecture, et à la pause : elle reprend au même endroit sur un autre appareil. Les préférences suivent aussi le compte.

### Corbeille

« Mettre à la corbeille » ne fait que marquer la fiche (`deletedAt`) : rien n’est effacé et la restauration est immédiate. Après 30 jours, ou sur « Supprimer définitivement », `purgeMedia` efface l’original, la vignette, les sous-titres et les versions converties, remplace la fiche par une pierre tombale et libère l’espace. Cloud Storage garde encore les objets 7 jours (suppression réversible), voir [RESTAURATION.md](RESTAURATION.md).

### Conversion vidéo

Proposée seulement pour un format que tous les navigateurs ne lisent pas (MKV, AVI, HEVC…). Trois verrous : le paramètre de déploiement `CONVERSIONS_ENABLED` (faux par défaut), `config/limits.conversions` (désactivé et quota mensuel à zéro par défaut), et l’accord explicite de l’utilisateur sur le coût affiché, revérifié par le serveur. Les tâches sont créées en europe-west1, la région la plus proche où l’API existe.

## Sécurité

- **Aucun secret dans le code ni dans le dépôt.** La configuration web Firebase identifie le projet sans donner d’accès ; elle est générée au déploiement (`infra/web-config.mjs`) et reste hors Git. Aucune clé de compte de service n’est créée.
- **Moindre privilège.** Les fonctions tournent avec `portee-functions@…` (Firestore, Auth, objets du seul bucket de l’application, journaux, et signature de ses propres URL). La publication depuis GitHub, si elle est activée, utilise `portee-deploy@…`, qui ne peut publier que le site, par fédération d’identité OIDC limitée à la branche `main` du dépôt.
- **Règles strictes, refus par défaut** : chaque utilisateur n’atteint que `users/{son uid}`, avec des champs et des types validés, des tailles bornées et des compteurs en lecture seule. Elles sont testées sur les émulateurs (`tests/rules`).
- **En-têtes HTTP** (Hosting) : CSP sans script en ligne (`script-src 'self'` et les domaines Google de connexion), `frame-ancestors 'none'`, HSTS, `nosniff`, `Referrer-Policy`, `Permissions-Policy`. Les livres EPUB sont affichés dans un cadre isolé où leurs scripts ne s’exécutent jamais.
- **Clé d’API web** limitée aux adresses du site.
- **Limites de débit** par utilisateur dans chaque fonction, au plus 3 instances par fonction : un client défaillant ne peut pas faire exploser la facture.
- **Journaux sans donnée personnelle** : identifiant d’utilisateur haché, jamais d’e-mail, de jeton ni d’URL signée.

## Régions

| Service | Région |
| --- | --- |
| Firestore, Cloud Storage, Cloud Functions | europe-west9 (Paris) |
| Transcoder API (facultatif) | europe-west1 (Belgique), absente de Paris |
| Firebase Hosting, Authentication | services mondiaux de Google |

## Code

| Dossier | Rôle |
| --- | --- |
| `src/app/cloud/` | coquille de l’édition cloud : routes, navigation, fournisseurs |
| `src/lib/cloud/` | Firebase, synchronisation (`repository.ts`), envois (`uploads.ts`, `resumableUpload.ts`), accès aux fichiers et URL signées, adaptateur des partitions |
| `src/features/` | pages et lecteurs : `catalog`, `video`, `music`, `player`, `reading`, `photos`, `media-import`, `migration`, `settings`… |
| `src/shared/` | formats et catégories, partagés avec les fonctions (même validation des deux côtés) |
| `functions/src/` | fonctions : `access`, `media`, `conversion`, `metadata`, `core` |
| `firestore.rules`, `storage.rules`, `firestore.indexes.json`, `firebase.json` | règles, index, TTL, hébergement et en-têtes |
| `infra/` | configuration Google Cloud, déploiement, CORS, estimation des coûts |
| `tests/` | règles et fonctions (Vitest), parcours complets dans le navigateur (Playwright) |
