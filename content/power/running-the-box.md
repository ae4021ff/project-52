---
title: Running the Box
description: How this box works, how to keep it alive on battery, and how to add to it.
order: 1
---
# Running the Box

This website runs on a Raspberry Pi with a 1 TB drive. Nothing on it needs the internet.

## Connecting

- Join the Wi-Fi network the Pi broadcasts (or your home router if it's still up) and open `http://p52.local:8080` or the IP shown on the Pi's label.
- Works on any phone, tablet or laptop with a browser. Nothing to install.

## Power

- The Pi draws roughly 3–7 W; with the drive and the model answering questions, up to ~12 W. A 20,000 mAh USB power bank runs it for roughly 8–15 hours. A 100 W solar panel plus a 500 Wh "solar generator" keeps it up indefinitely with a few hours of sun.
- Shut down cleanly when you can (`sudo poweroff`, or the button if you've wired one). The database is power-loss tolerant, but the SD card/drive is happier with clean shutdowns.

## Adding content

- **Guide articles**: markdown files in `content/<section>/`. The site picks them up within a second. Front-matter at the top sets `title`, `description`, `order`.
- **Library**: Kiwix `.zim` archives (Wikipedia, WikiMed, WikiHow, Appropedia…) copied into `files/library/` are read directly by the box and searchable from the main search bar within seconds of landing. See [Library](/library).
- **Files**: anything else dropped in `files/` is served at `/files`: PDF manuals for every appliance and tool you own, scanned documents, videos.
- **Maps**: `.pmtiles` files in `files/maps/`, see [Maps](/maps).
- **Everything else** (inventory, notes, contacts, recipes, family) is entered in the browser and stored in `data/p52.db`. **Back that one file up** to a USB stick monthly, along with `data/photos/`.

## The local model (Ask)

The Ask page talks to [Ollama](https://ollama.com) running on the Pi. On a Pi 5 with 8 GB RAM, a 3B-parameter model answers at a few words per second — slow but usable. It is grounded in the guide articles, your notes and the family profiles, and told to say when it doesn't know. It can still be wrong.

```
# one-time setup on the Pi (needs internet once)
curl -fsSL https://ollama.com/install.sh | sh
ollama pull qwen2.5:3b
# optional: better reasoning, slower
ollama pull qwen2.5:7b     # needs 8 GB RAM, ~1 word/sec
```

Set `OLLAMA_MODEL=qwen2.5:7b` in the service file to switch.

## Keep it running at boot

`/etc/systemd/system/p52.service`:

```
[Unit]
Description=Project 52
After=network.target

[Service]
WorkingDirectory=/home/pi/project-52
ExecStart=/usr/bin/node server/index.js
Environment=PORT=8080
Restart=always
User=pi

[Install]
WantedBy=multi-user.target
```

Then `sudo systemctl enable --now p52`.
