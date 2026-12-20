#!/usr/bin/env bash
# Project 52 one-shot setup: Node, the local model, the reference library, maps and climate.
#   git clone <repo> && cd project-52 && bash scripts/setup.sh [options]
#
#   --tier minimal|starter|full   minimal: code + model (~2 GB)  starter: + core library (~6 GB, default)
#                                 full: every starter pack except full Wikipedia (~25 GB); add --wikipedia for all (~135 GB)
#   --region "Michigan"           whole-region street map (see server/regions.js for names)   --radius 50  (km around home instead)
#   --lat 39.96 --lon -83.00 --location "Columbus, OH"   where the box lives (weather, maps)
#   --model qwen2.5:3b            Ollama model to pull (3b for a Pi; 7b for 16 GB RAM; 14b+ with a GPU)   --no-model  skip Ollama
#   --service                     Linux: install a systemd service on port 80 (runs scripts/install-pi.sh; add --hotspot for a Wi-Fi hotspot)
#   --dry-run                     show the plan and sizes, download nothing
#   --ask                         ask the setup questions even when options are given (no options + a terminal asks anyway)
set -euo pipefail
# $SUDO only when it exists and we are not already root (a Pi user has it; a root shell or container does not need it)
if [ "$(id -u)" = 0 ]; then SUDO=""; elif command -v $SUDO >/dev/null; then SUDO=sudo; else echo "This needs root or sudo."; exit 1; fi
cd "$(dirname "$0")/.."
[ -d .git ] && command -v git >/dev/null && git config core.filemode false 2>/dev/null || true   # WSL / FAT drives flip mode bits; they must not block updates
TIER=starter; MODEL=qwen2.5:3b; NOMODEL=0; SERVICE=0; DRY=0; PASS=(); PI=()

# No options and a real terminal: ask a few plain questions instead.
ASK=0; for a in "$@"; do [ "$a" = --ask ] && ASK=1; done
if { [ $# -eq 0 ] && [ -t 0 ]; } || [ $ASK = 1 ]; then
  echo
  echo "  Project 52 setup. Four questions, then it does the rest. Press Enter to accept a default."
  echo
  echo "  1) How much to download?"
  echo "     1  Small    code + the local model                     about 2 GB"
  echo "     2  Standard + medical, water, food and repair library  about 6 GB   (recommended)"
  echo "     3  Large    + Army manuals, iFixit, Wikibooks           about 25 GB"
  read -r -p "     choice [2]: " c; case "${c:-2}" in 1) TIER=minimal ;; 3) TIER=full ;; *) TIER=starter ;; esac
  echo
  echo "  2) Where will the box live? Used for weather and maps. Leave blank to set later in Settings."
  read -r -p "     town, region (e.g. Columbus, OH): " LOC
  if [ -n "$LOC" ]; then
    echo "     Coordinates are looked up for you. Press Enter to accept that, or type them (long-press the spot in a map app)."
    read -r -p "     latitude  (optional): " LAT; read -r -p "     longitude (optional): " LON
    if [ -n "$LAT" ] && [ -n "$LON" ]; then PASS+=(--location "$LOC" --lat "$LAT" --lon "$LON"); else PASS+=(--location "$LOC"); fi
  fi
  echo
  echo "  3) Offline street map? Type a state, province or country (e.g. Ohio, Ontario, United Kingdom),"
  echo "     or a number of km around home (e.g. 50), or leave blank for none."
  read -r -p "     map: " MAP
  case "$MAP" in "") ;; *[!0-9]*) PASS+=(--region "$MAP") ;; *) PASS+=(--radius "$MAP") ;; esac
  echo
  echo "  4) Local assistant model. qwen2.5:3b suits a Raspberry Pi or any computer with 8 GB of memory;"
  echo "     qwen2.5:7b is noticeably smarter and needs 16 GB; 'none' skips it."
  read -r -p "     model [qwen2.5:3b]: " m; case "${m:-qwen2.5:3b}" in none|no|skip) NOMODEL=1 ;; *) MODEL="${m:-qwen2.5:3b}" ;; esac
  if [ "$(uname -s)" = Linux ] && command -v systemctl >/dev/null; then
    echo; read -r -p "  Start automatically at boot on port 80 (y/N)? " svc; case "$svc" in y|Y|yes) SERVICE=1 ;; esac
  fi
  PASS+=(--tier "$TIER"); echo
fi
while [ $# -gt 0 ]; do case "$1" in
  --tier) TIER="$2"; PASS+=(--tier "$2"); shift 2 ;;
  --region|--radius|--lat|--lon|--location) PASS+=("$1" "$2"); shift 2 ;;
  --wikipedia) PASS+=(--wikipedia); shift ;;
  --dry-run) DRY=1; PASS+=(--dry-run); shift ;;
  --ask) shift ;;
  --model) MODEL="$2"; shift 2 ;;
  --no-model) NOMODEL=1; shift ;;
  --service) SERVICE=1; shift ;;
  --hotspot|--hostname=*|--ssid=*|--pass=*) PI+=("$1"); shift ;;
  -h|--help) sed -n '2,13p' "$0"; exit 0 ;;
  *) echo "unknown option $1 (try --help)"; exit 1 ;;
esac; done
say() { printf '\n\033[1m▣ %s\033[0m\n' "$*"; }
OS="$(uname -s)"

# --- Node 22.15+ ---------------------------------------------------------
need_node=1
if command -v node >/dev/null; then
  if node -e 'const [a,b]=process.versions.node.split(".").map(Number); process.exit(a>22||(a===22&&b>=15)?0:1)'; then need_node=0; fi
fi
if [ $need_node = 1 ]; then
  say "Node.js 22.15+ is required"
  if [ "$OS" = Linux ] && command -v apt-get >/dev/null; then
    [ $DRY = 1 ] && { echo "(dry run) would install Node 22 from NodeSource"; } || { curl -fsSL https://deb.nodesource.com/setup_22.x | $SUDO bash -; $SUDO apt-get install -y nodejs; }
  elif [ "$OS" = Darwin ] && command -v brew >/dev/null; then
    [ $DRY = 1 ] && echo "(dry run) would: brew install node" || brew install node
  else
    echo "Install Node 22.15 or newer from https://nodejs.org (or your package manager) and run this again."; exit 1
  fi
fi
echo "node $(node --version 2>/dev/null || echo '(pending)')"
mkdir -p data files/library files/maps files/medical tools

# --- Ollama + model ------------------------------------------------------
if [ $NOMODEL = 0 ]; then
  say "Local model: $MODEL"
  if ! command -v ollama >/dev/null; then
    if [ $DRY = 1 ]; then echo "(dry run) would install Ollama"
    elif [ "$OS" = Linux ]; then curl -fsSL https://ollama.com/install.sh | sh
    elif [ "$OS" = Darwin ] && command -v brew >/dev/null; then brew install ollama; brew services start ollama || true
    else echo "Install Ollama from https://ollama.com then run: ollama pull $MODEL"; fi
  fi
  if command -v ollama >/dev/null && [ $DRY = 0 ]; then
    (ollama list >/dev/null 2>&1) || { ollama serve >/dev/null 2>&1 & sleep 3; }
    ollama pull "$MODEL"
    PASS+=(--model "$MODEL")   # recorded in Settings → Assistant model; change it there any time
  fi
fi

# --- content -------------------------------------------------------------
say "Library, maps, climate ($TIER)"
node scripts/setup.mjs ${PASS[@]+"${PASS[@]}"}

# --- service (Linux) -----------------------------------------------------
if [ $SERVICE = 1 ]; then
  if [ "$OS" = Linux ] && command -v systemctl >/dev/null; then say "Boot service"; bash scripts/install-pi.sh ${PI[@]+"${PI[@]}"}
  else echo "--service needs Linux with systemd; on this machine run: npm start"; fi
fi

say "Done"
[ $SERVICE = 1 ] || echo "Start it:  npm start        then open http://localhost:8080"
