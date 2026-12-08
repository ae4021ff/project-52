#!/usr/bin/env sh
# Optional helper binaries (run yourself; needs internet). Not required for the site.
#  - pmtiles: extract state maps from the Protomaps planet build (see /maps in the app)
set -e
cd "$(dirname "$0")/.."
mkdir -p tools
case "$(uname -s)-$(uname -m)" in
  Darwin-arm64)  PM=go-pmtiles-1.31.2_Darwin_arm64.zip ;;
  Darwin-x86_64) PM=go-pmtiles-1.31.2_Darwin_x86_64.zip ;;
  Linux-aarch64) PM=go-pmtiles_1.31.2_Linux_arm64.tar.gz ;;
  Linux-x86_64)  PM=go-pmtiles_1.31.2_Linux_x86_64.tar.gz ;;
  *) echo "unknown platform"; exit 1 ;;
esac
curl -fsSL -o tools/pm.pkg "https://github.com/protomaps/go-pmtiles/releases/download/v1.31.2/$PM"
case "$PM" in *.zip) unzip -qo tools/pm.pkg pmtiles -d tools ;; *) tar -xzf tools/pm.pkg -C tools pmtiles ;; esac
rm tools/pm.pkg; chmod +x tools/pmtiles; ./tools/pmtiles version
echo
echo "Extract a state (each 1-3 GB at full detail; add --maxzoom=12 for ~10x smaller):"
echo "  ./tools/pmtiles extract https://build.protomaps.com/\$(date +%Y%m%d).pmtiles files/maps/my-region.pmtiles --bbox=WEST,SOUTH,EAST,NORTH"
echo "  (the Downloads page in the app computes the bbox from your saved location; use that instead of typing one)"
