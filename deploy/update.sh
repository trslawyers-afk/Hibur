#!/usr/bin/env bash
# Updates Hibur on the internet server to the latest version (keeps all data and settings):
#   sudo bash /opt/hibur/deploy/update.sh
set -euo pipefail
cd "$(dirname "$0")/.."
git pull --ff-only
docker compose pull --ignore-buildable --quiet || true
docker compose up -d --build
docker image prune -f >/dev/null
echo "Updated: $(cat .env | grep '^APP_URL=' | cut -d= -f2)"
