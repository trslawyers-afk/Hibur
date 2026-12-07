#!/usr/bin/env bash
# Installs Hibur on a fresh Ubuntu internet server (22.04 / 24.04, x86 or ARM).
# Usually runs by itself when the server is created (see docs/deploy.md), but it is
# safe to run again by hand: sudo bash /opt/hibur/deploy/install.sh
#
# Settings (environment variables, all optional):
#   OWNER_EMAILS        emails that get every feature free (comma-separated)
#   DUCKDNS_DOMAIN      free address from duckdns.org, e.g. "my-meetings" -> my-meetings.duckdns.org
#   DUCKDNS_TOKEN       the token shown on duckdns.org (keeps the address pointing at this server)
#   HIBUR_DOMAIN        your own domain instead (its DNS A record must point at this server)
#   GMAIL_ADDRESS       send invitations from this Gmail account...
#   GMAIL_APP_PASSWORD  ...with a Gmail "app password" (16 letters)
# Without a domain, a free <ip>.sslip.io address is used.
set -euo pipefail

# Everything runs inside { }: bash reads the whole script before starting, so nothing below can
# swallow the rest of it when it arrives through "curl ... | bash"
{
exec </dev/null

REPO="${HIBUR_REPO:-https://github.com/trslawyers-afk/hibur.git}"
BRANCH="${HIBUR_BRANCH:-main}"
DIR="${HIBUR_DIR:-/opt/hibur}"
LOG=/var/log/hibur-install.log

[ "$(id -u)" = 0 ] || { echo "Run as root (sudo)"; exit 1; }
exec > >(tee -a "$LOG") 2>&1
echo "=== Hibur install started $(date -u) ==="
export DEBIAN_FRONTEND=noninteractive

wait_for_apt() {
  for _ in $(seq 1 120); do
    if ! fuser /var/lib/dpkg/lock-frontend /var/lib/apt/lists/lock >/dev/null 2>&1; then return 0; fi
    echo "Waiting for system updates to finish..."; sleep 5
  done
}

# ---------- 1. Basic tools + Docker ----------
wait_for_apt
apt-get -o DPkg::Lock::Timeout=600 update -y
apt-get -o DPkg::Lock::Timeout=600 install -y ca-certificates curl git psmisc iptables
if ! command -v docker >/dev/null || ! docker compose version >/dev/null 2>&1; then
  for attempt in 1 2 3; do
    wait_for_apt
    if curl -fsSL https://get.docker.com | sh; then break; fi
    echo "Docker install failed (attempt $attempt), retrying..."; sleep 20
  done
fi
systemctl enable --now docker

# ---------- 2. Public address ----------
PUBLIC_IP=""
for url in https://api.ipify.org https://checkip.amazonaws.com https://ifconfig.me; do
  PUBLIC_IP=$(curl -fs4 --max-time 10 "$url" | tr -d '[:space:]') || true
  [[ "$PUBLIC_IP" =~ ^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$ ]] && break
  PUBLIC_IP=""
done
[ -n "$PUBLIC_IP" ] || { echo "Could not find this server's public IP"; exit 1; }
echo "Public IP: $PUBLIC_IP"

DOMAIN="${HIBUR_DOMAIN:-}"
DUCK="${DUCKDNS_DOMAIN:-}"
DUCK="${DUCK%.duckdns.org}"; DUCK="${DUCK#https://}"; DUCK="${DUCK#http://}"
if [ -z "$DOMAIN" ] && [ -n "$DUCK" ]; then
  DOMAIN="$DUCK.duckdns.org"
  if [ -n "${DUCKDNS_TOKEN:-}" ]; then
    # Point the free address at this server now, and keep it updated every 10 minutes
    echo "Updating $DOMAIN -> $PUBLIC_IP"
    curl -fs "https://www.duckdns.org/update?domains=$DUCK&token=$DUCKDNS_TOKEN&ip=$PUBLIC_IP" && echo
    printf '*/10 * * * * root curl -fs "https://www.duckdns.org/update?domains=%s&token=%s&ip=" >/dev/null 2>&1\n' \
      "$DUCK" "$DUCKDNS_TOKEN" > /etc/cron.d/hibur-duckdns
    chmod 600 /etc/cron.d/hibur-duckdns
  fi
fi
[ -n "$DOMAIN" ] || DOMAIN="$(echo "$PUBLIC_IP" | tr . -).sslip.io"
echo "Address: https://$DOMAIN"

# ---------- 3. "Installing..." page while the system builds ----------
docker rm -f hibur-installing >/dev/null 2>&1 || true
if ! ss -ltn '( sport = :80 )' | grep -q LISTEN; then
  docker run -d --name hibur-installing -p 80:80 caddy:2-alpine caddy respond --listen :80 \
    -H "Content-Type: text/html; charset=utf-8" \
    '<!doctype html><html lang="he" dir="rtl"><meta http-equiv="refresh" content="30"><body style="font-family:system-ui;text-align:center;padding:60px"><h1>חיבור</h1><p>השרת מתקין את עצמו. זה לוקח בדרך כלל 15–30 דקות.</p><p>הדף מתרענן לבד. בסוף תעברו אוטומטית לאתר.</p></body></html>' \
    >/dev/null || true
fi

# ---------- 4. Network: firewall + reaching our own public IP ----------
# Some clouds (Oracle) block ports in the server's own firewall, and give the server only a
# private IP. The recorder must reach the video server on the public IP, so we add it locally.
cat > /usr/local/sbin/hibur-network <<EOF
#!/bin/sh
PUBLIC_IP=$PUBLIC_IP
if ! ip -4 addr show | grep -q " \$PUBLIC_IP/"; then ip addr add \$PUBLIC_IP/32 dev lo 2>/dev/null || true; fi
for rule in "tcp 80" "tcp 443" "udp 443" "tcp 7881" "udp 7882"; do
  set -- \$rule
  iptables -C INPUT -p \$1 --dport \$2 -j ACCEPT 2>/dev/null || iptables -I INPUT -p \$1 --dport \$2 -j ACCEPT
done
EOF
chmod +x /usr/local/sbin/hibur-network
cat > /etc/systemd/system/hibur-network.service <<'EOF'
[Unit]
Description=Hibur network setup (firewall ports, public IP)
After=network-online.target netfilter-persistent.service
Wants=network-online.target
Before=docker.service

[Service]
Type=oneshot
ExecStart=/usr/local/sbin/hibur-network
RemainAfterExit=yes

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable hibur-network.service
/usr/local/sbin/hibur-network

# ---------- 5. Code ----------
if [ -d "$DIR/.git" ]; then
  git -C "$DIR" pull --ff-only
else
  git clone --depth 1 --branch "$BRANCH" "$REPO" "$DIR"
fi
cd "$DIR"

# ---------- 6. Settings (.env) ----------
secret() { LC_ALL=C tr -dc 'A-Za-z0-9' </dev/urandom | head -c 48 || true; }
setenv() { # setenv KEY VALUE : replace or append, value written verbatim
  local key="$1" val="$2" tmp
  tmp=$(mktemp)
  grep -v "^$key=" .env > "$tmp" || true
  printf '%s=%s\n' "$key" "$val" >> "$tmp"
  cat "$tmp" > .env; rm -f "$tmp"
}
if [ ! -f .env ]; then
  cp .env.example .env
  setenv AUTH_SECRET "$(secret)"
  setenv LIVEKIT_API_SECRET "$(secret)"
  setenv S3_SECRET_KEY "$(secret)"
  setenv POSTGRES_PASSWORD "$(secret)"
fi
chmod 600 .env
setenv COMPOSE_FILE "docker-compose.yml:docker-compose.prod.yml"
MEM_GB=$(awk '/MemTotal/ {printf "%d", $2/1024/1024}' /proc/meminfo)
if [ "$MEM_GB" -ge 15 ]; then
  setenv COMPOSE_PROFILES "ai"
  echo "Memory: ${MEM_GB}GB - transcription and summaries are on"
else
  setenv COMPOSE_PROFILES ""
  echo "Memory: ${MEM_GB}GB - transcription and summaries are off (they need about 16GB)"
fi
setenv HIBUR_DOMAIN "$DOMAIN"
setenv APP_URL "https://$DOMAIN"
setenv PUBLIC_LIVEKIT_URL "same-origin"
setenv LIVEKIT_NODE_IP "$PUBLIC_IP"
setenv COOKIE_SECURE "true"
[ -n "${OWNER_EMAILS:-}" ] && setenv OWNER_EMAILS "$OWNER_EMAILS"
if [ -n "${GMAIL_ADDRESS:-}" ] && [ -n "${GMAIL_APP_PASSWORD:-}" ]; then
  GPASS=$(printf '%s' "$GMAIL_APP_PASSWORD" | tr -d '[:space:]')
  GUSER=$(printf '%s' "$GMAIL_ADDRESS" | sed 's/@/%40/')
  setenv SMTP_URL "smtps://$GUSER:$GPASS@smtp.gmail.com:465"
  setenv EMAIL_FROM "'חיבור <$GMAIL_ADDRESS>'"
  echo "Invitations will be sent from $GMAIL_ADDRESS"
fi

# ---------- 7. Start ----------
docker compose pull --ignore-buildable --quiet || true
docker compose build
docker rm -f hibur-installing >/dev/null 2>&1 || true
docker compose up -d

echo "Waiting for the site and its security certificate..."
for _ in $(seq 1 120); do
  if curl -fs --max-time 10 --resolve "$DOMAIN:443:127.0.0.1" "https://$DOMAIN/api/health" >/dev/null 2>&1; then
    echo "https://$DOMAIN" > /root/hibur-address.txt
    echo ""
    echo "=========================================="
    echo " Hibur is ready:  https://$DOMAIN"
    echo "=========================================="
    exit 0
  fi
  sleep 5
done
echo "The site did not answer yet. Details: cd $DIR && docker compose logs gateway web"
echo "If this is Oracle Cloud: check that ports 80/443/7881 (TCP) and 443/7882 (UDP) are open"
echo "in the network's security list (docs/deploy.md, step 4)."
exit 1
}
