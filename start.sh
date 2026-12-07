#!/usr/bin/env bash
# Starts everything (Mac/Linux). Windows: double-click start.cmd
set -e
cd "$(dirname "$0")"
command -v docker >/dev/null || { echo "Docker is not installed. Install Docker Desktop first."; exit 1; }
docker info >/dev/null 2>&1 || { echo "Docker is not running. Open Docker Desktop and try again."; exit 1; }
if [ ! -f .env ]; then
  secret() { LC_ALL=C tr -dc 'A-Za-z0-9' </dev/urandom | head -c 48; }
  sed -e "s/^AUTH_SECRET=.*/AUTH_SECRET=$(secret)/" -e "s/^LIVEKIT_API_SECRET=.*/LIVEKIT_API_SECRET=$(secret)/" -e "s/^S3_SECRET_KEY=.*/S3_SECRET_KEY=$(secret)/" .env.example > .env
  echo "Created .env with random secrets"
fi
# Upgrade an older .env with settings added in later stages
grep -q '^OWNER_EMAILS=' .env || printf '\n# Emails that get everything free and unlimited (comma-separated)\nOWNER_EMAILS=\n' >> .env
if ! grep -q '^S3_SECRET_KEY=' .env; then
  printf '\nS3_ACCESS_KEY=hibur\nS3_SECRET_KEY=%s\nAPP_URL=http://localhost:3000\n' "$(LC_ALL=C tr -dc 'A-Za-z0-9' </dev/urandom | head -c 48)" >> .env
fi
# The media server must announce an IP that both your browser and the recorder can reach:
# the computer's own network IP. Detected on every start unless set in .env
NODE_IP=$(grep -E '^LIVEKIT_NODE_IP=' .env | cut -d= -f2 | tr -d '[:space:]')
if [ -z "$NODE_IP" ] || [ "$NODE_IP" = "auto" ] || [ "$NODE_IP" = "127.0.0.1" ]; then
  NODE_IP=$(ip -4 route get 1.1.1.1 2>/dev/null | awk '{for(i=1;i<=NF;i++) if($i=="src") print $(i+1)}')
  [ -z "$NODE_IP" ] && NODE_IP=$(ipconfig getifaddr en0 2>/dev/null || ipconfig getifaddr en1 2>/dev/null)
  [ -z "$NODE_IP" ] && NODE_IP=$(hostname -I 2>/dev/null | awk '{print $1}')
  [ -z "$NODE_IP" ] && { NODE_IP=127.0.0.1; echo "Could not detect network IP; recording will not work"; }
fi
export LIVEKIT_NODE_IP="$NODE_IP"
echo "Media server IP: $LIVEKIT_NODE_IP"
docker compose up -d --build
echo "Waiting for the app to start..."
for i in $(seq 1 90); do
  if curl -fs http://localhost:3000/api/health >/dev/null 2>&1; then
    echo ""; echo "Ready! Open http://localhost:3000"
    if [ "$LIVEKIT_NODE_IP" != "127.0.0.1" ]; then
      echo "From a phone or another computer on the same Wi-Fi: https://$LIVEKIT_NODE_IP:8443"
      echo "  (first time on that device, install the certificate: http://$LIVEKIT_NODE_IP:8080/hibur-ca.crt)"
    fi
    exit 0
  fi
  sleep 2
done
echo "The app did not answer yet. Check: docker compose logs web"
