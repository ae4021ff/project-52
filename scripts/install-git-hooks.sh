#!/usr/bin/env sh
# Installs the pre-commit privacy gate into this clone. Run once after `git clone` / `git init`.
set -e
cd "$(dirname "$0")/.."
[ -d .git ] || { echo "run 'git init' first"; exit 1; }
cat > .git/hooks/pre-commit <<'HOOK'
#!/bin/sh
# Project 52 — refuse any commit that contains personal data or private files.
exec node "$(git rev-parse --show-toplevel)/scripts/privacy-check.mjs" --staged
HOOK
chmod +x .git/hooks/pre-commit
echo "pre-commit privacy gate installed (.git/hooks/pre-commit)"
