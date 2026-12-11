#!/usr/bin/env bash
# One-command setup of Stock IQ on a free Oracle Cloud server.
# Works on Oracle Linux 8/9 (login user "opc") and Ubuntu 22.04/24.04 (login user "ubuntu"), ARM or AMD, 1 GB RAM or more.
# Run it again any time to update the app to the latest code. Your .env and trades are kept.
#
#   curl -fsSL https://raw.githubusercontent.com/sachingavalicoding/Testing-Project-/main/deploy/oracle-setup.sh -o setup.sh
#   sudo bash setup.sh your-name.duckdns.org     # with HTTPS (recommended)
#   sudo bash setup.sh                           # no web name yet: plain http://YOUR_PUBLIC_IP
#
# See deploy/FREE-HOSTING.md for the full steps.
set -euo pipefail

DOMAIN="${1:-}"
REPO="${REPO:-https://github.com/sachingavalicoding/Testing-Project-.git}"
# Private repository: give the path of a read-only GitHub "deploy key" and the code is fetched over SSH with it.
#   sudo DEPLOY_KEY=/home/opc/.ssh/stockiq_deploy bash deploy/oracle-setup.sh your-name.duckdns.org
if [ -n "${DEPLOY_KEY:-}" ]; then
  REPO="git@github.com:sachingavalicoding/Testing-Project-.git"
  export GIT_SSH_COMMAND="ssh -i $DEPLOY_KEY -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new"
fi
BRANCH="${BRANCH:-main}"
APP_DIR=/opt/stock-iq
APP_USER=stockiq
# Keeps Node well inside a 1 GB server (the app needs about 150-300 MB, the learner included).
export NODE_OPTIONS="--max-old-space-size=512"

if [ "$(id -u)" != "0" ]; then echo "Run with sudo:  sudo bash $0 your-name.duckdns.org"; exit 1; fi

if command -v dnf >/dev/null; then OS=el; elif command -v apt-get >/dev/null; then OS=deb; else
  echo "This script supports Oracle Linux and Ubuntu only."; exit 1; fi
case "$(uname -m)" in x86_64) ARCH=amd64 ;; aarch64|arm64) ARCH=arm64 ;; *) echo "Unknown CPU type $(uname -m)"; exit 1 ;; esac

echo "==> Extra swap (disk used as spare memory; dnf and npm can need more than 1 GB for a moment)"
swap_kb=$(awk '/SwapTotal/ {print $2}' /proc/meminfo)
if [ "$swap_kb" -lt 3500000 ]; then
  # Add what is missing to reach about 4 GB in total. Free for you: it only uses disk space.
  add_mb=$(( (4000000 - swap_kb) / 1024 ))
  f=/swapfile-stockiq
  if [ ! -f $f ]; then
    dd if=/dev/zero of=$f bs=1M count=$add_mb status=none
    chmod 600 $f && mkswap $f >/dev/null
  fi
  swapon $f 2>/dev/null || true
  grep -q "^$f " /etc/fstab || echo "$f none swap sw 0 0" >> /etc/fstab
fi
# Oracle's own helper programs use a lot of memory on a 1 GB server; pause them while installing.
systemctl stop oracle-cloud-agent oracle-cloud-agent-updater 2>/dev/null || true
free -m | sed 's/^/   /'

node_ok() {
  command -v node >/dev/null && [ "$(node -e 'const [a,b]=process.versions.node.split(".").map(Number);console.log(a>22||(a===22&&b>=13)?"yes":"no")')" = yes ]
}

echo "==> Installing Node.js 22 and git"
if [ $OS = el ]; then
  dnf install -y git curl tar
  if ! node_ok; then
    (curl -fsSL https://rpm.nodesource.com/setup_22.x | bash - && dnf install -y nodejs) \
      || (dnf module reset -y nodejs && dnf module enable -y nodejs:22 && dnf install -y nodejs npm)
  fi
else
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -y
  apt-get install -y ca-certificates curl gnupg git iptables-persistent
  if ! node_ok; then
    curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
    apt-get install -y nodejs
  fi
fi
node_ok || { echo "Could not install Node.js 22.13 or newer (found: $(node -v 2>/dev/null || echo none))"; exit 1; }
echo "   Node $(node -v)"

echo "==> Installing Caddy (web server that adds HTTPS)"
if ! command -v caddy >/dev/null; then
  if [ $OS = deb ]; then
    apt-get install -y debian-keyring debian-archive-keyring apt-transport-https
    curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
    curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
    apt-get update -y && apt-get install -y caddy
  else
    if ! curl -fsSL "https://caddyserver.com/api/download?os=linux&arch=$ARCH" -o /usr/local/bin/caddy; then
      # Fallback: the official release on GitHub
      CV=$(curl -fsSL https://api.github.com/repos/caddyserver/caddy/releases/latest | grep -m1 '"tag_name"' | sed 's/.*"v\([^"]*\)".*/\1/')
      curl -fsSL "https://github.com/caddyserver/caddy/releases/download/v$CV/caddy_${CV}_linux_$ARCH.tar.gz" | tar -xz -C /usr/local/bin caddy
    fi
    chmod 755 /usr/local/bin/caddy
    command -v restorecon >/dev/null && restorecon /usr/local/bin/caddy || true
    getent group caddy >/dev/null || groupadd --system caddy
    id -u caddy >/dev/null 2>&1 || useradd --system --gid caddy --create-home --home-dir /var/lib/caddy --shell /usr/sbin/nologin caddy
    mkdir -p /etc/caddy
    cat > /etc/systemd/system/caddy.service <<'UNIT'
[Unit]
Description=Caddy
After=network-online.target
Wants=network-online.target

[Service]
Type=notify
User=caddy
Group=caddy
ExecStart=/usr/local/bin/caddy run --environ --config /etc/caddy/Caddyfile
ExecReload=/usr/local/bin/caddy reload --config /etc/caddy/Caddyfile --force
TimeoutStopSec=5s
LimitNOFILE=1048576
PrivateTmp=true
ProtectSystem=full
AmbientCapabilities=CAP_NET_ADMIN CAP_NET_BIND_SERVICE

[Install]
WantedBy=multi-user.target
UNIT
    systemctl daemon-reload
  fi
fi

echo "==> Opening ports 80 and 443 in the server firewall (Oracle blocks them by default)"
if [ $OS = el ] && systemctl is-active --quiet firewalld; then
  firewall-cmd --permanent --add-service=http --add-service=https >/dev/null
  firewall-cmd --reload >/dev/null
else
  for p in 80 443; do
    iptables -C INPUT -p tcp --dport $p -j ACCEPT 2>/dev/null || iptables -I INPUT -p tcp --dport $p -j ACCEPT
  done
  command -v netfilter-persistent >/dev/null && netfilter-persistent save >/dev/null || true
fi

echo "==> Getting the app code"
id -u $APP_USER >/dev/null 2>&1 || useradd --system --create-home --shell /usr/sbin/nologin $APP_USER
git config --global --get-all safe.directory 2>/dev/null | grep -qx $APP_DIR || git config --global --add safe.directory $APP_DIR
if [ -d $APP_DIR/.git ]; then
  git -C $APP_DIR remote set-url origin "$REPO"
  git -C $APP_DIR fetch -q --depth 1 origin $BRANCH && git -C $APP_DIR checkout -q -f -B $BRANCH FETCH_HEAD
else
  git clone --depth 1 --branch $BRANCH $REPO $APP_DIR
fi
cd $APP_DIR
# Only the server's packages. The web app is already built in app-build/, so nothing heavy is built here.
npm install -w server --omit=dev --no-audit --no-fund
mkdir -p data

if [ -n "$DOMAIN" ]; then SITE="https://$DOMAIN"; else
  PUBLIC_IP=$(curl -fsS --max-time 10 https://api.ipify.org || hostname -I | awk '{print $1}')
  SITE="http://$PUBLIC_IP"
fi

if [ ! -f .env ]; then
  echo "==> Making .env (first time only)"
  cp .env.example .env
  PASS=$(tr -dc 'A-Za-z0-9' </dev/urandom | head -c 16 || true)
  sed -i "s|^APP_PASSWORD=.*|APP_PASSWORD=$PASS|" .env
  sed -i "s|^DB_PATH=.*|DB_PATH=$APP_DIR/data/stock-iq.db|" .env
  echo
  echo "   App password: $PASS   (write it down; change it with: sudo nano $APP_DIR/.env)"
  echo
fi
# The Upstox return address follows the web address you used this time.
sed -i "s|^UPSTOX_REDIRECT_URI=.*|UPSTOX_REDIRECT_URI=$SITE/api/auth/upstox/callback|" .env
chown -R $APP_USER:$APP_USER $APP_DIR
chmod 600 .env

echo "==> Starting the app (restarts by itself if it stops or the server reboots)"
cp deploy/stock-iq.service /etc/systemd/system/stock-iq.service
systemctl daemon-reload
systemctl enable stock-iq >/dev/null
systemctl restart stock-iq

echo "==> Web address $SITE"
if [ -n "$DOMAIN" ]; then
  sed "s|stock.example.com|$DOMAIN|" deploy/Caddyfile > /etc/caddy/Caddyfile
else
  sed "s|stock.example.com|:80|" deploy/Caddyfile > /etc/caddy/Caddyfile
fi
systemctl enable caddy >/dev/null
systemctl restart caddy

sleep 5
if curl -s -o /dev/null --max-time 10 http://localhost:8080/; then echo "   App is running."; else
  echo "   The app did not answer yet. See why with:  sudo journalctl -u stock-iq -n 50"; fi

echo
echo "Done. Open  $SITE  (with a DuckDNS name the first visit can take a minute while the certificate is made)."
echo "Upstox Redirect URL to save in the Upstox developer app:  $SITE/api/auth/upstox/callback"
echo "Settings:  sudo nano $APP_DIR/.env   then   sudo systemctl restart stock-iq"
echo "Logs:      sudo journalctl -u stock-iq -f"
