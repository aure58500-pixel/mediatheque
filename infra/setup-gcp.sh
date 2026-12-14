#!/usr/bin/env bash
# Configuration initiale de Portée sur Google Cloud (à lancer une seule fois,
# depuis Cloud Shell ou un poste où gcloud et Node.js 24 sont installés).
# Chaque étape vérifie l’état existant : le script peut être relancé sans danger.
#
#   PROJECT_ID=ma-mediatheque OWNER_EMAIL=moi@gmail.com BILLING_ACCOUNT=XXXXXX-XXXXXX-XXXXXX \
#   BUDGET_AMOUNT=30 infra/setup-gcp.sh
#
# Variables :
#   PROJECT_ID        identifiant du projet (créé s’il n’existe pas)            obligatoire
#   OWNER_EMAIL       compte Google du propriétaire, autorisé à se connecter     obligatoire
#   BILLING_ACCOUNT   compte de facturation à associer (forfait Blaze)           obligatoire
#   BUDGET_AMOUNT     budget mensuel d’alerte, dans la devise du compte (ex. 30) obligatoire
#   REGION            région des ressources                       défaut europe-west9 (Paris)
#   GITHUB_REPOSITORY dépôt autorisé à publier le site (owner/repo), facultatif :
#                     crée la fédération d’identité GitHub → Google Cloud, sans clé
#   FIRESTORE_BACKUPS 1 = sauvegarde quotidienne de Firestore gardée 7 jours (défaut 1)
#   ENABLE_CONVERSIONS 1 = prépare la Transcoder API (payante à l’usage ; défaut 0)
#
# Ce script ne déploie pas l’application : voir infra/deploy.sh.
# Il ne crée et ne télécharge aucune clé de compte de service.
set -euo pipefail

say() { printf '\n\033[1m▸ %s\033[0m\n' "$*"; }
note() { printf '  %s\n' "$*"; }
fail() { printf '\n\033[31m✗ %s\033[0m\n' "$*" >&2; exit 1; }

: "${PROJECT_ID:?PROJECT_ID manquant}"
: "${OWNER_EMAIL:?OWNER_EMAIL manquant}"
: "${BILLING_ACCOUNT:?BILLING_ACCOUNT manquant (gcloud billing accounts list)}"
: "${BUDGET_AMOUNT:?BUDGET_AMOUNT manquant (ex. 30)}"
REGION="${REGION:-europe-west9}"
FIRESTORE_BACKUPS="${FIRESTORE_BACKUPS:-1}"
ENABLE_CONVERSIONS="${ENABLE_CONVERSIONS:-0}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
FIREBASE=(npx --yes firebase-tools@15)
FUNCTIONS_SA="portee-functions@${PROJECT_ID}.iam.gserviceaccount.com"

command -v gcloud >/dev/null || fail "gcloud est introuvable (https://cloud.google.com/sdk/docs/install)."
command -v node >/dev/null || fail "Node.js 24 est introuvable."
ACCOUNT="$(gcloud auth list --filter=status:ACTIVE --format='value(account)' | head -1)"
[ -n "$ACCOUNT" ] || fail "Aucun compte Google connecté : lancez « gcloud auth login »."
say "Compte Google utilisé : $ACCOUNT — projet : $PROJECT_ID — région : $REGION"

# ── 1. Projet et facturation ─────────────────────────────────────────────
if ! gcloud projects describe "$PROJECT_ID" >/dev/null 2>&1; then
  say "Création du projet $PROJECT_ID"
  gcloud projects create "$PROJECT_ID" --name="Portée"
fi
gcloud config set project "$PROJECT_ID" >/dev/null
PROJECT_NUMBER="$(gcloud projects describe "$PROJECT_ID" --format='value(projectNumber)')"

CURRENT_BILLING="$(gcloud billing projects describe "$PROJECT_ID" --format='value(billingAccountName)' 2>/dev/null || true)"
if [ "$CURRENT_BILLING" != "billingAccounts/$BILLING_ACCOUNT" ]; then
  say "Association du compte de facturation $BILLING_ACCOUNT (forfait Blaze)"
  note "Cette étape active la facturation à l’usage du projet. Rien n’est facturé tant que"
  note "l’application n’est pas déployée et utilisée ; voir docs/COUTS.md."
  read -r -p "  Tapez OUI pour confirmer : " answer
  [ "$answer" = "OUI" ] || fail "Facturation non activée : arrêt."
  gcloud billing projects link "$PROJECT_ID" --billing-account="$BILLING_ACCOUNT"
fi

# ── 2. API nécessaires (et seulement celles-ci) ─────────────────────────
say "Activation des API"
APIS=(
  firebase.googleapis.com firebasehosting.googleapis.com firebaserules.googleapis.com
  firebasestorage.googleapis.com storage.googleapis.com firestore.googleapis.com
  identitytoolkit.googleapis.com securetoken.googleapis.com
  cloudfunctions.googleapis.com run.googleapis.com cloudbuild.googleapis.com
  artifactregistry.googleapis.com
  iamcredentials.googleapis.com iam.googleapis.com apikeys.googleapis.com
  logging.googleapis.com monitoring.googleapis.com
  cloudbilling.googleapis.com billingbudgets.googleapis.com
)
[ "$ENABLE_CONVERSIONS" = "1" ] && APIS+=(transcoder.googleapis.com)
gcloud services enable "${APIS[@]}" --project="$PROJECT_ID"

# ── 3. Firebase et application web ──────────────────────────────────────
say "Firebase"
if ! "${FIREBASE[@]}" projects:list --json 2>/dev/null | grep -q "\"projectId\": \"$PROJECT_ID\""; then
  "${FIREBASE[@]}" projects:addfirebase "$PROJECT_ID" || fail "Ajout de Firebase impossible : acceptez d’abord les conditions sur https://console.firebase.google.com puis relancez."
fi
if ! "${FIREBASE[@]}" apps:list WEB --project "$PROJECT_ID" 2>/dev/null | grep -q "Portée"; then
  "${FIREBASE[@]}" apps:create WEB "Portée" --project "$PROJECT_ID"
fi

# ── 4. Firestore (Paris), protégé contre la suppression ─────────────────
say "Base Firestore en $REGION"
if ! gcloud firestore databases describe --database='(default)' --project="$PROJECT_ID" >/dev/null 2>&1; then
  gcloud firestore databases create --database='(default)' --location="$REGION" --type=firestore-native --delete-protection --project="$PROJECT_ID"
else
  gcloud firestore databases update --database='(default)' --delete-protection --project="$PROJECT_ID" >/dev/null
fi
if [ "$FIRESTORE_BACKUPS" = "1" ] && ! gcloud firestore backups schedules list --database='(default)' --project="$PROJECT_ID" --format='value(name)' | grep -q .; then
  note "Sauvegarde quotidienne, conservée 7 jours (quelques centimes par mois pour une médiathèque personnelle)."
  gcloud firestore backups schedules create --database='(default)' --recurrence=daily --retention=7d --project="$PROJECT_ID"
fi

# ── 5. Bucket Cloud Storage par défaut (Paris), privé ───────────────────
say "Bucket Cloud Storage en $REGION"
TOKEN="$(gcloud auth print-access-token)"
BUCKET="$(curl -fsS -H "Authorization: Bearer $TOKEN" -H "x-goog-user-project: $PROJECT_ID" \
  "https://firebasestorage.googleapis.com/v1alpha/projects/$PROJECT_ID/defaultBucket" 2>/dev/null | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{const b=JSON.parse(s).bucket?.name??"";console.log(b.replace(/^projects\/[^/]+\/buckets\//,""))}catch{console.log("")}})' || true)"
if [ -z "$BUCKET" ]; then
  curl -fsS -X POST -H "Authorization: Bearer $TOKEN" -H "x-goog-user-project: $PROJECT_ID" -H 'Content-Type: application/json' \
    -d "{\"location\":\"$REGION\",\"storageClass\":\"STANDARD\"}" \
    "https://firebasestorage.googleapis.com/v1alpha/projects/$PROJECT_ID/defaultBucket" >/dev/null \
    || fail "Création du bucket impossible par l’API : console Firebase → Storage → Commencer → région $REGION, puis relancez."
  BUCKET="$PROJECT_ID.firebasestorage.app"
fi
LOCATION="$(gcloud storage buckets describe "gs://$BUCKET" --format='value(location)' | tr '[:upper:]' '[:lower:]')"
[ "$LOCATION" = "$REGION" ] || note "Attention : le bucket gs://$BUCKET est en $LOCATION (et non $REGION)."
CORS="$(mktemp)"; sed "s/__PROJECT_ID__/$PROJECT_ID/g" "$ROOT/infra/cors.json" > "$CORS"
gcloud storage buckets update "gs://$BUCKET" \
  --uniform-bucket-level-access --public-access-prevention \
  --soft-delete-duration=7d --cors-file="$CORS"
rm -f "$CORS"
note "gs://$BUCKET : accès uniforme, aucun accès public possible, suppression réversible 7 jours."
# Les règles Storage lisent la fiche Firestore préparée par prepareUpload (règles inter-services) :
# l’agent de service de Cloud Storage for Firebase doit pouvoir lire Firestore.
gcloud beta services identity create --service=firebasestorage.googleapis.com --project="$PROJECT_ID" >/dev/null
gcloud projects add-iam-policy-binding "$PROJECT_ID" \
  --member="serviceAccount:service-$PROJECT_NUMBER@gcp-sa-firebasestorage.iam.gserviceaccount.com" \
  --role=roles/firebaserules.firestoreServiceAgent --condition=None >/dev/null

# ── 6. Identité des fonctions : rôles minimaux, aucune clé ──────────────
say "Compte de service des fonctions ($FUNCTIONS_SA)"
gcloud iam service-accounts describe "$FUNCTIONS_SA" >/dev/null 2>&1 \
  || gcloud iam service-accounts create portee-functions --display-name="Portée — fonctions" --project="$PROJECT_ID"
for role in roles/datastore.user roles/firebaseauth.admin roles/logging.logWriter; do
  gcloud projects add-iam-policy-binding "$PROJECT_ID" --member="serviceAccount:$FUNCTIONS_SA" --role="$role" --condition=None >/dev/null
done
gcloud storage buckets add-iam-policy-binding "gs://$BUCKET" --member="serviceAccount:$FUNCTIONS_SA" --role=roles/storage.objectAdmin >/dev/null
# URL signées V4 sans clé : la fonction signe avec sa propre identité (IAM signBlob).
gcloud iam service-accounts add-iam-policy-binding "$FUNCTIONS_SA" --member="serviceAccount:$FUNCTIONS_SA" --role=roles/iam.serviceAccountTokenCreator >/dev/null
# Le compte qui déploie doit pouvoir « agir en tant que » ce compte.
gcloud iam service-accounts add-iam-policy-binding "$FUNCTIONS_SA" --member="user:$ACCOUNT" --role=roles/iam.serviceAccountUser >/dev/null
if [ "$ENABLE_CONVERSIONS" = "1" ]; then
  gcloud projects add-iam-policy-binding "$PROJECT_ID" --member="serviceAccount:$FUNCTIONS_SA" --role=roles/transcoder.admin --condition=None >/dev/null
  gcloud beta services identity create --service=transcoder.googleapis.com --project="$PROJECT_ID" >/dev/null
  gcloud storage buckets add-iam-policy-binding "gs://$BUCKET" --member="serviceAccount:service-$PROJECT_NUMBER@gcp-sa-transcoder.iam.gserviceaccount.com" --role=roles/storage.objectAdmin >/dev/null
  note "Transcoder API prête. Les conversions restent bloquées tant que CONVERSIONS_ENABLED=false (functions/.env) et config/limits.conversions ne sont pas activés."
fi

# ── 7. Clé d’API web : limitée aux adresses du site ─────────────────────
say "Restriction de la clé d’API web"
KEY="$(gcloud services api-keys list --project="$PROJECT_ID" --filter='displayName~"Browser key"' --format='value(name)' | head -1)"
if [ -n "$KEY" ]; then
  gcloud services api-keys update "$KEY" --project="$PROJECT_ID" \
    --allowed-referrers="https://$PROJECT_ID.web.app/*,https://$PROJECT_ID.firebaseapp.com/*" >/dev/null
  note "Clé utilisable seulement depuis https://$PROJECT_ID.web.app et https://$PROJECT_ID.firebaseapp.com."
else
  note "Clé web introuvable (elle est créée avec l’application web) : à restreindre dans la console, API et services → Identifiants."
fi

# ── 8. Accès privé : liste des comptes autorisés ────────────────────────
say "Compte autorisé : $OWNER_EMAIL"
node "$ROOT/scripts/access.mjs" allow "$OWNER_EMAIL" --project "$PROJECT_ID"

# ── 9. Budget et alertes (ce n’est PAS un plafond de dépenses) ──────────
say "Budget mensuel d’alerte : $BUDGET_AMOUNT"
CURRENCY="$(gcloud billing accounts describe "$BILLING_ACCOUNT" --format='value(currencyCode)')"
if ! gcloud billing budgets list --billing-account="$BILLING_ACCOUNT" --format='value(displayName)' | grep -qx "Portée — $PROJECT_ID"; then
  gcloud billing budgets create --billing-account="$BILLING_ACCOUNT" \
    --display-name="Portée — $PROJECT_ID" \
    --budget-amount="${BUDGET_AMOUNT}${CURRENCY}" \
    --filter-projects="projects/$PROJECT_ID" \
    --threshold-rule=percent=0.5 --threshold-rule=percent=0.9 \
    --threshold-rule=percent=1.0 --threshold-rule=percent=1.5 \
    --threshold-rule=percent=1.0,basis=forecasted-spend
fi
note "Alertes par e-mail aux administrateurs de facturation à 50 %, 90 %, 100 % et 150 %, et si la"
note "prévision du mois dépasse le budget. Un budget n’arrête AUCUNE dépense : il prévient seulement."

# ── 10. Publication depuis GitHub sans clé (facultatif) ─────────────────
if [ -n "${GITHUB_REPOSITORY:-}" ]; then
  say "Fédération d’identité pour $GITHUB_REPOSITORY (publication du site uniquement)"
  DEPLOY_SA="portee-deploy@${PROJECT_ID}.iam.gserviceaccount.com"
  gcloud iam workload-identity-pools describe github --location=global >/dev/null 2>&1 \
    || gcloud iam workload-identity-pools create github --location=global --display-name="GitHub Actions"
  gcloud iam workload-identity-pools providers describe github --location=global --workload-identity-pool=github >/dev/null 2>&1 \
    || gcloud iam workload-identity-pools providers create-oidc github --location=global --workload-identity-pool=github \
      --issuer-uri="https://token.actions.githubusercontent.com" \
      --attribute-mapping="google.subject=assertion.sub,attribute.repository=assertion.repository,attribute.ref=assertion.ref" \
      --attribute-condition="assertion.repository=='$GITHUB_REPOSITORY' && assertion.ref=='refs/heads/main'"
  gcloud iam service-accounts describe "$DEPLOY_SA" >/dev/null 2>&1 \
    || gcloud iam service-accounts create portee-deploy --display-name="Portée — publication du site"
  for role in roles/firebasehosting.admin roles/firebase.viewer roles/serviceusage.serviceUsageConsumer; do
    gcloud projects add-iam-policy-binding "$PROJECT_ID" --member="serviceAccount:$DEPLOY_SA" --role="$role" --condition=None >/dev/null
  done
  gcloud iam service-accounts add-iam-policy-binding "$DEPLOY_SA" --role=roles/iam.workloadIdentityUser \
    --member="principalSet://iam.googleapis.com/projects/$PROJECT_NUMBER/locations/global/workloadIdentityPools/github/attribute.repository/$GITHUB_REPOSITORY" >/dev/null
  note "Variables à créer dans GitHub (Settings → Secrets and variables → Actions → Variables) :"
  note "  GCP_PROJECT_ID=$PROJECT_ID"
  note "  GCP_WORKLOAD_IDENTITY_PROVIDER=projects/$PROJECT_NUMBER/locations/global/workloadIdentityPools/github/providers/github"
  note "  GCP_DEPLOY_SERVICE_ACCOUNT=$DEPLOY_SA"
fi

say "Configuration terminée"
cat <<EOF

  Reste une étape manuelle, dans la console Firebase (https://console.firebase.google.com/project/$PROJECT_ID) :
    1. Authentication → Commencer → Méthode de connexion → Google → Activer → Enregistrer.
    2. Console Google Cloud → API et services → Identifiants → « Web client (auto created by Google Service) »
       → URI de redirection autorisés → ajouter https://$PROJECT_ID.web.app/__/auth/handler
       (connexion sur téléphone et Safari, où les cookies tiers sont bloqués).

  Ensuite : infra/deploy.sh $PROJECT_ID
EOF
