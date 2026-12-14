# Mise en production sur Google Cloud

Ce guide met en ligne l’édition cloud de Portée dans un projet Google Cloud à vous, en région europe-west9 (Paris). Comptez une demi-heure. Le site GitHub Pages actuel n’est pas touché : il reste en place tant que vous n’avez pas validé la nouvelle version.

## Ce dont vous avez besoin

- Votre compte Google (celui qui sera propriétaire du projet et de la médiathèque).
- Un compte de facturation Google Cloud (moyen de paiement). Firestore, Cloud Storage en Europe et les fonctions exigent le forfait **Blaze** (paiement à l’usage). Estimation : environ 5 $ par mois pour 100 Go stockés, 38 $ pour 1 To ; le détail est dans [COUTS.md](COUTS.md).
- Le plus simple : **Cloud Shell** (https://shell.cloud.google.com), où `gcloud`, Node.js et Git sont déjà installés et connectés à votre compte. Sinon, sur votre ordinateur : [gcloud](https://cloud.google.com/sdk/docs/install), Node.js 24 et Git.

## 1. Récupérer le code

```bash
git clone https://github.com/aure58500-pixel/mediatheque.git
cd mediatheque
git checkout gcp/migration      # ou main, une fois la pull request fusionnée
```

Hors de Cloud Shell : `gcloud auth login`, puis `npx firebase-tools@15 login`.

## 2. Configurer le projet (une seule fois)

Choisissez un identifiant de projet unique (6 à 30 caractères, minuscules, chiffres et tirets), par exemple `portee-camille`. Trouvez l’identifiant de votre compte de facturation avec `gcloud billing accounts list`.

```bash
PROJECT_ID=portee-camille \
OWNER_EMAIL=votre.adresse@gmail.com \
BILLING_ACCOUNT=XXXXXX-XXXXXX-XXXXXX \
BUDGET_AMOUNT=30 \
GITHUB_REPOSITORY=aure58500-pixel/mediatheque \
bash infra/setup-gcp.sh
```

Le script vérifie l’existant à chaque étape et peut être relancé sans risque. Il :

1. crée le projet s’il n’existe pas, puis **demande de taper OUI** avant d’associer la facturation ;
2. active uniquement les API nécessaires ;
3. ajoute Firebase et l’application web ;
4. crée la base Firestore à Paris, protégée contre la suppression, avec une sauvegarde quotidienne gardée 7 jours ;
5. crée le bucket à Paris : accès uniforme, aucun accès public possible, suppression réversible de 7 jours, CORS limité aux adresses du site ;
6. crée le compte de service des fonctions avec les seuls rôles nécessaires (et aucune clé) ;
7. limite la clé d’API web aux adresses du site ;
8. autorise votre adresse e-mail à ouvrir la médiathèque ;
9. crée le budget mensuel avec des alertes à 50 %, 90 %, 100 % et 150 %, et une alerte de prévision. **Un budget n’arrête aucune dépense** : il envoie des e-mails ;
10. si `GITHUB_REPOSITORY` est fourni, prépare la publication du site depuis GitHub sans clé (fédération d’identité) et affiche les trois variables à créer dans GitHub.

`ENABLE_CONVERSIONS=1` prépare aussi la Transcoder API. Ne l’utilisez qu’après avoir lu la partie conversion de [COUTS.md](COUTS.md) : les conversions restent de toute façon bloquées tant que vous ne les activez pas explicitement (voir plus bas).

## 3. Deux réglages à faire dans la console (une seule fois)

Ces deux réglages ne sont pas disponibles en ligne de commande :

1. **Activer la connexion Google** : console Firebase → votre projet → Authentication → Commencer → Méthode de connexion → Google → Activer → Enregistrer.
2. **Autoriser la page de connexion du site** (indispensable sur iPhone, iPad et Safari, qui bloquent les cookies tiers) : console Google Cloud → API et services → Identifiants → « Web client (auto created by Google Service) » → URI de redirection autorisés → ajouter `https://PROJECT_ID.web.app/__/auth/handler` → Enregistrer.

## 4. Déployer

```bash
bash infra/deploy.sh PROJECT_ID
```

Le script installe les dépendances, vérifie les types et le lint, lance les tests sur émulateurs si Java est présent, génère la configuration web, construit l’édition cloud, vérifie qu’aucun secret n’est publié, puis déploie les règles, les index (avec la règle TTL), les fonctions et le site. Il contrôle enfin que le site répond avec ses en-têtes de sécurité et que les liens profonds fonctionnent.

Le site est alors à l’adresse `https://PROJECT_ID.web.app`.

Pour ne republier que le site : `bash infra/deploy.sh PROJECT_ID hosting`.

## 5. Vérifier en production

Faites ces vérifications une fois, sur un ordinateur et sur un téléphone. Les tests automatiques tournent sur les émulateurs Firebase : seule cette étape confirme le fonctionnement réel.

- [ ] Connexion avec votre compte Google : la médiathèque s’ouvre.
- [ ] Connexion avec un autre compte Google : « Accès non autorisé ».
- [ ] Import d’une vidéo de plusieurs Go : progression, puis lecture et avance rapide.
- [ ] Import d’un MP3, d’un EPUB, d’un PDF et d’une photo : chacun dans sa catégorie, avec sa vignette.
- [ ] Lecture commencée sur l’ordinateur, reprise sur le téléphone au même endroit.
- [ ] Téléchargement de l’original : le fichier est identique.
- [ ] Corbeille : restauration, puis suppression définitive.
- [ ] Paramètres → Migration et sauvegardes : import de la sauvegarde de l’édition locale (voir [MIGRATION.md](MIGRATION.md)).
- [ ] Console Google Cloud → Facturation → Budgets : le budget existe.

## 6. Ajouter ou retirer un membre de la famille

```bash
npm run access -- allow prenom@gmail.com --project PROJECT_ID
npm run access -- revoke prenom@gmail.com --project PROJECT_ID
npm run access -- list --project PROJECT_ID
```

Chaque compte a sa propre médiathèque, invisible des autres.

## 7. Publication automatique depuis GitHub (facultatif)

Après l’étape 2 avec `GITHUB_REPOSITORY`, créez dans GitHub (Settings → Secrets and variables → Actions → **Variables**) les trois variables affichées par le script : `GCP_PROJECT_ID`, `GCP_WORKLOAD_IDENTITY_PROVIDER`, `GCP_DEPLOY_SERVICE_ACCOUNT`. Ce ne sont pas des secrets. Le workflow « Publication Firebase Hosting » (onglet Actions, lancement manuel, branche `main`) publie alors le site. Il ne peut pas modifier les fonctions, les règles ni les données : le backend se déploie avec `infra/deploy.sh`.

## 8. Activer les conversions vidéo (facultatif, payant)

Les conversions coûtent environ 3,60 $ pour un film de 2 heures en 1080p. Trois verrous doivent être levés :

1. `ENABLE_CONVERSIONS=1 bash infra/setup-gcp.sh` (avec les mêmes variables qu’à l’étape 2) ;
2. `CONVERSIONS_ENABLED=true` dans `functions/.env`, puis `bash infra/deploy.sh PROJECT_ID` ;
3. dans la console Firebase → Firestore, document `config/limits` : `conversions` = `{ enabled: true, maxMinutesPerMonth: 300 }` (le quota mensuel, en minutes de vidéo produite).

Chaque conversion affiche son coût et demande une confirmation.

## 9. Retirer le site GitHub Pages (après validation)

Quand la version Google Cloud vous convient et que vos partitions y sont migrées : GitHub → Settings → Pages → désactiver la publication. Gardez le fichier de sauvegarde ZIP exporté depuis l’édition locale.

## En cas de problème

| Symptôme | Cause probable | Solution |
| --- | --- | --- |
| « Ce domaine n’est pas autorisé » à la connexion | domaine absent des domaines autorisés d’Authentication | console Firebase → Authentication → Paramètres → Domaines autorisés |
| La connexion boucle sur iPhone | URI de redirection manquante | étape 3, point 2 |
| « Accès non autorisé » pour vous | adresse absente de la liste | `npm run access -- allow …`, puis « Réessayer » |
| Import refusé « par les règles de sécurité » | règles Storage non déployées, ou rôle inter-services manquant | relancer `infra/setup-gcp.sh` puis `infra/deploy.sh` |
| Vidéo illisible | format ou codec non lu par ce navigateur | télécharger l’original, ou conversion (étape 8) |
| Déploiement des fonctions refusé | compte de service absent | relancer `infra/setup-gcp.sh` |

Retour arrière et restauration : [RESTAURATION.md](RESTAURATION.md).
