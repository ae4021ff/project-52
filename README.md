<p align="center"><img src="docs/banner.png" alt="Project 52: a survival library for your household, 100% offline" width="100%"></p>

# ▣ Project 52

A survival guide in a box. An offline web server that lives on a Raspberry Pi with a 1 TB drive and serves everything a household needs to hunker down for a month: guides, maps, medical references, recipes, family medical profiles, inventory, contacts, a diary, and a small local language model to ask questions of.

**Zero npm dependencies.** Node.js ≥ 22.13 (for built-in SQLite). `node server/index.js` and it's up.

> **Content note.** The medical reference works this project downloads (WikiMed and the field-medicine libraries, mirrored from Wikipedia and Kiwix) contain clinical photographs of anatomy, injuries, disease and childbirth. Some are graphic, and some show nudity in a medical context. They are educational, but they may not be appropriate for every audience. Decide which archives to install with that in mind, and supervise younger readers. The project's own guides contain no such images.

## Quick start

New here? Read **[START-HERE.md](START-HERE.md)**: three commands and four questions.

One command fetches everything while you have internet, then the box runs offline:

```
git clone https://github.com/ae4021ff/project-52.git
cd project-52
bash scripts/setup.sh --region "Ohio" --lat 39.96 --lon -83.00 --location "Columbus, OH"
npm start            # http://localhost:8080
```

`setup.sh` installs Node 22 if missing, installs Ollama and pulls the model, downloads the reference library, installs the map tool and extracts the region's street map, fetches climate history for the location, and builds the search index. It is resumable: if the connection drops, run it again and it carries on. Tiers: `--tier minimal` (code + model, ~2 GB), `--tier starter` (default; + core medical, water, food and repair libraries, ~6 GB), `--tier full` (+ US Army manuals, iFixit, Wikibooks, Gutenberg medicine, ~25 GB), `--wikipedia` (+ all of English Wikipedia, ~110 GB). `--dry-run` shows the plan and sizes first. On a Pi or any Linux with systemd add `--service` (and `--hotspot` for its own Wi-Fi). A bigger machine can take a bigger model: `--model qwen2.5:7b` with 16 GB RAM, `qwen2.5:14b` or larger with a GPU, or switch any time in Settings → Assistant model (installed models, a recommended list by RAM, one-click pull). The chat can do it too: "switch to qwen2.5:7b", "download the llama3.1:8b model".

## Run

```
npm start            # http://localhost:8080
npm run dev          # restarts on code changes
PORT=80 npm start    # on the Pi, as root or with capabilities
node test/smoke.mjs  # abuse test against a running server: every route, bad input, oversized bodies
```

## Layout

```
server/      the app (router, markdown, sqlite, zim reader, search index, downloads, export, weather, llm bridge)
scripts/     fetch-library.sh (reference archives), fetch-map-libs.sh (MapLibre vendor files)
content/     guide articles as markdown, one folder per section — edit freely, hot reloads; recipes/starter.json seeds the recipe table
files/       drop zone for PDFs, manuals, .zim, videos, maps/*.pmtiles — browsable at /files
public/      css/js; public/vendor/ holds offline map libraries (npm run fetch-map-libs)
data/        p52.db (household data + settings) + photos/ — BACK THIS UP; index.db and catalog.json are rebuilt automatically
```

## Features

| Route | What |
|---|---|
| `/` | Landing page |
| `/dashboard` | Is everything pretty much fine? Household name on top, a verdict with reasons, then: internet up with evidence (which hosts answered, latency, the Cloudflare data centre reached), mobile carriers answering, weather here with official alerts, earthquakes and disasters, days of water, food, fuel and medications, world headlines, vulnerabilities under active attack (CISA KEV), and the box itself. Outside data refreshes every 15 minutes while online and shows "last known, as of …" when not. No keys, no accounts; only your coordinates leave the box, for the weather. |
| `/news` | Headlines from about 50 free sources (world, US, economy, health and science, tech and cyber, hazards, plus a search near your saved location and any feeds you add), saved on the box as they publish: titles and a line each, a few megabytes in all. Current while online, and still there after the internet goes, as the last thing the world said. Search, filter by source or category, page back through days. |
| `/guide` | Guide hub: sections → articles, rendered from markdown with TOC and tick-able checklists |
| `/search?q=` | The search box on every page. Commands ("add a gallon of water"), questions and family names open the assistant right there, above the results. One full-text index over everything (guide, every library document, notes, recipes, contacts, family, inventory, log). A title match is shown front and center; your own records and the guide outrank the library |
| `/inventory` | Stock tracking with +/− buttons and expiry warnings |
| `/people` | Family profiles: photo, DOB, blood type, allergies, conditions, medications, with "ask about this person" |
| `/recipes` | 80 starter survival recipes (no-cook, one-pot, bread without an oven, preservation, sick-room food), filterable by fuel; add your own |
| `/recipes/pantry` | "What can I make?": tick the 49 pantry staples you have (or import from Inventory) and get recipes you can make now, then ones one ingredient away |
| `/contacts` `/notes` `/log` | Household data, all editable in the browser |
| `/messages` | Chat on the box: everyone on the Wi-Fi picks a name and a PIN, then messages each other privately or posts to the family board. Live updates, unread counts, works on a phone with the keyboard open |
| `/library` | Whole reference works (Kiwix `.zim` archives) read natively — WikiMed, Appropedia, survival PDF libraries — with title search |
| `/maps` | Offline vector street maps (PMTiles) with every road name; whole states, countries, a radius around home or a custom box |
| `/ask` | Conversational local LLM via Ollama, grounded in the box's own content and the household's records |
| `/files` | Static file browser with range requests (streams video, PDFs, map tiles) |
| `/export` | Copy the box (or parts) to a detected USB drive with progress; download household data as CSV/Markdown/JSON or as a `.tgz` bundle |
| `/settings` | Metric/imperial, °C/°F, household name, location (lat/lon), online status, and the reset (type RESET) |
| `/downloads` | Download manager: Kiwix catalog (starter packs + search), map extraction (whole state/country, around home, or custom box), climate data, map viewer install. Resumable, runs while the box is online |
| `/weather` | Month-by-month expectations for your location from ten years of ERA5 data: highs, lows, records, rain, snow, frost nights, daylight, planning notes |
| `/settings` → Accent colour | Pick the one colour the box uses for buttons, links and highlights; eight presets or any colour. Dark theme by default, light theme follows the device or the ◐ button. Press ⌘K (Ctrl K) anywhere to jump to a page or search everything. |
| `/calendar` | A month grid and the next 60 days: what people write down (each entry tagged with who wrote it; one-offs, multi-day, weekly / monthly / yearly repeats) beside the dates the counters predict, the day the water, the food, the generator fuel and each medication run out and when stock expires, each as a layer you can switch off; the chat adds events too ("put Grandma's birthday on the calendar for March 4", "what's coming up this week") |
| `/tasks` | Who does what, by when: owners, due dates, overdue on the home page; the chat adds and ticks them ("remind Sam to fill the bathtubs by Friday", "done: rotate the fuel") |
| `/print` | Print pack: profiles with allergies and medications, contacts, radio card, open tasks, inventory, and the key guide articles as one page laid out for paper |
| `/api/backup.json` | Full household backup as JSON (used by mirrors; needs `?pin=` if the box is locked) |
| `/api/search` `/api/status` `/api/ask` (GET, or POST `{q, person, history:[{q,a}]}`) | JSON / NDJSON for anything else you build |

## Raspberry Pi

```
git clone <this repo> ~/project-52 && cd ~/project-52
bash scripts/install-pi.sh --hotspot --ollama      # flags optional
```

Installs Node 22 if needed, a systemd service on port 80, the hostname `p52.local`, optionally a Wi-Fi hotspot named "Project52" (phones connect straight to the box, no router), and optionally Ollama with a 3B model. Then open http://p52.local, set your location, and use Downloads while the Pi has ethernet.

## Staying current: online until it isn't

Tell the box which GitHub repository it came from (Settings → Updates; a git clone detects it from `origin`, or set `repository.url` in package.json before publishing). While it has a connection it checks GitHub every six hours and pulls the latest `content/` (guides and starter recipes) into place, then keeps serving that cached copy when the connection is gone. On a git clone the guides arrive with the app update instead (the Update page or `git pull`), so git's folder is never written behind its back; a guide you edited on the box is kept, or set aside in `data/content-local/` if the update changed the same file. Rules:

- Files you've edited on the box are never overwritten (a "Force" button exists if you want upstream to win).
- Starter recipes are merged: new ones added, upstream ones refreshed, your own recipes untouched.
- App code updates are one button on the **Update** page (`/update`): it says whether a new version is available, what changed, and "Update now". The box pulls with `git pull --ff-only`, restarts itself, and the page confirms success. It never happens on its own. The footer of every page shows "update available" once the six-hourly check finds one. Downloads is the advanced view.
- `/api/sync` reports the installed commit and the latest on GitHub.

## Before you push to GitHub

`npm run privacy-check` scans everything git would publish for private file types, private folders, emails, phone numbers, private IPs, coordinates, computer names, **and every name, address, callsign and location stored in this box's own database**. `npm run install-hooks` (once per clone) makes it run on every commit, and a commit that fails it is refused. `data/` and `files/` are gitignored; the check is the second lock on the door.

## Chat on the box

`/messages` is a small messaging service for everyone on the same Wi-Fi: pick a name and a 4-to-8-digit PIN on your phone, then message anyone else who has done the same, or post to the **Family board** that everyone can read. It is for a household keeping some normalcy when the phones have no signal, and it works whether or not the internet is up. Everything stays in the box's database (included in nightly backups). The PIN only stops someone from borrowing your name; the box speaks plain HTTP, so treat it like talking in the same room, not like an encrypted messenger. The menu under your name changes the PIN, signs out on that device, or deletes your name and every message you sent or received.

## Lock, favorites, status

- **Wi-Fi hotspot** (Settings → Wi-Fi hotspot, Raspberry Pi only): the Pi broadcasts its own network with a name and password you choose; phones and laptops join it with no router, get an address by DHCP, and land on the box. One radio, so while it is on the Pi needs ethernet for internet. Other operating systems show a note instead of the controls.
- **PIN lock** (Settings → Lock): optional 4–8 digit PIN every device must enter once. Use it if the box runs a hotspot neighbours could join; it holds medical data.
- **Favorites**: star any page, including documents inside the library archives; they're listed at `/favorites` for the whole household.
- **Status strip** on the guide hub: days of water (from Inventory and the number of people), medications running low (each profile's "— N on hand" lines are parsed into days of supply), items expiring within 30 days, pantry items ticked.

## The local LLM

Install [Ollama](https://ollama.com) on the Pi and pull a model. The server looks for it at `http://127.0.0.1:11434`; override with `OLLAMA_URL` and `OLLAMA_MODEL`.

| Pi | RAM | Model | Speed |
|---|---|---|---|
| Pi 5 8 GB | 8 GB | `qwen2.5:3b` (2 GB, default) | ~4–6 tok/s |
| Pi 5 8 GB | 8 GB | `qwen2.5:7b` (4.7 GB) | ~1–2 tok/s, noticeably smarter |
| Pi 4 4 GB | 4 GB | `llama3.2:1b` / `qwen2.5:1.5b` | ~3–5 tok/s, basic |

Disk is not the constraint (models are 1–5 GB); RAM and CPU are. A 1 TB drive leaves ~990 GB for maps, Wikipedia, videos and manuals.

The Ask page assumes the household is cut off: no 911, no ambulance, no hospital, no pharmacy (Settings → "What the Ask page assumes about outside help": none / delayed / normal). In "none" mode the prompt says so twice, any sentence the model still produces about calling or visiting help is removed from the final answer and listed beneath it, and when a question matches a guide topic (chest pain, a leg bent the wrong way, choking, stitches, appendicitis…) the matching section of that article is shown verbatim above the model's text.

The Ask page is a conversation, not a one-shot box: it keeps the thread (per browser tab) and sends the last few turns back with each question, so "what about for her?" works. It also knows the household: the family profiles (ages, allergies, conditions, medications), medication supply, logged water and inventory, contacts and the box's location are added to the prompt as a HOUSEHOLD RECORDS passage whenever the question touches them or names a family member, and a question about a person carries that person into follow-ups. A deterministic allergy guard (`ALLERGY_CLASSES` in `server/index.js`) lists the members of any drug class a person is allergic to, verbatim, above the model's answer and in its key facts, and flags the answer if the model still recommends one. The person page has the same chat scoped to that person. All of this is code in the repo and travels to the Pi through GitHub; only the model weights (`ollama pull`) and the household data do not.

It can also act. Messages like "add a gallon of water", "add 24 bottles of water, 16.9 oz each", "we used 3 bottles of water", "log: generator ran 2 hours", "note: spare key under the blue pot", "add contact Dr Patel, family doctor, and her phone number", "add that Sam is allergic to sulfa", "Sam's blood type is O+", "star the purifying water article", "tick rice and beans in the pantry" or "switch to imperial" are parsed by `server/actions.js` and executed directly, with a confirmation card in the chat. Anything command-shaped the phrase parser doesn't recognise is handed to the model as a strict JSON tool call against the same tool list, validated, and run. Deletions, profile overwrites and location changes wait for a "yes"; the full reset only runs if you then type the word RESET, exactly as on the Settings page. Forty tools cover inventory (add, use, set count, container size, edit, remove), log, notes, contacts, family profiles, radio entries, favourites, the recipe pantry, recipes, settings (including repo, branch and auto-sync), the PIN, downloads (archives, maps by region or radius, climate, content sync, catalog, cancel, tool install), deleting map files and archives, export to a flash drive, and the full reset.

Medications are per person: each profile line is one medication with a count on hand, adjustable on the profile page or from chat ("Sam has 90 lisinopril on hand"). Shared medicines (painkillers, vitamins, first aid) go in the inventory's medical category, shown as the household medicine cabinet. For any medical question the assistant sees the person's own prescriptions, every other family member's prescriptions, and the cabinet, and is told whose is whose.

Food is counted in calories like a nutrition tracker: `server/nutrition.js` holds kcal per 100 g and typical package weights for about sixty staples (a bag of rice, a can of soup, a jar of peanut butter, a pack of tuna…), scales for "large" or "small", converts weights and volumes, and foods it doesn't know are looked up once by the local model and stored on the item. You can override any item's kcal-per-unit on the inventory page. Lists work in one message: "add 2 large bags of rice, 4 boxes of pasta, 20 cans of soup and 15 packs of tuna". and the home page shows days of food for the household at the per-person allowance in Settings (default 2,000 kcal). Items it cannot estimate are flagged rather than guessed.

Water is tracked exactly: each water item has a container size (24 bottles × 16.9 fl oz, 2 jugs × 5 gal), the inventory page shows the total and days remaining, and items without a size are flagged as guessed. The per-person daily allowance is a setting (default 4 L).

How answers are built: the question is turned into keywords, the guide and library are searched (a guide article whose title is the keyword wins outright), the paragraphs of the top documents that actually mention the question are handed to the model, and it must quote its evidence before answering. If nothing on the box covers the question it answers from general knowledge and says so on the first line. Every question is logged locally (Ask page → Recent questions) so retrieval can be tuned; append `&debug=1` to `/api/ask` to see the passages the model was given. For questions about a family member, the box also pulls that person's own drug pages (the NHS Medicines archive) and shows the relevant sentences **verbatim, above the model's answer**: a 3B model can misread "tell your doctor if you take ibuprofen" as "ibuprofen is fine", so the quoted reference is the part to trust.

## Library (offline reference works)

Use `/downloads` in the app (or `scripts/fetch-library.sh` from a shell) to pull Kiwix archives into `files/library/`. The server reads them directly — no kiwix-serve needed — and indexes the text of every document into the main search within a minute of landing. Starter set (~3.3 GB):

| Archive | Size | What |
|---|---|---|
| WikiMed Medical Encyclopedia | 1.7 GB | ~104k medical articles with images (includes graphic clinical photographs; see the content note above) |
| Appropedia | 555 MB | Appropriate technology: water, solar, sanitation, food |
| Post Disaster Resource Library | 615 MB | 108 curated PDFs: FEMA, Red Cross, field manuals |
| NHS Medicines A–Z | 16 MB | Plain-language drug reference, pairs with family profiles |
| Be Ready (UK), Based Cooking | 180 MB | Preparedness guidance; simple recipes |
| Water Treatment / Medical / Knots / Food for Preppers | ~210 MB | Small PDF libraries |

On the Pi, add CD3WD (546 MB), US Army Publications (7.7 GB), iFixit (3.3 GB), Wikibooks (4.4 GB) or full Wikipedia (119 GB) from the download manager. Any `.zim` from https://download.kiwix.org/zim/ works as long as it uses zstd clusters (anything built since ~2021).

## Maps and weather

In `/downloads`: install the extraction tool and map viewer once, then extract maps from the OpenStreetMap planet (PMTiles, full street detail with road names). Pick a whole state, province or country from the list (`server/regions.js`, ~110 regions with rough size estimates), a 25–400 km radius around the location set in `/settings`, or any lon/lat box. A US state is typically 0.3–3 GB; the lower 48 about 20 GB. The viewer (`public/map-style.js`) draws roads by class with names along them, towns, water, parks, buildings and key places (hospitals, fire stations, fuel, water), and can find a named street or place in the loaded area. Climate data for the `/weather` page comes from Open-Meteo's ERA5 archive (free, no key). Nothing here is tied to any one country.

## Backup, mirror and the print pack

Every night the box writes all household data to `data/backups/` (last 14 kept; "Back up now" in Settings). A second box can **mirror** this one: give it this box's address (and PIN, if locked) under Settings → Backup & mirror and it pulls a copy nightly; either box can be restored from a backup or a mirror by typing RESTORE. The **print pack** at `/print` is the paper copy: profiles, medications, contacts, radio card, tasks, inventory and twelve core guide articles, laid out for printing or Save-as-PDF.

Other household counters: **fuel** items (gasoline, propane, diesel, kerosene) are summed by kind and the home page shows days of generator fuel from the burn rate and hours per day in Settings; a **water source** yield (well, rain, filter, litres per day) stretches the water countdown; **skills** on family profiles and contacts make "who can weld?" answerable; and the inventory page can **merge** duplicate rows.

On a Raspberry Pi hotspot (`install-pi.sh --hotspot`) the box is a **captive portal**: every DNS name resolves to it and the phone's "sign in to network" prompt opens Project 52.

## Backup and export

Use `/export`. It detects removable drives (`/Volumes` on macOS, `/media`, `/mnt` on Linux; add others with `P52_EXPORT_DIRS=/path:/other`) and copies a runnable `Project52/` folder onto them, re-running only copies what changed. The `data/` folder (database + photos) is the irreplaceable part; `exports/` on the drive holds plain CSV/Markdown versions of it.

## Hero image

`public/hero.jpg` is from Pexels (see `public/CREDITS.md`). Swap in your own photo of your own place if you like. The repo banner (`docs/banner.png`, `docs/social-preview.png`) is rendered from it with `node scripts/make-banner.mjs`.
