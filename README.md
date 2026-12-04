# Lynxiv Hub

A self-hosted workbench for people who build things. It keeps track of the parts you have, shows what you can build with them, follows your builds step by step, and works out what to buy. It runs on your own machine. You use it from your phone or a desktop app, and it keeps working offline.

![Home](docs/screenshots/home-desktop.png)

## Why

Most inventory apps only count things. This one connects your parts to your projects:

- **Ideas.** A list of 185+ real projects (electronics, home & garden, workshop, 3D printing, Raspberry Pi, misc) is matched against your stock. You see what you can build *right now*, and what's one part away.
- **Builds.** Starting a project reserves its parts so they aren't counted twice. A project waiting for parts moves to "ready" on its own once the parts arrive. Finishing it takes the parts out of stock. At most 3 projects can be active at once, and projects you haven't touched in a while are highlighted, so fewer of them get abandoned.
- **Shopping.** A shopping list built automatically from low stock and from the parts your projects are missing, with prices and shop links.
- **QR labels.** Print stickers for drawers and bags. Scanning one with your phone camera opens that drawer's contents or that part.
- **Offline first.** The phone app keeps working with no connection. Changes are saved on the phone and synced once the server is reachable again. There's no cloud and no accounts.

- **Scan.** Scan your QR labels or a product barcode with the phone camera inside the app to jump to that part, or add a new part with that code. (iPhone Safari reads QR codes only; product barcodes work in Chrome on Android and on desktop.)
- **Photos and history.** Add a photo to any part and progress photos to builds. Every part keeps a history of when its count changed, and what used it.
- **Build notes.** A note per step (pin numbers, values) plus links to guides, code and schematics.
- **Undo and swipe.** Every quick change can be undone from the toast. On the phone, swipe a part right/left for +1/−1, and a shopping row or routine right to tick it off.
- **Phone notifications.** Routines due today and "all parts arrived" for waiting projects (iPhone: from the home-screen app, iOS 16.4+).
- **Analytics and "buy one part, build more".** Home shows parts used, bought and spent per week, your most-used parts and builds finished. The app also lists the missing parts that would make the most ideas buildable.
- **What to buy.** Pick a budget (€10/25/50) and the shopping page works out which cheap parts unlock the most ideas, using typical prices from `part-types.csv`. Every idea shows what its missing parts cost, with one tap to add them to the list.
- **Import orders.** Paste an order confirmation email or a shop's CSV (LCSC, Mouser, Reichelt, AliExpress…). The parts go into stock, or onto the list as **on the way** with an expected date. Waiting projects then show "ready ~Dec 12", and "Arrived" puts a parcel into stock in one tap.
- **Search everything.** Ctrl+K (or `/`) finds parts, places, projects, ideas, events and actions. Quick capture moved to Ctrl+J.
- **Pinouts, datasheets and wiring.** Each part can keep a pinout picture and a datasheet PDF, shown when you tap the part inside a project. Each project has a wiring table that warns about pins used twice and risky pins (ESP32 flash pins, boot pins, input-only pins; ESP8266, Pico).
- **Time and cost per project.** Focus time and the price of the parts, on each project and on Home.
- **Quick add by voice.** Dictate "10 220 ohm resistors, drawer 2" into quick capture and it offers to add the part.
- **iPhone widget.** Low parts, today's events and your active project on the home screen, using the free Scriptable app (Settings → iPhone widget).
- **Second backup.** A daily copy to a folder you choose, such as a USB stick or another disk. The last 14 days are kept.

Optional modules, which you can switch off in Settings: **Calendar** (repeating events, two-way sync with the iPhone Calendar or any CalDAV app at `<link>/dav/`, or a read-only `.ics` feed), **Routines**, a **Focus** timer and a quick-capture **Inbox**.

| Projects | Ideas |
|---|---|
| ![Projects](docs/screenshots/projects-desktop.png) | ![Ideas](docs/screenshots/ideas-desktop.png) |

| Shopping | Stock | Labels |
|---|---|---|
| ![Shopping](docs/screenshots/shopping-phone.png) | ![Stock](docs/screenshots/stock-phone.png) | ![Labels](docs/screenshots/labels-phone.png) |

## Try it in a minute

Needs Node.js 20 or newer.

```sh
npm install
npm run demo      # sample data in a temp folder, open the printed link
```

## Run it for real

**Server only** (use it from any browser or phone):

```sh
npm install --omit=dev
npm run server
```

To keep it running in the background on Linux, see `scripts/lynxiv-hub.service` (systemd user service). On Arch, `scripts/setup-tailscale-arch.sh` sets up Tailscale and the firewall.

**Docker:**

```sh
docker compose up -d
docker compose logs hub   # prints your private link ("Open: …")
```

Your data goes to `./data`. To print the right link on labels, set `"publicUrl": "https://your-host"` in `data/config.json`.

**Desktop app** (Electron, uses the same server or starts one itself):

```sh
npm install
npm start
```

### Phone

The server listens on port 8787. All pages live under a secret path (`/m/<key>/`), and the key is in `config.json` in your data folder. For use away from home, [Tailscale](https://tailscale.com) works well:

```sh
tailscale serve --bg 8787   # https on your tailnet, needed for offline mode
npm run link                # prints the phone link and a QR code
```

Open the link in Safari or Chrome and use **Add to Home Screen**.

Long-press the app icon for shortcuts (Scan, Add a part, Shopping, Quick capture). This works on Android and desktop Chrome; iPhone doesn't support shortcuts for web apps.

### Waybar (Hyprland, Sway)

The logo in your bar, with an orange dot when parts are low or a red one when something is out of stock. The tooltip sums it up. Click opens the hub, middle-click opens quick capture:

```jsonc
"image#lynxiv": {
  "exec": "~/lynxiv-hub/scripts/waybar-hub.js --image",
  "size": 22, "interval": 60, "signal": 9,
  "on-click": "~/lynxiv-hub/scripts/hub-open.sh",
  "on-click-middle": "~/lynxiv-hub/scripts/hub-open.sh capture"
}
```

Add `"image#lynxiv"` to `modules-left` (or anywhere). Without `--image` the script prints JSON for a `custom/` module instead (a font icon plus a count, with the `.warn`, `.bad` and `.offline` classes). The desktop app also takes `--go=<view>` (for example `capture`, `shopping`, `scan` or `new-item`).

### Run it on a Raspberry Pi

So the hub (and phone sync and notifications) keeps working when your laptop is off:

```sh
scripts/move-to-pi.sh pi@raspberrypi
```

It installs the app on the Pi, moves your data (same secret key), starts it as a service, shares it with `tailscale serve`, and points the desktop app at it (`"remote"` in `config.json`). Your laptop keeps its copy of the data. Re-add the new link to your phone's home screen afterwards.

> The secret path is the only protection. Keep the server on a private network (LAN or Tailscale). Don't expose it to the internet.

### iPhone Calendar sync

In the hub, go to **Calendar → link icon** for step-by-step setup. The short version: iPhone Settings → Apps → Calendar → Calendar Accounts → Add Account → Other → Add CalDAV Account. Server is your hub's host (for example `laptop.tailnet.ts.net`), user name `hub`, and the password is your hub key. Events you add to the "Lynxiv Hub" calendar on the phone show up in the hub, and the other way round. The server only says where the calendar is when the password is right.

Ideas for later are in [docs/ROADMAP.md](docs/ROADMAP.md).

## Your project list

Ideas come from two CSV files that are copied into your data folder the first time the server starts:

- `projects.csv`: `name, for, needs, optional, difficulty, time, how, steps, category`. Separate parts in `needs` with `;` and steps in `steps` with `;`. Write `2x button` when a project needs two.
- `part-types.csv`: `type, label, matches, price`. Maps a part type such as `oled` to words that appear in your stock item names (`oled|ssd1306|sh1106`). `price` is a typical price in euros for one module, or for a pack of small parts like resistors.

Edit them in any spreadsheet app. You can also go to **Ideas → Share / import** to download your list or import someone else's. Importing only adds projects you don't have yet, matched by name. To add projects to the default list, edit `library/projects.csv` and send a pull request.

### New parts

When you add a part that no idea knows yet, **Ideas** lists it under "parts no idea uses yet":

- **What is it?** Pick the kind of part it is (or make a new kind). The app adds a word from its name to `part-types.csv`, and every project that needs that kind counts it from then on.
- **Guides.** Every part has Hackster, Instructables, YouTube and GitHub searches for that exact part, so even a brand-new component has guides.
- **Add your own idea.** Write a project from the parts you have. It's saved to your `projects.csv`.

When `library/` gets new projects, part types or columns in an update, they're added to your copy once, and your own edits are kept. Projects you deleted stay deleted (tracked in `library-seen.json`).

## Parts database

Type a name or part number when you add a part and the app suggests matches from about 28 000 parts. Picking one fills in the part number, datasheet, kind and pins. Pins show up on the part, and as suggestions in a project's wiring table. Scanning the QR label on an LCSC/JLCPCB bag (or a bare `C1234` number) finds the part and its quantity. **Ctrl+K** also searches the database.

It's in `library/parts-db.json.gz` and made from:

- `library/common-modules.csv`: about 80 everyday hobby modules (DHT22, HC-SR04, SG90…) with their pins, written by hand. Add your own rows.
- [Fritzing parts](https://github.com/fritzing/fritzing-parts) (CC BY-SA 3.0): about 1 200 boards and modules, 880 with pin names.
- [JLCPCB/LCSC in-stock components](https://github.com/cdfer/jlcpcb-parts-database), via [jlcparts](https://github.com/yaqwsx/jlcparts): every basic and preferred part, plus the most-stocked parts of each kind makers use (about 27 000 of the 600 000).

To rebuild it, download both sources and run `python3 scripts/build-parts-db.py --fritzing <fritzing-parts folder> --jlc <jlcpcb-components.sqlite3>`. The database stays on the hub; phones ask it, so suggestions need the hub to be reachable.

## Data

Everything is plain JSON in `~/.local/share/stock-on-hand/` (or `$STOCK_ON_HAND_DIR`):

| File | What |
|---|---|
| `stock.json` | parts (with hourly backups in `backups/`) |
| `builds.json` | your builds |
| `hub.json` | shopping list, settings, calendar, routines, focus sessions, inbox |
| `config.json` | port, secret key, notification keys, optional `remote` hub address |
| `history.json` | changes to each part's count |
| `photos/` | part and build photos, pinouts (JPEG) |
| `files/` | datasheet PDFs |
| `push.json` | phones signed up for notifications |

## Development

```sh
npm test            # node:test, no extra dependencies
npm run demo        # sample data
npm run screenshots # regenerates docs/screenshots from the demo data (needs Electron)
```

| Path | |
|---|---|
| `server.js` | HTTP server and JSON API, no framework |
| `lib/` | part history, photos, datasheet PDFs, phone notifications, second backup, CalDAV calendar sync |
| `app/hub/` | the whole UI, plain JS modules with no build step: `core.js` (store, offline queue, router), one file per section |
| `app/hub/ideas.js`, `shared.js`, `parse.js` | parts matching, date rules, reading orders, quick adds and wiring checks; shared by browser and tests |
| `main.js`, `preload.js` | Electron shell that loads the hub page |
| `library/` | default project list and part types |
| `test/` | unit and end-to-end API tests |

Environment variables: `STOCK_ON_HAND_DIR`, `STOCK_ON_HAND_PORT`, `STOCK_ON_HAND_HOST`, `STOCK_LOG=0` (quiet), `STOCK_PRINT_LINK=1`.
