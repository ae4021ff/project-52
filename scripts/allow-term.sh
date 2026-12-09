#!/usr/bin/env sh
# Mark a word as generic for the privacy gate (e.g. a common drug or condition name that also appears in the guides):
#   sh scripts/allow-term.sh amoxicillin
# It is added to the GENERIC list in scripts/privacy-check.mjs; names, phones, addresses and locations are never affected.
set -e
cd "$(dirname "$0")/.."
[ -n "$1" ] || { echo "usage: sh scripts/allow-term.sh <word>"; exit 1; }
term=$(printf '%s' "$1" | tr 'A-Z' 'a-z' | sed "s/'/\\\\'/g")
grep -q "const GENERIC = new Set(\[" scripts/privacy-check.mjs || { echo "GENERIC list not found"; exit 1; }
grep -q "'$term'" scripts/privacy-check.mjs && { echo "'$term' is already generic"; exit 0; }
node -e "
const fs = require('fs'); const p = 'scripts/privacy-check.mjs'; let s = fs.readFileSync(p, 'utf8');
s = s.replace('const GENERIC = new Set([', 'const GENERIC = new Set([' + JSON.stringify(process.argv[1]).replace(/^\"|\"$/g, \"'\") + ', ');
fs.writeFileSync(p, s); console.log('added', process.argv[1], 'to the generic list');" "$term"
node scripts/privacy-check.mjs | tail -1
