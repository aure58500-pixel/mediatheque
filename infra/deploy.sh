#!/usr/bin/env bash
# Déploiement de Portée sur Firebase / Google Cloud (après infra/setup-gcp.sh).
#
#   infra/deploy.sh <project-id>            tout : règles, index, fonctions, site
#   infra/deploy.sh <project-id> hosting    seulement le site
#
# Vérifie le code (types, lint, tests sur émulateurs si Java est présent),
# construit l’édition cloud, déploie, puis contrôle le site publié.
# Prérequis : Node.js 24, « npx firebase-tools login » (ou Cloud Shell).
set -euo pipefail

PROJECT_ID="${1:?Usage : infra/deploy.sh <project-id> [hosting]}"
SCOPE="${2:-all}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
FIREBASE=(npx --yes firebase-tools@15)
say() { printf '\n\033[1m▸ %s\033[0m\n' "$*"; }
fail() { printf '\n\033[31m✗ %s\033[0m\n' "$*" >&2; exit 1; }

case "$PROJECT_ID" in demo-*) fail "« $PROJECT_ID » est le projet fictif des émulateurs." ;; esac

say "Dépendances"
npm ci --no-audit --no-fund
npm --prefix functions ci --no-audit --no-fund

say "Vérifications"
npm run typecheck
npm run lint
if command -v java >/dev/null; then
  npm test
else
  printf '  Java absent : tests sur émulateurs ignorés (lancez « npm test » ailleurs avant de déployer).\n'
fi

if [ "$SCOPE" = "all" ]; then
  gcloud iam service-accounts describe "portee-functions@${PROJECT_ID}.iam.gserviceaccount.com" --project="$PROJECT_ID" >/dev/null 2>&1 \
    || fail "Compte de service des fonctions absent : lancez d’abord infra/setup-gcp.sh."
fi

say "Construction de l’édition cloud"
node infra/web-config.mjs "$PROJECT_ID"
npx vite build --mode production
# Garde-fou : aucune clé privée ni identifiant de compte de service dans ce qui est publié.
if grep -RIlE 'PRIVATE KEY|"private_key"|client_secret' dist >/dev/null; then fail "Secret détecté dans dist/ : publication annulée."; fi
grep -q "VITE_FIREBASE_PROJECT_ID\|$PROJECT_ID" -r dist/assets >/dev/null || fail "Le build ne contient pas la configuration du projet."

say "Déploiement ($SCOPE)"
if [ "$SCOPE" = "hosting" ]; then
  "${FIREBASE[@]}" deploy --project "$PROJECT_ID" --only hosting --non-interactive
else
  "${FIREBASE[@]}" deploy --project "$PROJECT_ID" --only firestore:rules,firestore:indexes,storage,functions,hosting --non-interactive
fi

say "Contrôle du site publié"
URL="https://$PROJECT_ID.web.app"
HEADERS="$(curl -fsSI "$URL/")" || fail "$URL ne répond pas."
grep -qi '^content-security-policy:' <<<"$HEADERS" || fail "En-tête Content-Security-Policy absent."
grep -qi '^strict-transport-security:' <<<"$HEADERS" || fail "En-tête Strict-Transport-Security absent."
curl -fsS "$URL/films" | grep -q '<div id="root">' || fail "Les liens profonds ne renvoient pas l’application."
printf '\n  Site publié : %s\n  Retour arrière du site : console Firebase → Hosting → historique des versions → Restaurer\n  (ou « npx firebase-tools@15 hosting:clone %s@<version> %s:live --project %s »), voir docs/RESTAURATION.md.\n' "$URL" "$PROJECT_ID" "$PROJECT_ID" "$PROJECT_ID"
