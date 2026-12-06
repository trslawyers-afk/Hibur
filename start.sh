#!/usr/bin/env bash
# Starts everything (Mac/Linux). Windows: double-click start.cmd
set -e
cd "$(dirname "$0")"
command -v docker >/dev/null || { echo "Docker is not installed. Install Docker Desktop first."; exit 1; }
docker info >/dev/null 2>&1 || { echo "Docker is not running. Open Docker Desktop and try again."; exit 1; }
if [ ! -f .env ]; then
  secret() { LC_ALL=C tr -dc 'A-Za-z0-9' </dev/urandom | head -c 48; }
  sed -e "s/^AUTH_SECRET=.*/AUTH_SECRET=$(secret)/" -e "s/^LIVEKIT_API_SECRET=.*/LIVEKIT_API_SECRET=$(secret)/" .env.example > .env
  echo "Created .env with random secrets"
fi
docker compose up -d --build
echo "Waiting for the app to start..."
for i in $(seq 1 90); do
  if curl -fs http://localhost:3000/api/health >/dev/null 2>&1; then
    echo ""; echo "Ready! Open http://localhost:3000"; exit 0
  fi
  sleep 2
done
echo "The app did not answer yet. Check: docker compose logs web"
