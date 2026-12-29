#!/usr/bin/env bash
# Build the site and upload it to its Amplify app. Needs the AWS CLI signed in. Usage: npm run deploy
set -euo pipefail
cd "$(dirname "$0")/.."
APP="${AMPLIFY_APP_ID:-d2j48iwrwlngxp}" BRANCH="${AMPLIFY_BRANCH:-main}" REGION="${AWS_REGION:-us-east-1}"
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
npm run build
(cd dist && zip -qr "$TMP/site.zip" .)
read -r JOB URL < <(aws amplify create-deployment --region "$REGION" --app-id "$APP" --branch-name "$BRANCH" --query '[jobId,zipUploadUrl]' --output text)
curl -fsS -o /dev/null -T "$TMP/site.zip" "$URL"
aws amplify start-deployment --region "$REGION" --app-id "$APP" --branch-name "$BRANCH" --job-id "$JOB" >/dev/null
for _ in $(seq 60); do
  STATUS="$(aws amplify get-job --region "$REGION" --app-id "$APP" --branch-name "$BRANCH" --job-id "$JOB" --query job.summary.status --output text)"
  case "$STATUS" in
    SUCCEED) echo "Live: https://$BRANCH.$APP.amplifyapp.com"; exit 0 ;;
    FAILED|CANCELLED) echo "Deployment $JOB: $STATUS" >&2; exit 1 ;;
  esac
  sleep 5
done
echo "Deployment $JOB is still running" >&2; exit 1
