# Notes for AI assistants and automated setup

If you are an AI assistant (or a script) helping someone install or modify Project 52, this file tells you everything you need. Humans: see START-HERE.md.

## What this is

An offline survival library: a Node.js web server with guides, a searchable reference library, offline street maps, recipes, family medical profiles, inventory, contacts, a log, a radio directory, local messaging between people on the Wi-Fi (private threads and a family board), export to flash drives, and a local language model (via Ollama) that can read and act on all of those records. It is meant to run on a Raspberry Pi or any Linux/macOS machine and keep working with no internet.

## Install, non-interactive

```
git clone https://github.com/ae4021ff/project-52.git
cd project-52
bash scripts/setup.sh --tier starter --location "Columbus, OH" --lat 39.96 --lon -83.00 --region "Ohio"
npm start
```

- Requires Node.js 22.15 or newer. The script installs it on Debian/Ubuntu (NodeSource) and via Homebrew on macOS; elsewhere install it first.
- There is no `npm install` step and there must never be one: the project has zero npm dependencies by design.
- `--tier minimal` (code + model, ~2 GB) | `starter` (+ core library, ~6 GB, default) | `full` (+ large manuals, ~25 GB) | add `--wikipedia` for full English Wikipedia (~110 GB).
- `--region "<name>"` extracts a street map of a whole state/province/country (names in `server/regions.js`); `--radius <km>` cuts one around the location instead.
- `--model <ollama model>` (default `qwen2.5:3b`; use `qwen2.5:7b` with 16 GB RAM, `qwen2.5:14b`+ with a GPU); `--no-model` skips Ollama. The active model is the `model` setting (Settings → Assistant model, or `settings.set` / `model.switch` / `model.pull` chat tools); `OLLAMA_MODEL` is only the fallback default. The recommended list with RAM needs is `RECOMMENDED` in `server/llm.js`.
- `--service` installs a systemd unit on Linux (port 80, starts at boot); `--hotspot` turns on the Pi's own Wi-Fi network right away; the name, password, band and on/off switch live in Settings → Wi-Fi hotspot (`server/wifi.js`, nmcli via NetworkManager, Linux only; other platforms show an explanatory note).
- `--dry-run` prints the plan and disk requirement and downloads nothing. Use it first when disk space is uncertain.
- `--ask` forces the interactive questions; with no options on a terminal it asks anyway.
- Everything is resumable: rerun the same command after an interruption.

Verify an install: `curl -s http://localhost:8080/api/status` returns JSON with `pages`, `archives`, `llm.ok` and `water`. `npm test` runs the smoke test against a running server (it tags and removes its own rows).

## Layout

```
server/      index.js (routes), views.js (HTML), dashboard.js (the /dashboard page), pulse.js (outside-world checks it shows), news.js + news-view.js (saved headlines, /news), db.js (SQLite), search.js (FTS5 index), zim.js (ZIM reader),
             llm.js (Ollama), actions.js (chat tools), messages.js (local messaging), wifi.js (hotspot), plan.js + pdf.js (family plan and its PDF), household.js, downloads.js, sync.js, export.js,
             regions.js (map regions), pantry.js, radio.js, weather.js, units.js, markdown.js, content.js
content/     guide articles (markdown, one folder per section) and content/recipes/starter.json
public/      css, js (app.js, chat.js, messages.js, map-style.js), icons; public/vendor is fetched, not committed
scripts/     setup.sh + setup.mjs (installer), install-pi.sh, fetch-library.sh, privacy-check.mjs, install-git-hooks.sh
test/        smoke.mjs
data/        SQLite databases and photos: personal, git-ignored, never commit
files/       library/*.zim, maps/*.pmtiles, user files: large, git-ignored
```

## Rules when changing the code

- Zero npm dependencies. Node built-ins only (`node:sqlite`, `node:zlib` zstd, `fetch`).
- Nothing personal may enter git. `data/` and `files/` are ignored; `scripts/privacy-check.mjs` scans the tree against the household database and runs as a pre-commit hook (`npm run install-hooks`). Keep example coordinates, names and phone numbers generic.
- Keep the Ask page's assumptions: no 911, hospital or pharmacy unless the `help` setting says otherwise; verbatim guide and drug-reference boxes stay above the model's text; the allergy guard stays on.
- New guide articles: markdown under `content/<section>/`, with front matter; add a `TOPIC_HINTS` entry in `server/index.js` so lay phrasings reach it. The index rebuilds on file change.
- Household counters live in `server/household.js` (water incl. source yield, food via `server/nutrition.js`, fuel/generator, medications days-left + critical flag; `medicationStatus()` covers people and pets and skips anyone with `away = 1`, the 'lives elsewhere' checkbox on a profile, as do the water/food head counts via `residents()`; pass `{ all: true }` on a profile page) and `server/backup.js` (nightly JSON backups, mirror pull, restore, and the one-file backup: `bundle()` makes a zip of `household.json` + photos via `server/zip.js`, optionally sealed with AES-256-GCM under a scrypt passphrase as a `.p52`; `restoreBundle()` takes either back; routes `POST /backup/download`, `GET /backup.zip`, `POST /settings/restore-file`). There is no cloud sync by design: the user keeps the file wherever they like. Tasks are the `tasks` table (`/tasks`). Pets are the `pets` table (`/pets/<id>`; added and listed in the collapsed Pets block at the foot of `/people`): species, markings, microchip, medications in the same one-per-line shape as a person's, vet, feeding, photo. The built-in pet guides are `content/medical/pet-first-aid.md` and `content/reference/pets-and-livestock.md`; the Downloads page lists two pet ZIMs (`group: 'pets'` in `STARTER_PACKS`). The family code word (`code_word` setting, set on `/plans`) is shown in red in every page header when set. Family plans (`/plans` is the read-only card view with a modal per plan; `/plan` edits, several per box, each at `/plan/<id>` with its own `/plan/<id>.pdf`: when we go, where we meet, destination, out-of-area contact, ordered steps, who brings what) is `server/plan.js`; `/plan.pdf` renders it with `server/pdf.js`, a tiny dependency-free PDF writer (Helvetica, wrapped text, vector mark). The print pack is `GET /print`.
- The dashboard (`/dashboard`, `server/dashboard.js`) answers "is everything pretty much fine?": the household name on top, a verdict with its reasons, then tiles. The outside-world tiles come from `server/pulse.js`, which every 15 minutes (and on the page's "Check now", `POST /api/pulse/refresh`) probes public sources that need no key: Cloudflare's trace endpoint, Google's 204 and GitHub for internet reachability with latency and data-centre evidence; the carriers' own sites (`cell_hosts` setting, Settings → Advanced → Dashboard) for the mobile networks; Open-Meteo current conditions and api.weather.gov active alerts for the saved coordinates; USGS M4.5+ quakes (with distance from the household) and GDACS red/orange disaster alerts; BBC, NPR and Al Jazeera world RSS; CISA's Known Exploited Vulnerabilities JSON. Each section keeps its last good answer in the `pulse_cache` setting so the page still shows "last known, as of …" offline. Add a source as another async function in `pulse.js` returning a plain object, register it in `refresh()`, render it in `dashboard.js`; status is always icon + word, never colour alone. The supply tiles read `houseNow()` in `index.js`, the same object as the guide's status strip. The page is full width on a computer and has a Full screen button (the `f` key too; body gets `dash-fs`, which hides the site chrome) and − / + zoom buttons beside it (keys `-`, `+`, `0` resets; CSS `zoom` on `main`, or `transform: scale()` where `zoom` is unsupported, 10–200 % because TV browsers refuse their own zoom once a page is full screen, remembered in `localStorage` per browser; `/dashboard?zoom=50` sets it from the address for TV bookmarks). It stays live without reloading: `public/dashboard.js` calls `GET /api/ping` every 10 s while the tab is visible (one Cloudflare round trip plus one carrier in rotation, `pulse.ping()`, in-memory only, coalesced, nothing runs when no dashboard is open) and draws the heartbeat, sparkline and "N s ago" on the internet and carrier cards; every 60 s it fetches `/dashboard?partial=1` and swaps the section in place. Three missed pings mark the internet down at once; the first hit afterwards triggers a full check.
- News (`/news`, `server/news.js`, page in `server/news-view.js`): about 50 free RSS/Atom feeds (`FEEDS`, grouped world / us / economy / health / tech / hazards) plus a Google News search for the saved `location_name` and the household's own feeds (`news_feeds` setting, Settings → Advanced → News, `Name | URL` per line) are read while online and every item is kept in the `news` table (title, ≤240-char summary, link, time, source; `UNIQUE(feed, key)`), newest `FEED_KEEP` = 80 per source, so the box holds the news up to the moment the internet went and the page reads the same offline with a "last known" banner. Cheap by design: conditional requests (ETag / If-Modified-Since kept in `news_feeds`), six at a time, 15 s timeout, undated items stored only when a feed has no dated ones (`at` NULL, listed last). `news.start()` syncs the feed table and fetches 20 s after boot; afterwards `pulse.refresh()` calls `news.refresh()` (coalesced, at most every 30 min unless forced by `POST /news/refresh`). The dashboard's World headlines panel is `news.headlines()` (newest world/US items, one outlet at a time); `GET /api/news?q=&cat=&limit=` and the `news.latest` chat tool read the same table. To add a built-in source, test that the URL answers with dated items and append it to `FEEDS`.
- Location: the Settings form looks coordinates up from the typed place (`server/geo.js`: Nominatim, then Open-Meteo's geocoder; `GET /api/geocode?q=`), both from the Look up button and on Save when the coordinate boxes are empty or the place changed; `setup.mjs` does the same for `--location` without `--lat/--lon`. Browsers only give a device's position to https pages or localhost, so the "use this device's location" button explains that on plain http instead of failing silently.
- New chat tools go in `TOOLS` in `server/actions.js` (optionally with a `plan()` for validation/confirmation and a phrase in `parse()`); destructive tools set `confirm: true`.
- Updates: on a git clone, `sync.syncContent` does not write `content/` (that would block the fast-forward pull); `sync.gitPull` sets `core.filemode false`, moves any changed or stray files under `content/` to `data/content-local/`, pulls, puts back the edits the update did not touch, then exits so systemd / `--watch` restarts the box. Keep it that way: never write tracked files on a clone from the app.
- Run `npm test` (server must be running) and `npm run privacy-check` before committing.
