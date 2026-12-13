#!/usr/bin/env bash
# Project 52 — Raspberry Pi installer (Raspberry Pi OS Bookworm, 64-bit).
# Run once as a normal user with $SUDO rights, from the cloned repo:
#     bash scripts/install-pi.sh [--hotspot] [--ollama] [--hostname p52]
#
# What it does
#   • installs Node.js 22 (NodeSource) if missing
#   • creates a systemd service so the box starts on boot, on port 80
#   • sets the hostname (default p52) so the box answers at http://p52.local
#   • --hotspot: broadcasts its own Wi-Fi "Project52" (via NetworkManager) so phones can
#     connect with no router; the box then uses ethernet for internet if plugged in
#   • --ollama: installs Ollama and pulls a 3B model for the Ask page (needs internet, ~2 GB)
set -euo pipefail
# $SUDO only when it exists and we are not already root (a Pi user has it; a root shell or container does not need it)
if [ "$(id -u)" = 0 ]; then SUDO=""; elif command -v $SUDO >/dev/null; then SUDO=sudo; else echo "This needs root or sudo."; exit 1; fi

HOTSPOT=0; OLLAMA=0; HOST=p52; SSID="Project52"; PASS="survival52"
for a in "$@"; do case "$a" in
  --hotspot) HOTSPOT=1 ;; --ollama) OLLAMA=1 ;;
  --hostname=*) HOST="${a#*=}" ;; --ssid=*) SSID="${a#*=}" ;; --pass=*) PASS="${a#*=}" ;;
  -h|--help) sed -n '2,14p' "$0"; exit 0 ;;
  *) echo "unknown option $a"; exit 1 ;;
esac; done

APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
USER_NAME="$(id -un)"
echo "▣ Project 52 installer — app at $APP_DIR, user $USER_NAME"

# --- Node.js ------------------------------------------------------------
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 22 ]; then
  echo "→ installing Node.js 22"
  curl -fsSL https://deb.nodesource.com/setup_22.x | $SUDO bash -
  $SUDO apt-get install -y nodejs
fi
node --version

# --- directories ---------------------------------------------------------
mkdir -p "$APP_DIR/data" "$APP_DIR/files/library" "$APP_DIR/files/maps" "$APP_DIR/tools"
$SUDO apt-get install -y unzip avahi-daemon >/dev/null

# --- hostname (http://p52.local) ----------------------------------------
if [ "$(hostname)" != "$HOST" ]; then
  echo "→ hostname $HOST"
  $SUDO hostnamectl set-hostname "$HOST"
  $SUDO sed -i "s/127.0.1.1.*/127.0.1.1\t$HOST/" /etc/hosts
fi

# Git must trust the app folder whoever runs the service (root via sudo, or a different account than the one that cloned),
# or "Update the app" in the browser fails with "dubious ownership".
if command -v git >/dev/null && [ -d "$APP_DIR/.git" ]; then $SUDO git config --system --add safe.directory "$APP_DIR" 2>/dev/null || true; fi

# --- systemd service -----------------------------------------------------
echo "→ systemd service p52.service (port 80)"
$SUDO tee /etc/systemd/system/p52.service >/dev/null <<UNIT
[Unit]
Description=Project 52 — offline survival library
After=network.target

[Service]
Type=simple
User=$USER_NAME
WorkingDirectory=$APP_DIR
Environment=PORT=80
Environment=NODE_ENV=production
ExecStart=$(command -v node) server/index.js
Restart=always
RestartSec=3
AmbientCapabilities=CAP_NET_BIND_SERVICE
NoNewPrivileges=true

[Install]
WantedBy=multi-user.target
UNIT
$SUDO systemctl daemon-reload
$SUDO systemctl enable --now p52
sleep 2; systemctl --no-pager --lines=3 status p52 || true

# --- hotspot -------------------------------------------------------------
if [ "$HOTSPOT" = 1 ]; then
  echo "→ Wi-Fi hotspot '$SSID' (password: $PASS)"
  if ! command -v nmcli >/dev/null; then echo "NetworkManager not found; hotspot needs Raspberry Pi OS Bookworm or newer."; else
    $SUDO nmcli dev wifi hotspot ifname wlan0 con-name p52-hotspot ssid "$SSID" password "$PASS" || true
    $SUDO nmcli connection modify p52-hotspot connection.autoconnect yes connection.autoconnect-priority 100 ipv4.addresses 10.52.0.1/24 ipv4.method shared
    # captive portal: every DNS name resolves to the box, so a phone's "sign in to network" prompt opens Project 52
    $SUDO mkdir -p /etc/NetworkManager/dnsmasq-shared.d
    printf 'address=/#/10.52.0.1\n' | $SUDO tee /etc/NetworkManager/dnsmasq-shared.d/p52.conf >/dev/null
    $SUDO nmcli connection down p52-hotspot >/dev/null 2>&1 || true
    $SUDO nmcli connection up p52-hotspot || true
    echo "   phones: join '$SSID'; the sign-in prompt opens the box, or open http://10.52.0.1 or http://$HOST.local"
    echo "   to go online for downloads, plug in ethernet, or: $SUDO nmcli connection down p52-hotspot && $SUDO nmcli dev wifi connect <home-ssid> password <pw>"
  fi
fi

# --- Ollama --------------------------------------------------------------
if [ "$OLLAMA" = 1 ]; then
  echo "→ Ollama + qwen2.5:3b (this downloads ~2 GB)"
  curl -fsSL https://ollama.com/install.sh | sh
  ollama pull qwen2.5:3b
  $SUDO systemctl enable --now ollama || true
fi

echo
echo "Done. Open http://$HOST.local (or the Pi's IP) from any device on the network."
echo "Next: Settings → location & units, then Downloads → starter packs, climate data, a map of your area."
