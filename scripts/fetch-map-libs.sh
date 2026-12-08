#!/usr/bin/env sh
# Vendors MapLibre GL JS + the PMTiles reader into public/vendor so maps work offline.
# Run once on a machine with internet, then copy public/vendor/ to the box.
set -e
cd "$(dirname "$0")/.."
mkdir -p public/vendor/fonts
ML=4.7.1; PM=3.2.1
curl -fsSL "https://cdnjs.cloudflare.com/ajax/libs/maplibre-gl/$ML/maplibre-gl.js"  -o public/vendor/maplibre-gl.js
curl -fsSL "https://cdnjs.cloudflare.com/ajax/libs/maplibre-gl/$ML/maplibre-gl.css" -o public/vendor/maplibre-gl.css
curl -fsSL "https://unpkg.com/pmtiles@$PM/dist/pmtiles.js" -o public/vendor/pmtiles.js
# Glyphs for labels (Noto Sans Regular range files from Protomaps' basemap fonts).
curl -fsSL "https://github.com/protomaps/basemaps-assets/archive/refs/heads/main.zip" -o /tmp/pm-assets.zip
unzip -qo /tmp/pm-assets.zip 'basemaps-assets-main/fonts/Noto Sans Regular/*' -d /tmp/pm-assets
rm -rf "public/vendor/fonts/Noto Sans Regular"; mv "/tmp/pm-assets/basemaps-assets-main/fonts/Noto Sans Regular" public/vendor/fonts/
rm -rf /tmp/pm-assets /tmp/pm-assets.zip
echo "vendored MapLibre $ML, pmtiles $PM, and Noto Sans glyphs into public/vendor/"
