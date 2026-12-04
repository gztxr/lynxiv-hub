# Roadmap

Ideas picked for later. Not built yet.

## Find a part from the top bar

**What:** a Hyprland keyboard shortcut (for example `Super + P`) opens a search box. Type `tp4056` and you see:

> **TP4056 charger board** · Drawer 3 · 4 left · in 2 projects

- Enter opens that part in the hub.
- `Ctrl + Enter` adds it to the shopping list.
- `+` or `-` changes the count without opening the app.

**How:**
- `scripts/hub-find.sh`: lists parts from `api/items` (one line each: name, place, count) and pipes them into `rofi -dmenu` (or `wofi --dmenu` / `fuzzel --dmenu`, whichever is installed).
- The chosen line runs `hub-open.sh item/<id>`, or calls `api/items/<id>/bump` for `+` and `-`.
- Also searches by place ("drawer 3" lists what's inside) and by barcode.
- Bind it in `~/.config/hypr/` with `bind = $mainMod, P, exec, ~/stock-tracker/scripts/hub-find.sh`.
- Works offline from a small cache file when the server is unreachable (read-only).

**Open questions:** which launcher to use (rofi is ML4W's default) and which key is still free.

## Tools, not just parts

**What:** keep track of the tools you own, separately from consumable parts: 3D printer, multimeter, soldering iron, hot-air station, oscilloscope, drill, hot-glue gun, crimper.

- **Projects know which tools they need.** For example "Bench power supply" needs a multimeter and a soldering iron. An idea is only "ready" when you have the parts **and** the tools. Missing tools appear separately, as "needs a crimping tool (you don't have one)", so a €40 tool isn't mixed up with €1 parts.
- **Lent out.** "Multimeter: lent to Alex since 3 Nov". Home shows tools that have been away for a long time.
- **Tool notes.** Settings that work (printer temperatures, solder tip temperature), the manual link, the last service date (for example "nozzle changed in March").
- **Recommendations.** The "what to buy" list can suggest one tool when it unlocks many ideas, for example "a crimping tool would unlock 9 ideas".

**How:**
- A `kind: "tool"` field on stock items, or a separate `tools` list in `hub.json`.
- New `tools` column in `projects.csv`, using the same matching as parts (`part-types.csv` entries marked as tools).
- Fill in the `tools` column for the existing library projects (soldering iron is assumed for most and isn't listed).
- A Stock filter "Tools", and a "lent to" field with a date.
