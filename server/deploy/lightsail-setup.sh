#!/usr/bin/env bash
# One-time setup of the Payday server on the existing Lightsail box (the one already running Detour).
# Run on the instance:
#   curl -fsSL https://raw.githubusercontent.com/tomcode1000/payday/main/server/deploy/lightsail-setup.sh | bash -s payday.54-255-109-186.sslip.io
# It adds Payday as its own service on 127.0.0.1:8791 and adds one site block to Caddy.
# Detour's service and its Caddy block are left as they are.
# Keys go in /opt/payday/server/.env, typed on the server; this script never asks for them.
set -euo pipefail
DOMAIN="${1:?usage: bash lightsail-setup.sh payday.your-ip.sslip.io}"
APP=/opt/payday
SRV=$APP/server

command -v node >/dev/null || { echo "Node is missing (Detour's setup installs it)."; exit 1; }
command -v caddy >/dev/null || { echo "Caddy is missing (Detour's setup installs it)."; exit 1; }

if [ ! -d "$APP/.git" ]; then
  sudo git clone https://github.com/tomcode1000/payday.git "$APP"
  sudo chown -R "$USER":"$USER" "$APP"
fi

cd "$SRV"
npm ci --omit=dev

mkdir -p data
[ -f data/judge-mints.json ] || cp deploy/judge-mints.devnet.json data/judge-mints.json

# The key names only; the values are pasted in with nano afterwards.
if [ ! -f .env ]; then
  cat > .env <<ENV
COINGECKO_API_KEY=
COINGECKO_KEY_TYPE=pro
JUDGE_TREASURY_SECRET=
JUDGE_CONFIG=data/judge-mints.json
JUDGE_DAILY_LIMIT=40
PORT=8791
BIND_HOST=127.0.0.1
STORE_PATH=data/store.json
POLL_MS=20000
ENV
fi
chmod 600 .env

sudo tee /etc/systemd/system/payday.service >/dev/null <<UNIT
[Unit]
Description=Payday server
After=network-online.target

[Service]
User=$USER
WorkingDirectory=$SRV
ExecStart=/usr/bin/npm start
Restart=always
Environment=NODE_ENV=production

[Install]
WantedBy=multi-user.target
UNIT

# Add Payday's block once; keep whatever is already in the Caddyfile.
if ! sudo grep -q "^$DOMAIN {" /etc/caddy/Caddyfile; then
  sudo tee -a /etc/caddy/Caddyfile >/dev/null <<CADDY

$DOMAIN {
  encode gzip
  reverse_proxy 127.0.0.1:8791
}
CADDY
fi
sudo caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile

sudo systemctl daemon-reload
sudo systemctl enable payday
sudo systemctl reload caddy

echo
echo "Done. Next: nano $SRV/.env  (paste COINGECKO_API_KEY and JUDGE_TREASURY_SECRET), then: sudo systemctl restart payday"
echo "Check it with: sudo systemctl status payday   and open https://$DOMAIN/health"
