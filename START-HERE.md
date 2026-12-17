# Start here

Project 52 is a survival library that runs on your own computer and works with no internet.
You open it in a web browser, on the computer itself or on any phone on the same Wi-Fi.

## What you need

- A computer running Linux or macOS. A Raspberry Pi 4 or 5 with 8 GB is enough.
- Internet for the first setup only. After that it works offline forever.
- Free disk space: 2 GB for the basics, 6 GB with the full medical and repair library, more if you want maps of whole states or all of Wikipedia.

## Install in three steps

Open a terminal and paste these lines one at a time.

**1. Get the program**

```
git clone https://github.com/ae4021ff/project-52.git
cd project-52
```

If `git` is not installed, download the ZIP from the GitHub page instead (green "Code" button, "Download ZIP"), unzip it, and `cd` into the folder.

**2. Run the setup**

```
bash scripts/setup.sh
```

It asks four questions: how much to download, where you live, whether you want an offline street map, and which assistant model to use. Press Enter to take the suggested answer. Then it installs what it needs and downloads everything. This takes a few minutes on a fast connection, longer on a slow one. If the connection drops, run the same command again and it picks up where it left off.

**3. Start it**

```
npm start
```

Open **http://localhost:8080** in your browser. That is it.

To stop it, press Ctrl+C in the terminal. To start it again later, `cd project-52` then `npm start`.

## On a Raspberry Pi

Same three steps. When setup asks "Start automatically at boot?", answer **y**. The Pi then runs it on every boot, and every phone on your network can open **http://p52.local**. To give the Pi its own Wi-Fi network for when the router is dead, open **Settings → Wi-Fi hotspot** in the browser, pick a name and password, and turn it on (or run `bash scripts/install-pi.sh --hotspot` once for the default "Project52" / `survival52`). Phones then join that network and open http://10.52.0.1. This part is Raspberry Pi only.

## First things to do once it's open

1. **Settings**: choose metric or imperial, °C or °F, and confirm your location.
2. **Family**: add a profile for each person: allergies, conditions, medications. The assistant uses these.
3. **Inventory**: enter your water with container sizes ("24 bottles, 16.9 fl oz each"). The home page then shows how many days of water you have.
4. **Ask**: talk to it, from the Ask page or straight from the search box at the top of every page. "How do I purify river water?", "What is Sam allergic to?", "Add a gallon of water", "Log: generator ran two hours." It reads and updates your records.
5. **Downloads**: while you still have internet, grab anything else you want: more reference libraries, maps of other regions.
6. **Tasks and the print pack**: give people jobs on the Tasks page, and print the pack from Settings → Backup so the essentials exist on paper.
7. **Bigger computer?** Settings → Assistant model lists models by the memory they need. Pull a larger one while online and the assistant gets smarter; everything else stays the same.

## If something goes wrong

- **"node: command not found"** or a version error: install Node.js 22 or newer from https://nodejs.org and run setup again.
- **Ask page says the model is not running**: run `ollama serve` in another terminal, or re-run setup and let it install Ollama.
- **Nothing downloads**: check the internet connection, then run `bash scripts/setup.sh` again. Partial downloads resume.
- **Want to see the plan before downloading anything**: `bash scripts/setup.sh --tier starter --dry-run`

Everything you enter stays on this computer. Nothing is sent anywhere.
