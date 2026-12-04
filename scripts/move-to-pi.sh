#!/usr/bin/env bash
# Move Lynxiv Hub to a Raspberry Pi (or any always-on Linux box) so it runs when your laptop is off.
#
#   scripts/move-to-pi.sh pi@raspberrypi        # ssh login of the Pi
#
# What it does, asking before each big step:
#   1. checks ssh, Node.js 20+ and rsync on the Pi (offers to install Node.js 22)
#   2. copies the app to ~/lynxiv-hub on the Pi and installs it
#   3. stops the hub on this laptop and copies your data (same secret key, so nothing else changes)
#   4. starts the hub on the Pi as a background service that survives reboots
#   5. shares it on your tailnet with `tailscale serve` (Tailscale must be installed and logged in on the Pi)
#   6. points this laptop's desktop app at the Pi
# Your data stays on this laptop too (it isn't deleted), so you can go back:
#   remove "remote" from config.json and run: systemctl --user enable --now stock-on-hand
set -euo pipefail

HOST="${1:-}"
[ -n "$HOST" ] || { echo "Usage: $0 user@pi-hostname"; exit 1; }
REPO="$(cd "$(dirname "$0")/.." && pwd)"
DATA="${STOCK_ON_HAND_DIR:-${XDG_DATA_HOME:-$HOME/.local/share}/stock-on-hand}"
SERVICE_LOCAL="${LOCAL_SERVICE:-stock-on-hand}"
ask() { read -r -p "$1 [y/N] " a; [[ "$a" =~ ^[Yy] ]]; }
on_pi() { ssh -o BatchMode=yes "$HOST" "$@"; }

echo "== Checking $HOST"
on_pi true || { echo "Can't log in to $HOST with ssh (set up an ssh key first: ssh-copy-id $HOST)."; exit 1; }
command -v rsync >/dev/null || { echo "Install rsync on this laptop first."; exit 1; }
on_pi 'command -v rsync >/dev/null' || { echo "Install rsync on the Pi first: sudo apt install rsync"; exit 1; }
NODE_MAJOR="$(on_pi 'node -p "process.versions.node.split(\".\")[0]" 2>/dev/null' || echo 0)"
if [ "${NODE_MAJOR:-0}" -lt 20 ]; then
  echo "The Pi needs Node.js 20 or newer (it has: ${NODE_MAJOR:-none})."
  ask "Install Node.js 22 on the Pi from NodeSource (uses sudo)?" || exit 1
  ssh -t "$HOST" 'curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - && sudo apt-get install -y nodejs'
fi
[ -f "$DATA/config.json" ] || { echo "No data found in $DATA"; exit 1; }

echo "== Copying the app to $HOST:~/lynxiv-hub"
rsync -a --delete --exclude node_modules --exclude .git --exclude 'app/legacy' --exclude 'legacy-gtk' --exclude docs "$REPO/" "$HOST:lynxiv-hub/"
on_pi 'cd ~/lynxiv-hub && npm ci --omit=dev --no-audit --no-fund'

ask "Stop the hub on this laptop and move your data to the Pi now?" || { echo "Stopped before moving data. Nothing changed on this laptop."; exit 0; }
systemctl --user stop "$SERVICE_LOCAL" 2>/dev/null || true
pgrep -f "electron.*stock-tracker|lynxiv-hub" >/dev/null && echo "(Close the Lynxiv Hub desktop app if it's open: it may be hosting the hub itself.)"
on_pi 'mkdir -p ~/.local/share/stock-on-hand'
rsync -a --exclude 'backups' --exclude 'backup-state.json' "$DATA/" "$HOST:.local/share/stock-on-hand/"

echo "== Starting the hub on the Pi"
on_pi 'mkdir -p ~/.config/systemd/user && cp ~/lynxiv-hub/scripts/lynxiv-hub.service ~/.config/systemd/user/ && systemctl --user daemon-reload && systemctl --user enable --now lynxiv-hub'
ssh -t "$HOST" 'loginctl show-user "$USER" -p Linger | grep -q yes || sudo loginctl enable-linger "$USER"'
sleep 2
PORT="$(on_pi 'node -p "require(process.env.HOME+\"/.local/share/stock-on-hand/config.json\").port"')"
TOKEN="$(on_pi 'node -p "require(process.env.HOME+\"/.local/share/stock-on-hand/config.json\").token"')"
on_pi "curl -fsS http://127.0.0.1:$PORT/m/$TOKEN/api/ping >/dev/null" || { echo "The hub didn't start on the Pi. Check: ssh $HOST journalctl --user -u lynxiv-hub"; exit 1; }

echo "== Sharing it on your tailnet"
if on_pi 'command -v tailscale >/dev/null'; then
  ssh -t "$HOST" "sudo tailscale serve --bg $PORT" || echo "tailscale serve failed; run it on the Pi yourself: sudo tailscale serve --bg $PORT"
  PI_NAME="$(on_pi 'tailscale status --json' | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).Self.DNSName.replace(/\.$/,"")))')"
else
  echo "Tailscale isn't installed on the Pi. Install it (https://tailscale.com/download/linux), log in, then run: sudo tailscale serve --bg $PORT"
  PI_NAME=""
fi

if [ -n "$PI_NAME" ]; then
  URL="https://$PI_NAME/m/$TOKEN/"
  node -e 'const f=process.argv[1],c=JSON.parse(require("fs").readFileSync(f));c.remote=process.argv[2];require("fs").writeFileSync(f,JSON.stringify(c,null,2))' "$DATA/config.json" "$URL"
  systemctl --user disable "$SERVICE_LOCAL" 2>/dev/null || true
  echo
  echo "Done. The hub runs on the Pi now, and this laptop's desktop app uses it."
  echo "On your phone: open the new link below in Safari and Add to Home Screen again (then delete the old icon)."
  echo "The link contains your secret key; don't share it."
  echo
  echo "  $URL"
fi
