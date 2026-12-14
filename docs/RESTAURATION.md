# Restauration et reprise après incident

Ce guide explique comment revenir en arrière ou récupérer des données dans l’édition Google Cloud de Portée (région europe-west9, Paris). Chaque procédure donne les commandes à lancer. Ces commandes ont été vérifiées le 14 décembre 2026 avec Google Cloud CLI 595.0.0 et firebase-tools 15.39.0, par leur aide intégrée (`--help`) et par la documentation officielle (voir [Sources](#10-sources)).

## Avant de commencer

**Où lancer les commandes.** Le plus simple est Cloud Shell : dans la console Google Cloud, cliquez sur « Activate Cloud Shell ». Ce terminal est déjà connecté à votre compte et fournit gcloud, curl, jq, git et Node.js. Les commandes qui utilisent le dépôt (`npx firebase`, `npm run access`, `infra/deploy.sh`) demandent d’y cloner d’abord le dépôt avec `git clone`. Sur votre ordinateur, installez Google Cloud CLI, puis lancez `gcloud auth login`. Choisissez ensuite le projet :

```sh
gcloud config set project PROJECT_ID
```

**Valeurs à remplacer.**

| Valeur | Signification | Où la trouver |
| --- | --- | --- |
| `PROJECT_ID` | Identifiant du projet | Celui passé à `infra/setup-gcp.sh` ; le site est à `https://PROJECT_ID.web.app` |
| `BUCKET` | Bucket des fichiers | `PROJECT_ID.firebasestorage.app` |
| `UID` | Identifiant d’un utilisateur | Console Firebase → Authentication → onglet Users, colonne « User UID » |
| `MEDIA_ID` | Identifiant d’un élément de la médiathèque | Dans l’adresse de la page quand vous ouvrez l’élément (par exemple `…/films/MEDIA_ID` ou `…/lire/MEDIA_ID`), ou dans un export de métadonnées (section 6.1) |
| `VERSION_ID` | Identifiant d’une version du site | Console Firebase → Hosting, tableau « Release history » |
| `EMAIL` | Adresse d’un compte Google | Celle du compte concerné |

Les autres valeurs (`BACKUP_ID`, `TAG`, `AAAAMMJJ`, `DOSSIER`, `GENERATION`…) sont expliquées là où elles servent.

**Firebase CLI.** Lancez `npx firebase …` à la racine du dépôt, après `npm ci` : firebase-tools 15 y est une dépendance de développement. En dehors du dépôt, écrivez `npx --yes firebase-tools@15 …`, comme le fait `infra/deploy.sh`. Pour vous connecter : `npx firebase login`, avec `--no-localhost` dans Cloud Shell. Ajoutez toujours `--project PROJECT_ID` : sans cette option, le CLI prend le projet fictif `demo-portee` inscrit dans `.firebaserc`.

**Droits.** Toutes les opérations utilisent votre compte Google, propriétaire du projet (rôle Owner). Aucune clé de compte de service n’est nécessaire : n’en créez pas. Ce rôle suffit pour lister et restaurer les fichiers du bucket. En revanche, il ne permet pas toujours de les lire, notamment si l’accès uniforme a été activé après la création du bucket. Si un téléchargement (`gcloud storage cp`, `gcloud storage rsync` ou la console) échoue avec une erreur 403, accordez-vous la lecture des objets :

```sh
gcloud storage buckets add-iam-policy-binding gs://BUCKET --member=user:EMAIL --role=roles/storage.objectViewer
```

**Libellés et heures.** Les libellés des consoles sont cités en anglais ; ils peuvent apparaître traduits. Google affiche les heures en UTC (suffixe `Z`) : à Paris, ajoutez 1 h en hiver et 2 h en été.

## 1. Ce qui est protégé, et pendant combien de temps

| Élément | Protection | Délai pour récupérer | Qui peut agir |
| --- | --- | --- | --- |
| Site web (Firebase Hosting) | Chaque déploiement crée une version ; Hosting garde l’historique des publications | Tant que la version figure dans l’historique (nombre de versions gardées réglable) | Propriétaire du projet (section 2) |
| Fonctions, règles de sécurité et index | Code source dans le dépôt Git (branche `main`, étiquettes), redéployé par `infra/deploy.sh` | Tant que le commit existe dans le dépôt | Propriétaire du projet (section 3) |
| Base Firestore : fiches, collections, playlists, séries, profils, `config/access`, `config/limits` | Sauvegarde quotidienne gardée 7 jours ; protection contre la suppression de la base ; historique de la dernière heure | 7 jours par les sauvegardes (la plus récente peut dater de 24 h) ; 1 heure par l’historique | Propriétaire du projet (sections 4.2 et 5) |
| Fichiers du bucket : originaux, vignettes, sous-titres, versions converties, copies des exports de métadonnées | Suppression réversible : un objet supprimé ou remplacé reste restaurable | 7 jours après la suppression | Propriétaire du projet (section 4.2) |
| Corbeille de l’application | « Mettre à la corbeille » marque seulement la fiche (champ `deletedAt`) ; rien n’est effacé | 30 jours, puis purge à une ouverture de l’application | Chaque utilisateur, dans l’application (section 4.1) |
| Sauvegardes de métadonnées | Fichier JSON téléchargé, plus une copie dans `users/UID/metadata/` que l’application ne peut pas effacer | Tant que vous gardez le fichier | Chaque utilisateur (section 6.1) |
| Projet entier | Un projet supprimé reste restaurable | 30 jours avec `gcloud projects undelete`, mais **7 jours seulement pour les fichiers du bucket** | Propriétaire du projet (section 8) |

Ces délais supposent la configuration créée par `infra/setup-gcp.sh`. Si ce script a été lancé avec `FIRESTORE_BACKUPS=0`, il n’existe aucune sauvegarde quotidienne. Vérifiez avec `gcloud firestore backups schedules list --database='(default)'`.

Limites à connaître :

- Une erreur dans Firestore découverte après 7 jours n’a plus aucune sauvegarde antérieure.
- Un fichier supprimé définitivement depuis plus de 7 jours est perdu.
- Toutes ces protections sont dans le même projet Google Cloud. Seule une copie hors de Google (section 6) protège contre la perte du projet ou du compte au-delà de ces délais.

La restauration à un instant donné de Firestore (PITR) n’est pas activée. Avec elle, Firestore garderait une version par minute de chaque document pendant 7 jours, au lieu d’une heure. Pour l’activer :

```sh
gcloud firestore databases update --database='(default)' --enable-pitr
```

Son stockage est facturé sans quota gratuit, pour un montant proche du stockage de la base elle-même. D’après docs/COUTS.md, la base reste sous 1 Go jusqu’à environ 5 To de fichiers : le PITR coûterait donc moins de 0,20 $ par mois. L’option `--no-enable-pitr` le désactive.

## 2. Revenir à une version précédente du site (Firebase Hosting)

Revenir en arrière republie une ancienne version du site : ses fichiers et sa configuration (en-têtes, réécritures). Les données, les règles et les fonctions ne changent pas.

### Depuis la console (recommandé)

1. Ouvrez la console Firebase, rubrique Hosting.
2. Dans le tableau « Release history », survolez la version à rétablir.
3. Ouvrez son menu ⋮ et choisissez « Roll back ». Hosting crée une nouvelle publication qui sert l’ancienne version ; les deux lignes affichent le même identifiant de version.
4. Rechargez l’application sur vos appareils pour charger la version rétablie.

### En ligne de commande

Relevez d’abord `VERSION_ID` dans le tableau « Release history » : le Firebase CLI n’a pas de commande qui liste les versions. Puis, à la racine du dépôt :

```sh
npx firebase hosting:clone PROJECT_ID@VERSION_ID PROJECT_ID:live --project PROJECT_ID
```

- Le site par défaut porte l’identifiant du projet : ici, `PROJECT_ID` désigne le site.
- La documentation Firebase écrit la source sous la forme `SITE:@VERSION_ID`. firebase-tools 15.39 refuse cette forme (« is not a valid source ») : écrivez `PROJECT_ID@VERSION_ID`, sans deux-points avant `@`.

### Après un retour arrière

- Le prochain déploiement du site republie le code déployé, en général la branche `main`, que ce soit par `infra/deploy.sh` ou par le workflow GitHub « Publication Firebase Hosting ». Corrigez `main` d’abord.
- Si les fonctions ont changé entre les deux versions, l’ancien site risque de ne plus fonctionner avec elles. Revenez alors aussi sur les fonctions (section 3).
- Hosting ne garde qu’un nombre limité d’anciennes versions (tableau « Release history », menu ⋮, « Release storage settings »). Une version trop ancienne se reconstruit depuis Git : créez la copie de travail de la section 3 (étapes 1 et 2), puis lancez `bash infra/deploy.sh PROJECT_ID hosting`.

## 3. Revenir à une version précédente des fonctions et des règles

Le dépôt Git fait foi. Toute version passée des fonctions, des règles de sécurité et des index se redéploie depuis son commit ou son étiquette.

1. Repérez la version, à la racine du dépôt :

   ```sh
   git fetch --tags
   git tag --list
   git log --oneline -n 20
   ```

2. Créez une copie de travail séparée à cette version, en remplaçant `TAG` par l’étiquette ou le hash du commit. Votre dossier habituel ne change pas.

   ```sh
   git worktree add ../portee-retour TAG
   cd ../portee-retour
   ```

3. Déployez cette version :

   ```sh
   bash infra/deploy.sh PROJECT_ID
   ```

   Le script installe les dépendances et vérifie le code. Il publie ensuite les règles Firestore et Storage, les index (dont la règle TTL des pierres tombales), les fonctions et le site de cette version.

4. Le déploiement peut s’arrêter sur des fonctions « found in your project but do not exist in your local source code ». Ces fonctions ont été ajoutées après la version choisie. Supprimez-les avec la commande affichée, de cette forme, puis relancez l’étape 3 :

   ```sh
   npx firebase functions:delete NOM_DE_LA_FONCTION --region europe-west9 --project PROJECT_ID
   ```

5. Revenez à votre dossier habituel et supprimez la copie :

   ```sh
   cd -
   git worktree remove ../portee-retour
   ```

Pour ne republier que les règles de sécurité, lancez depuis la copie de travail de l’étape 2, après `npm ci` :

```sh
npx firebase deploy --only firestore:rules,storage --project PROJECT_ID
```

- Les règles publiées mettent quelques minutes à s’appliquer partout.
- Ne modifiez pas les règles dans la console Firebase : le déploiement suivant écraserait ces changements. Le dépôt reste la seule source.
- Un retour arrière ne modifie pas les données. Si la version récente a changé leur format, l’ancienne version peut mal les lire. Dans le doute, corrigez plutôt `main` et redéployez.
- Après chaque déploiement réussi, posez une étiquette : `git tag deploy-AAAAMMJJ`, puis `git push origin deploy-AAAAMMJJ`. Vous retrouverez ainsi facilement une version qui fonctionnait.

## 4. Récupérer un élément supprimé

L’application propose deux gestes :

- « Mettre à la corbeille » remplit seulement le champ `deletedAt` de la fiche. Les fichiers restent en place.
- « Supprimer définitivement », ou la purge automatique 30 jours après la mise à la corbeille, efface les fichiers du bucket. La fiche Firestore est remplacée par une pierre tombale (`status: 'purged'`) qui ne garde que la catégorie et des dates : ni titre, ni progression, ni chemin de fichier. Une règle TTL efface cette pierre tombale au bout de 180 jours.

| Situation | Ce qui reste | Procédure |
| --- | --- | --- |
| L’élément est dans la corbeille | Tout | 4.1 |
| Supprimé définitivement il y a moins d’une heure | Les fichiers, et la fiche dans l’historique d’une heure de Firestore | 4.2, cas A |
| Supprimé définitivement il y a moins de 7 jours | Les fichiers, et la fiche dans les sauvegardes quotidiennes | 4.2, cas B |
| Supprimé définitivement il y a plus de 7 jours | Rien dans Google Cloud | 4.3 |

### 4.1 L’élément est dans la corbeille

1. Ouvrez la page Corbeille de l’application.
2. Cliquez sur « Restaurer » en face de l’élément, ou sur « Tout restaurer ».

L’élément retrouve sa place sur tous les appareils, avec sa progression et ses favoris. Juste après « Mettre à la corbeille », le message de confirmation propose aussi « Annuler ». La purge a lieu au plus tôt 30 jours après la mise à la corbeille, lors d’une ouverture de l’application.

### 4.2 Supprimé définitivement il y a moins de 7 jours

Cette récupération est manuelle. Comptez au moins 30 minutes dans Cloud Shell, plus la durée de restauration de la sauvegarde dans le cas B. Agissez vite : les fichiers supprimés et les sauvegardes disparaissent au bout de 7 jours. Si seul le fichier compte, et pas sa progression, ses favoris ou ses collections, la variante en fin de section est plus courte.

#### Étape 1 : retrouver les fichiers de l’élément

Listez les fichiers supprimés de l’utilisateur (guillemets compris) :

```sh
gcloud storage ls --soft-deleted --long "gs://BUCKET/users/UID/**"
```

Chaque ligne donne la taille, la date de création et l’adresse de l’objet. L’adresse se termine par `#` suivi du numéro de génération (`GENERATION`), qui identifie cette version du fichier. Si la liste reste vide alors que la suppression date de moins de 7 jours, relancez la commande avec `--exhaustive`.

Les fichiers d’un élément portent tous son `MEDIA_ID` :

- `users/UID/DOSSIER/MEDIA_ID/original.EXT` : le fichier original ;
- `users/UID/DOSSIER/MEDIA_ID/converted/…` : la version convertie, s’il y en avait une ;
- `users/UID/thumbnails/MEDIA_ID.webp` : la vignette ;
- `users/UID/subtitles/MEDIA_ID/…` : les sous-titres.

`DOSSIER` dépend de la catégorie : `movies`, `series`, `music`, `books`, `audiobooks`, `scores`, `photos`, `videos` ou `documents`. Si vous ne connaissez que le titre, cherchez-le dans votre dernier export de métadonnées (section 6.1). Sinon, faites d’abord l’étape 3, cas B : la fiche restaurée donne `MEDIA_ID` et le chemin de l’original (champ `storagePath`). Pour n’afficher que les fichiers d’un élément, ajoutez `| grep MEDIA_ID` à la fin de la commande.

#### Étape 2 : restaurer les fichiers

Restaurez chaque fichier avec son numéro de génération :

```sh
gcloud storage restore "gs://BUCKET/users/UID/DOSSIER/MEDIA_ID/original.EXT#GENERATION"
```

Sans `#GENERATION`, la commande restaure la dernière version supprimée. Pour restaurer d’un coup tous les fichiers de l’élément :

```sh
gcloud storage restore "gs://BUCKET/users/UID/DOSSIER/MEDIA_ID/**"
gcloud storage restore "gs://BUCKET/users/UID/thumbnails/MEDIA_ID.webp"
gcloud storage restore "gs://BUCKET/users/UID/subtitles/MEDIA_ID/**"
```

- Les deux dernières commandes échouent si l’élément n’avait pas de vignette ou pas de sous-titres : c’est normal.
- Si un même fichier apparaît plusieurs fois dans la liste, prenez le plus grand numéro de génération : c’est la version la plus récente.
- La restauration crée une nouvelle copie. L’ancienne reste facturée jusqu’à la fin de ses 7 jours : pour un gros film, le stockage de ce fichier compte double pendant quelques jours.
- Si le septième jour approche, suspendez les suppressions définitives du bucket. Dans la console Google Cloud : Cloud Storage → BUCKET → onglet « Protection » → « Hard delete enabled » → « Confirm ». En ligne de commande (version alpha) : `gcloud alpha storage buckets update gs://BUCKET --pause-hard-delete`. Les objets supprimés sont alors gardés, et facturés, jusqu’à la reprise avec `--no-pause-hard-delete`. La reprise n’est possible que 24 heures après la suspension.

#### Étape 3 : récupérer la fiche

Préparez ces variables dans Cloud Shell. N’appelez pas une variable `UID` : bash réserve ce nom.

```sh
PROJECT=PROJECT_ID
USER_ID=UID
MEDIA=MEDIA_ID
DOC="users/$USER_ID/media/$MEDIA"
API="https://firestore.googleapis.com/v1/projects/$PROJECT/databases"
TOKEN="$(gcloud auth print-access-token)"
```

Le jeton `TOKEN` expire au bout d’une heure. Si une commande `curl` renvoie l’erreur 401, relancez la dernière ligne.

**Cas A : la suppression date de moins d’une heure.** Firestore garde l’historique de la dernière heure. Lisez la fiche telle qu’elle était avant la suppression, ici 50 minutes plus tôt. Choisissez un moment antérieur à la suppression et situé dans la dernière heure, puis lancez la commande sans attendre.

```sh
READ_TIME="$(date -u -d '50 minutes ago' +%Y-%m-%dT%H:%M:%SZ)"
curl -fsS -H "Authorization: Bearer $TOKEN" -H "x-goog-user-project: $PROJECT" \
  "$API/(default)/documents/$DOC?readTime=$READ_TIME" -o fiche.json
```

**Cas B : la suppression date de plus d’une heure.** Restaurez une sauvegarde dans une base temporaire, puis lisez-y la fiche.

1. Listez les sauvegardes :

   ```sh
   gcloud firestore backups list --location=europe-west9 --format="table(name, snapshotTime, state)"
   ```

   Choisissez la plus récente dont `SNAPSHOT_TIME` (en UTC) précède la suppression, à l’état `READY`. L’élément doit exister à cette date. Un élément importé puis supprimé entre deux sauvegardes ne figure dans aucune : seule la variante « fichier seul » reste possible.

2. Restaurez-la dans une nouvelle base. Copiez la valeur de la colonne `NAME` dans `--source-backup`. Remplacez `AAAAMMJJ` par la date du jour, par exemple `restauration-20261214`. Le nom doit être nouveau et ne contenir que des minuscules, des chiffres et des tirets.

   ```sh
   gcloud firestore databases restore \
     --source-backup=projects/PROJECT_ID/locations/europe-west9/backups/BACKUP_ID \
     --destination-database=restauration-AAAAMMJJ
   ```

3. Attendez la fin de l’opération : la base n’est lisible qu’ensuite. Cette commande affiche `done: true` quand l’opération est terminée :

   ```sh
   gcloud firestore operations list --database=restauration-AAAAMMJJ
   ```

4. Pour voir la fiche, ouvrez la console Google Cloud → Firestore, choisissez la base `restauration-AAAAMMJJ`, puis `users` → `UID` → `media`. Le filtre sur le champ `title` permet d’y retrouver `MEDIA_ID`.

5. Lisez la fiche :

   ```sh
   curl -fsS -H "Authorization: Bearer $TOKEN" -H "x-goog-user-project: $PROJECT" \
     "$API/restauration-AAAAMMJJ/documents/$DOC" -o fiche.json
   ```

   Une erreur 404 signifie que la fiche n’est pas dans cette sauvegarde.

Dans les deux cas, vérifiez la fiche :

```sh
jq '.fields | {title, status, storagePath}' fiche.json
```

`status` doit valoir `ready`. S’il vaut `purged`, le moment lu est postérieur à la suppression : choisissez un moment, ou une sauvegarde, plus ancien.

#### Étape 4 : réécrire la fiche dans la base de l’application

Préparez l’écriture, puis envoyez-la. Lancez cette étape une seule fois : la relancer ajouterait deux fois la taille du fichier au compteur d’espace.

```sh
jq --arg doc "projects/$PROJECT/databases/(default)/documents/$DOC" \
   --arg user "projects/$PROJECT/databases/(default)/documents/users/$USER_ID" '
  {writes: [
    {update: {name: $doc, fields: (.fields | .deletedAt = {nullValue: null})},
     updateTransforms: [{fieldPath: "syncedAt", setToServerValue: "REQUEST_TIME"}]},
    {transform: {document: $user, fieldTransforms: [
      {fieldPath: "usage.bytes", increment: .fields.file.mapValue.fields.size},
      {fieldPath: "usage.files", increment: {integerValue: "1"}}]}}
  ]}' fiche.json > ecriture.json

curl -sS -X POST -H "Authorization: Bearer $TOKEN" -H "x-goog-user-project: $PROJECT" \
  -H "Content-Type: application/json" --data-binary @ecriture.json \
  "$API/(default)/documents:commit"
```

La réponse contient `commitTime` si l’écriture a réussi. Cette écriture unique :

- remplace la pierre tombale par la fiche complète. Les champs `status: 'purged'`, `purgedAt` et `expiresAt` disparaissent, donc la règle TTL ne l’effacera pas ;
- remet l’élément dans la bibliothèque (`deletedAt` vide) et non dans la corbeille. Sinon, la purge automatique pourrait l’effacer de nouveau ;
- met `syncedAt` à l’heure du serveur : chaque appareil récupère la fiche à sa prochaine synchronisation ;
- rajoute la taille du fichier au compteur d’espace de l’utilisateur (`users/UID`, champ `usage`), que la purge avait diminué.

Elle passe par votre compte Google et échappe donc aux règles de sécurité : relisez `fiche.json` avant de l’envoyer.

#### Étape 5 : vérifier et nettoyer

1. Rechargez l’application : l’élément réapparaît avec son titre, sa vignette et sa progression, et il s’ouvre.
2. Dans le cas B, supprimez la base temporaire, facturée tant qu’elle existe :

   ```sh
   gcloud firestore databases delete --database=restauration-AAAAMMJJ
   ```

3. Effacez les fichiers de travail : `rm fiche.json ecriture.json`.

#### Variante : récupérer seulement le fichier

1. Restaurez l’original (étape 2).
2. Téléchargez-le depuis la console Google Cloud : Cloud Storage → BUCKET → `users/UID/DOSSIER/MEDIA_ID/` → `original.EXT` → « Download ». Ce transfert est facturé comme un visionnage complet (section 6.3).
3. Importez-le de nouveau dans l’application. Il devient un nouvel élément, avec un nouveau `MEDIA_ID`.
4. Supprimez la copie restaurée, qu’aucune fiche n’utilise. Elle repasse 7 jours en suppression réversible.

   ```sh
   gcloud storage rm "gs://BUCKET/users/UID/DOSSIER/MEDIA_ID/original.EXT"
   ```

### 4.3 Supprimé il y a plus de 7 jours

Google Cloud ne peut plus rien restaurer : les fichiers sont effacés et aucune sauvegarde ne contient la fiche. Seul un original gardé ailleurs permet de réimporter l’élément (section 6).

### 4.4 Collection ou playlist supprimée

Supprimer une collection ou une playlist la marque seulement (champ `deletedAt`) : le document reste dans Firestore. Pour la faire revenir :

1. Ouvrez la console Firebase → Firestore → `users` → `UID` → `collections` ou `playlists`, puis le document.
2. Mettez `deletedAt` à `null`.
3. Mettez `syncedAt` (type timestamp) à la date et à l’heure actuelles, pour que les appareils voient le changement.

Une playlist retrouve tous ses morceaux. Une collection revient vide, car sa suppression a retiré son identifiant des éléments : rajoutez-les depuis l’application.

## 5. Restaurer toute la base Firestore

Cette section sert quand une erreur a touché beaucoup de documents : fiches, playlists, réglages ou liste d’accès. Une sauvegarde contient toute la base à son heure : tous les utilisateurs, `config/access` et `config/limits`. Elle ne contient pas la règle TTL.

### 5.1 Lister les sauvegardes

```sh
gcloud firestore backups list --location=europe-west9 --format="table(name, snapshotTime, expireTime, state)"
```

La liste compte jusqu’à 7 sauvegardes, une par jour, prises à une heure qui varie. Seules celles à l’état `READY` sont utilisables.

### 5.2 Restaurer dans une nouvelle base et vérifier

```sh
gcloud firestore databases restore \
  --source-backup=projects/PROJECT_ID/locations/europe-west9/backups/BACKUP_ID \
  --destination-database=restauration-AAAAMMJJ
gcloud firestore operations list --database=restauration-AAAAMMJJ
```

Une fois l’opération terminée (`done: true`), parcourez `restauration-AAAAMMJJ` dans la console Google Cloud (Firestore). Pendant ce temps, l’application continue d’utiliser `(default)` : rien ne change pour les utilisateurs.

La restauration est facturée selon la taille de la sauvegarde (ligne « Restore operation » des tarifs Firestore). La base temporaire n’a pas de quota gratuit : son stockage et ses lectures sont facturés jusqu’à sa suppression. D’après docs/COUTS.md, la base pèse moins de 1 Go jusqu’à environ 5 To de fichiers : ces montants restent faibles.

### 5.3 Remettre les données dans la base de l’application

L’application lit toujours la base `(default)`. Deux méthodes existent.

**Option A : recopier depuis la base restaurée (recommandée).** L’application reste disponible.

1. Créez une fois pour toutes un bucket d’exports à Paris, séparé du bucket des fichiers. Son nom ne doit pas contenir de point : un nom avec point exige de prouver la propriété d’un domaine.

   ```sh
   gcloud storage buckets create gs://PROJECT_ID-exports --location=europe-west9 \
     --uniform-bucket-level-access --public-access-prevention
   ```

2. Exportez la base restaurée. `--collection-ids` limite l’export à certains groupes de collections, ici les playlists et les collections de tous les utilisateurs :

   ```sh
   gcloud firestore export gs://PROJECT_ID-exports/restauration-AAAAMMJJ \
     --database=restauration-AAAAMMJJ --collection-ids=playlists,collections
   ```

   Les groupes de Portée sont `users`, `media`, `collections`, `playlists`, `series`, `private` et `config`. Un groupe ne comprend pas les sous-collections de ses documents : `users` n’inclut pas `media`. Sans `--collection-ids`, l’export prend toute la base.

3. Importez dans `(default)` avec la même liste, ou sans `--collection-ids` si l’export porte sur toute la base :

   ```sh
   gcloud firestore import gs://PROJECT_ID-exports/restauration-AAAAMMJJ \
     --database='(default)' --collection-ids=playlists,collections
   ```

   L’import remplace chaque document de même identifiant par sa version sauvegardée. Il garde les documents créés depuis et recrée ceux supprimés depuis. Conséquences :

   - si vous importez `media`, un élément supprimé définitivement depuis la sauvegarde revient, mais sans ses fichiers : restaurez-les dans les 7 jours (section 4.2, étape 2) ou supprimez-le de nouveau ;
   - si vous importez `users`, les compteurs d’espace reprennent leur valeur sauvegardée.

4. Faites relire la bibliothèque à chaque appareil. Les documents importés gardent leur ancienne date `syncedAt` : les appareils ne les voient pas. Sur chaque appareil, effacez les données du site `PROJECT_ID.web.app` dans les réglages du navigateur, puis reconnectez-vous. L’application relit alors toute la bibliothèque.

5. Supprimez la base temporaire, puis l’export quand vous n’en avez plus besoin :

   ```sh
   gcloud firestore databases delete --database=restauration-AAAAMMJJ
   gcloud storage rm --recursive gs://PROJECT_ID-exports/restauration-AAAAMMJJ
   ```

**Option B : remplacer `(default)` par la sauvegarde (dernier recours).** Réservez-la au cas où `(default)` est inutilisable :

- l’application est indisponible pendant toute l’opération ;
- tout ce qui a changé depuis la sauvegarde est perdu, pour tous les utilisateurs ;
- les fichiers importés depuis la sauvegarde restent dans le bucket sans fiche : l’application ne les montre plus, mais ils restent facturés. Réimportez-les depuis vos originaux.

1. Exportez la base actuelle, pour pouvoir revenir en arrière (bucket de l’option A, étape 1) :

   ```sh
   gcloud firestore export gs://PROJECT_ID-exports/avant-remplacement-AAAAMMJJ --database='(default)'
   ```

2. Retirez la protection contre la suppression, puis supprimez la base. Les sauvegardes restent disponibles.

   ```sh
   gcloud firestore databases update --database='(default)' --no-delete-protection
   gcloud firestore databases delete --database='(default)'
   ```

3. Attendez au moins 5 minutes : l’identifiant d’une base supprimée n’est pas réutilisable avant. Ne créez aucune autre base entre-temps : la première base créée reçoit le quota gratuit du projet. Puis restaurez :

   ```sh
   gcloud firestore databases restore \
     --source-backup=projects/PROJECT_ID/locations/europe-west9/backups/BACKUP_ID \
     --destination-database='(default)'
   gcloud firestore operations list --database='(default)'
   ```

4. Une fois l’opération terminée, rétablissez ce que la sauvegarde ne contient pas. Le déploiement Firebase republie les règles et les index, dont la règle TTL sur `expiresAt`. Créez la planification seulement si la liste est vide.

   ```sh
   gcloud firestore databases update --database='(default)' --delete-protection
   npx firebase deploy --only firestore --project PROJECT_ID
   gcloud firestore backups schedules list --database='(default)'
   gcloud firestore backups schedules create --database='(default)' --recurrence=daily --retention=7d
   ```

5. Sur chaque appareil, effacez les données du site et reconnectez-vous (option A, étape 4).

### 5.4 Archives de longue durée (export géré)

Les sauvegardes ne durent que 7 jours. Pour garder une archive plus longtemps, par exemple chaque mois, exportez la base dans le bucket d’exports :

```sh
gcloud firestore export gs://PROJECT_ID-exports/AAAA-MM-JJ --database='(default)'
```

- Coût : une lecture par document exporté, plus le stockage des fichiers d’export (0,023 $ par Go et par mois à Paris, voir docs/COUTS.md). Pour une médiathèque personnelle, quelques centimes par mois.
- Gardez ce bucket à part et à Paris (europe-west9) : les archives restent en France, séparées des fichiers des utilisateurs et des règles de l’application.
- L’export n’est pas une photo exacte d’un instant : lancez-le quand personne n’utilise l’application.
- Pour vous en servir, importez-le comme à l’option A (étapes 3 et 4), avec `gcloud firestore import gs://PROJECT_ID-exports/AAAA-MM-JJ --database='(default)'`.
- Supprimez les archives dont vous n’avez plus besoin.

## 6. Exporter régulièrement ses métadonnées et ses fichiers (portabilité)

Les protections des sections 1 à 5 restent dans Google Cloud et durent au plus 30 jours. Une copie chez vous protège aussi contre la perte du compte ou du projet, et contre une suppression remarquée trop tard.

### 6.1 Métadonnées, depuis l’application

Paramètres → Migration et sauvegardes → « Sauvegarder les métadonnées » → « Exporter ».

- L’application télécharge `portee-metadonnees-AAAA-MM-JJ.json` sur l’appareil. Elle en copie aussi un exemplaire dans le bucket, sous `users/UID/metadata/metadonnees-AAAA-MM-JJ.json`.
- Le fichier contient les titres, descriptions, progressions, favoris, playlists, collections, séries et réglages, avec l’identifiant de chaque élément. Il ne contient ni les fichiers ni la liste d’accès.
- Portée ne sait pas réimporter ce fichier. C’est une archive lisible, qui sert aussi à retrouver un `MEDIA_ID` (section 4.2).
- L’application ne peut pas effacer les copies du bucket. Elle n’en écrit qu’une par jour (date UTC) : un second export le même jour est bien téléchargé, mais sa copie échoue et l’application affiche une erreur.
- Exportez une fois par mois et avant toute grosse opération. Rangez le fichier téléchargé hors de Google (ordinateur, disque externe).

### 6.2 Originaux, un par un

Menu d’un élément → « Télécharger l’original ». Le lien reste valable 10 minutes. Chaque téléchargement est facturé en transfert sortant, comme un visionnage complet.

### 6.3 Copie de tout le bucket sur un disque

Utilisez un ordinateur où Google Cloud CLI est installé et connecté (`gcloud auth login`), avec assez de place libre. Cloud Shell ne convient pas : son disque fait 5 Go. En cas d’erreur 403, voir « Droits » en tête de ce guide.

1. Faites d’abord un export de métadonnées (section 6.1) : sa copie dans `metadata/` part avec les fichiers et relie chaque `MEDIA_ID` à son titre.

2. Mesurez le volume, qui détermine le coût :

   ```sh
   gcloud storage du --summarize --readable-sizes gs://BUCKET/users/UID
   ```

3. Copiez les fichiers, ou mettez à jour une copie existante :

   ```sh
   gcloud storage rsync gs://BUCKET/users/UID ./portee-sauvegarde/UID --recursive
   ```

   Aux lancements suivants, `rsync` ne transfère que les fichiers nouveaux ou modifiés, et n’efface rien sur le disque. L’option `--dry-run` montre ce qui serait copié, sans rien copier. Pour tous les utilisateurs, copiez `gs://BUCKET/users` vers `./portee-sauvegarde/users`. Pour une copie ponctuelle, `gcloud storage cp --recursive gs://BUCKET/users/UID ./portee-sauvegarde/` convient aussi.

Coût : le transfert sortant revient à environ 0,12 $ par Go, sans franchise pour un bucket européen, soit environ 12 $ pour 100 Go et 123 $ pour 1 To (docs/COUTS.md). L’envoi de fichiers vers Google est gratuit.

### 6.4 Partitions de l’édition locale

L’édition locale (site GitHub Pages) garde ses partitions dans le navigateur, qui peut les effacer. Exportez-les régulièrement : Paramètres → Sauvegarde → « Exporter la bibliothèque » → « Exporter… ». Vous obtenez un fichier `.zip` avec les partitions, miniatures, collections, favoris et positions de lecture. Chaque fichier y porte son empreinte SHA-256.

Pour l’importer dans l’édition cloud : Paramètres → Migration et sauvegardes → « Importer une sauvegarde » → « Choisir le fichier… ». Les partitions déjà présentes (même SHA-256) sont ignorées : vous pouvez relancer l’import sans créer de doublons. L’édition locale relit le même fichier avec « Restaurer une sauvegarde ».

## 7. Comptes et accès

L’entrée dans la médiathèque dépend de la liste `config/access` (champ `emails`). L’accès aux consoles Google Cloud et Firebase n’en dépend pas : il découle du rôle Owner du projet.

### 7.1 Le propriétaire ne peut plus entrer, ou la liste est vide

L’application affiche « Accès non autorisé ». Remettez votre adresse dans la liste, de l’une de ces deux façons :

- Depuis un terminal, à la racine du dépôt, avec gcloud connecté à votre compte :

  ```sh
  npm run access -- list --project PROJECT_ID
  npm run access -- allow EMAIL --project PROJECT_ID
  ```

- Dans la console Firebase → Firestore → base `(default)` → `config` → `access` : ajoutez l’adresse au tableau `emails`. Si le document manque, créez la collection `config`, le document `access`, puis un champ `emails` de type array qui contient l’adresse (type string).

Cliquez ensuite sur « Réessayer » dans l’application, ou rechargez la page.

### 7.2 Appareil perdu ou compte à retirer

Pour retirer un invité, ou si un invité perd un appareil :

```sh
npm run access -- revoke EMAIL --project PROJECT_ID
```

La commande retire l’adresse de la liste, supprime l’autorisation `portee` du compte et révoque ses sessions.

Si vous perdez l’un de vos propres appareils :

1. Sur google.com/devices, déconnectez l’appareil perdu, puis changez le mot de passe de votre compte Google. Sinon, l’appareil pourrait se reconnecter avec Google.
2. Fermez toutes vos sessions Portée, puis rendez-vous l’accès :

   ```sh
   npm run access -- revoke EMAIL --project PROJECT_ID
   npm run access -- allow EMAIL --project PROJECT_ID
   ```

3. Reconnectez-vous sur vos autres appareils.

Ce qui se passe pour un compte révoqué :

- Toute nouvelle connexion est refusée aussitôt (« Accès non autorisé »).
- Une session déjà ouverte fonctionne au plus jusqu’à l’expiration de son jeton d’identité, valable une heure.
- Ses données restent en place (`users/UID` et ses fichiers). Réautoriser l’adresse lui rend la même bibliothèque.

## 8. Projet supprimé par erreur

Supprimer (arrêter) un projet le rend aussitôt inutilisable et le détache de son compte de facturation. Le projet passe à l’état `DELETE_REQUESTED` et reste restaurable 30 jours. Le bucket des fichiers, lui, n’est gardé que 7 jours, la durée de sa suppression réversible. Restaurez le projet dans les 7 jours pour retrouver les fichiers. Entre 7 et 30 jours, le projet revient sans eux.

1. Vérifiez l’état, puis restaurez le projet :

   ```sh
   gcloud projects describe PROJECT_ID --format="value(lifecycleState)"
   gcloud projects undelete PROJECT_ID
   ```

   Ou dans la console Google Cloud : « Manage resources » → « Resources pending deletion » → cochez le projet → « Restore ».

2. Rattachez la facturation, qui ne revient pas toute seule. Le rattachement peut échouer pendant quelques heures après la restauration : réessayez plus tard.

   ```sh
   gcloud billing accounts list
   gcloud billing projects link PROJECT_ID --billing-account=XXXXXX-XXXXXX-XXXXXX
   gcloud billing projects describe PROJECT_ID
   ```

   Remplacez `XXXXXX-XXXXXX-XXXXXX` par l’identifiant du compte de facturation (colonne `ACCOUNT_ID` de la première commande). La dernière commande doit afficher `billingEnabled: true`. Vérifiez aussi que le budget d’alerte existe toujours (console Google Cloud → Billing → « Budgets & alerts »).

3. Patientez : les services peuvent mettre jusqu’à 36 heures à repartir, et la connexion avec Google (client OAuth) de 1 à 3 jours.

4. Vérifiez chaque élément :

   ```sh
   gcloud firestore databases describe --database='(default)' --format="value(deleteProtectionState)"
   gcloud firestore backups schedules list --database='(default)'
   gcloud storage buckets describe gs://BUCKET --format="default(soft_delete_policy)"
   gcloud storage ls gs://BUCKET/users
   npx firebase functions:list --project PROJECT_ID
   curl -sSI https://PROJECT_ID.web.app/ | head -n 1
   ```

   Résultats attendus, dans l’ordre : `DELETE_PROTECTION_ENABLED` ; une planification quotidienne ; `retentionDurationSeconds: '604800'` (7 jours) ; les dossiers des utilisateurs ; les fonctions de Portée en europe-west9 ; une réponse HTTP 200.

5. Si les fonctions ou le site ne répondent toujours pas après 36 heures, redéployez avec `bash infra/deploy.sh PROJECT_ID`. Certains services doivent parfois être relancés à la main (voir la page Google sur la restauration d’un projet, dans les sources).

Prévention, facultative : un verrou (« lien » dans Google Cloud) bloque toute suppression du projet tant qu’il existe. La commande est en version alpha.

```sh
gcloud alpha resource-manager liens create --project=PROJECT_ID \
  --restrictions=resourcemanager.projects.delete --reason="Médiathèque Portée"
```

Pour supprimer un jour le projet, retirez d’abord ce verrou : `gcloud alpha resource-manager liens list --project=PROJECT_ID` donne son nom (colonne `NAME`), puis `gcloud alpha resource-manager liens delete NOM_DU_VERROU` le retire.

## 9. Exercice de restauration recommandé

Une procédure jamais essayée échoue souvent le jour où l’on en a besoin. Tous les 6 mois, faites cet exercice d’une heure environ, pour quelques centimes. Notez la date et le résultat.

- [ ] Importez un petit PDF de test dans Documents. Ouvrez-le et notez son `MEDIA_ID`, visible dans l’adresse (`…/lire/MEDIA_ID`). Attendez le lendemain, pour qu’une sauvegarde le contienne.
- [ ] Corbeille : mettez-le à la corbeille, puis restaurez-le depuis la page Corbeille. Il s’ouvre de nouveau.
- [ ] Suppression définitive : remettez-le à la corbeille, puis cliquez sur « Supprimer » et confirmez « Supprimer définitivement ». Notez l’heure.
- [ ] Fichiers : listez puis restaurez ses fichiers (section 4.2, étapes 1 et 2).
- [ ] Fiche : récupérez-la dans l’heure par le cas A. Une fois par an, utilisez plutôt le cas B, pour tester une restauration de sauvegarde. Réécrivez-la ensuite (étape 4) et vérifiez que le document s’ouvre.
- [ ] Nettoyage : supprimez la base temporaire (cas B), puis le document de test.
- [ ] Sauvegardes : `gcloud firestore backups list --location=europe-west9` affiche environ 7 sauvegardes `READY`, la dernière datant de moins de 24 heures.
- [ ] Protections : lancez les trois premières commandes de la section 8, étape 4, et comparez aux résultats attendus.
- [ ] Site : le tableau « Release history » liste bien les versions précédentes. Relevez le réglage « Release storage settings ».
- [ ] Accès : `npm run access -- list --project PROJECT_ID` n’affiche que les comptes attendus.
- [ ] Portabilité : faites un export de métadonnées et mettez à jour votre copie locale (section 6).
- [ ] Ce guide : corrigez ce qui ne correspond plus à la réalité.

## 10. Sources

Pages officielles consultées le 14 décembre 2026. Leur contenu est résumé et reformulé ici, sans reprise de passages entiers. Les options de chaque commande ont aussi été vérifiées avec `--help` (Google Cloud CLI 595.0.0, firebase-tools 15.39.0).

- [Sauvegardes Firestore planifiées](https://firebase.google.com/docs/firestore/backups) : contenu d’une sauvegarde (sans règle TTL), rétention, restauration dans une nouvelle base, coûts, sauvegardes conservées après la suppression de la base.
- [Gérer les bases Firestore](https://firebase.google.com/docs/firestore/manage-databases) : identifiants valides, délai de 5 minutes avant de réutiliser un identifiant, protection contre la suppression.
- [Restauration à un instant donné (PITR)](https://firebase.google.com/docs/firestore/pitr) : fenêtre de 7 jours, historique d’une heure sans PITR, facturation.
- [Tarifs Firestore](https://cloud.google.com/firestore/pricing) : stockage PITR, sauvegardes, restauration, absence de quota gratuit pour les bases nommées.
- [Export et import gérés Firestore](https://firebase.google.com/docs/firestore/manage-data/export-import) : bucket, droits, groupes de collections, écrasement à l’import, coûts.
- Référence REST Firestore : [documents.get](https://firebase.google.com/docs/firestore/reference/rest/v1/projects.databases.documents/get) (paramètre `readTime`), [documents.commit](https://firebase.google.com/docs/firestore/reference/rest/v1/projects.databases.documents/commit), [Write](https://firebase.google.com/docs/firestore/reference/rest/v1/Write) (remplacement complet, `REQUEST_TIME`, `increment`), [Database](https://firebase.google.com/docs/firestore/reference/rest/v1/projects.databases) (`deleteProtectionState`, durée de l’historique, quota gratuit), [Backup](https://firebase.google.com/docs/firestore/reference/rest/v1/projects.locations.backups).
- [Suppression réversible Cloud Storage](https://docs.cloud.google.com/storage/docs/soft-delete) : objets supprimés ou remplacés, restauration en nouvelle copie, sort du bucket quand le projet est supprimé.
- [Utiliser les objets supprimés](https://docs.cloud.google.com/storage/docs/use-soft-deleted-objects) : liste, restauration par numéro de génération, restauration en masse, droits nécessaires.
- [Suspendre les suppressions définitives](https://docs.cloud.google.com/storage/docs/pause-hard-deletions).
- [Configurer la suppression réversible](https://docs.cloud.google.com/storage/docs/use-soft-delete) : vérifier la politique d’un bucket.
- [Rôles IAM de Cloud Storage](https://docs.cloud.google.com/storage/docs/access-control/iam-roles) : droits du rôle Owner sur les objets, selon l’accès uniforme.
- [Buckets](https://docs.cloud.google.com/storage/docs/buckets) : règles de nommage, noms avec point soumis à vérification.
- [Gérer les canaux, publications et versions Hosting](https://firebase.google.com/docs/hosting/manage-hosting-resources) : historique, retour arrière, `hosting:clone`, nombre de versions gardées.
- [Gérer et déployer les règles de sécurité](https://firebase.google.com/docs/rules/manage-deploy) : le déploiement par le CLI écrase la console, délai de propagation.
- [Sessions Firebase Authentication](https://firebase.google.com/docs/auth/admin/manage-sessions) : jetons d’identité d’une heure, révocation des sessions.
- [Appareils connectés à un compte Google](https://support.google.com/accounts/answer/3067630).
- [Supprimer et restaurer un projet](https://docs.cloud.google.com/resource-manager/docs/delete-restore-projects) : fenêtre de 30 jours, facturation à rattacher, délais de reprise.
- [Verrous de projet (liens)](https://docs.cloud.google.com/resource-manager/docs/project-liens).
- [Fonctionnement de Cloud Shell](https://docs.cloud.google.com/shell/docs/how-cloud-shell-works) : disque persistant de 5 Go.
- [Référence de Google Cloud CLI](https://cloud.google.com/sdk/gcloud/reference).
- docs/COUTS.md : prix du stockage et du transfert sortant à Paris, taille estimée de la base.
