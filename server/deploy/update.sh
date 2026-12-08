#!/usr/bin/env bash
# Pull the latest Payday from GitHub and restart the server. Run on the instance: bash /opt/payday/server/deploy/update.sh
set -euo pipefail
cd /opt/payday
git pull --ff-only
cd server && npm ci --omit=dev
sudo systemctl restart payday
sudo systemctl --no-pager status payday | head -n 5
