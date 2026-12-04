#!/usr/bin/env python3
"""Builds library/parts-db.json.gz, the parts database used for autocomplete, barcode/part-number lookup
and pin lists. Run it now and then to refresh; the result is committed, so users don't need to.

Sources (downloaded by you into a folder, passed as arguments):
  --fritzing DIR   a checkout of github.com/fritzing/fritzing-parts (uses core/*.fzp)
                   hobby boards and modules with their pin names. CC BY-SA 3.0.
  --jlc FILE       jlcpcb-components.sqlite3 from cdfer.github.io/jlcpcb-parts-database
                   (in-stock LCSC/JLCPCB parts). A selection is taken: every basic/preferred part,
                   plus the most stocked parts of each kind that makers use.

  python3 scripts/build-parts-db.py --fritzing ~/src/fritzing-parts --jlc ~/Downloads/jlcpcb-components.sqlite3
"""
import argparse, csv, gzip, html, json, os, re, sqlite3, sys
from collections import Counter, defaultdict

HERE = os.path.dirname(os.path.abspath(__file__))
LIB = os.path.join(HERE, "..", "library")

# ------------------------------------------------------------------ part kinds (from part-types.csv)
def load_types():
    rows = list(csv.DictReader(open(os.path.join(LIB, "part-types.csv"), encoding="utf-8")))
    out = []
    for r in rows:
        pats = [p.strip().lower() for p in r["matches"].split("|") if p.strip()]
        out.append((r["type"], [re.compile(r"(?<![a-z0-9])" + re.escape(p) + r"(?![a-z0-9])") for p in pats]))
    return out
TYPES = load_types()
# more specific kinds first, so "ESP32 display" is a display board, not just an ESP32
ORDER = ["esp32", "wifi-mcu", "pico", "arduino", "sbc", "eink", "matrix", "display", "ws2812", "led-strip", "motor-driver", "stepper", "servo", "dc-motor", "relay", "mosfet", "transistor",
         "charger", "boost", "buck", "usb-c", "li-ion", "solar", "co2", "gas", "temp", "pir", "ultrasonic", "light", "imu", "rtc", "reed", "hall", "soil", "current", "ct", "mic", "sd", "gps", "rfid",
         "ir", "lora", "camera", "encoder", "pot", "joystick", "loadcell", "thermocouple", "rain", "pulse", "touch", "button", "switch", "vibe", "buzzer", "speaker", "amp", "fan", "pump", "mcu"]
def kind_of(text):
    t = " " + text.lower() + " "
    hits = {k for k, pats in TYPES if any(p.search(t) for p in pats)}
    for k in ORDER:
        if k in hits: return k
    return sorted(hits)[0] if hits else ""

def clean(s, n):
    s = re.sub(r"\s+", " ", s or "").strip()
    return s[:n]

# ------------------------------------------------------------------ Fritzing: boards and modules with pin names
SKIP_FAMILY = re.compile(r"net label|power label|ground|frame|note|ruler|wire|jumper|via|hole|pad|copper|logo|text|breadboard|mystery|schematic|stripboard|perfboard|plain vanilla|label|arduino shield pcb|pcb|template|symbol", re.I)
GENERIC_PIN = re.compile(r"^(pin|p|connector|leg|contact|terminal|wire)?\s*\d+$", re.I)
def fritzing(root):
    core = os.path.join(root, "core")
    out = []
    for f in sorted(os.listdir(core)):
        if not f.endswith(".fzp"): continue
        try: s = open(os.path.join(core, f), encoding="utf-8", errors="replace").read()
        except OSError: continue
        g = lambda tag: (re.search(r"<%s(?:\s[^>]*)?>(.*?)</%s>" % (tag, tag), s, re.S) or [None, ""])[1]
        title = html.unescape(g("title")).strip()
        if not title: continue
        props = {m.group(1).lower(): html.unescape(m.group(2)).strip() for m in re.finditer(r'<property name="([^"]+)"[^>]*>([^<]*)</property>', s)}
        fam = props.get("family", "")
        if SKIP_FAMILY.search(fam) or re.search(r"obsolete", f, re.I): continue
        tags = [html.unescape(t).strip() for t in re.findall(r"<tag>([^<]*)</tag>", s)]
        desc = html.unescape(re.sub(r"<[^>]+>", " ", html.unescape(g("description"))))
        desc = re.sub(r"p, li \{ white-space: pre-wrap; \}", "", desc)
        pins = []
        for m in re.finditer(r'<connector [^>]*?name="([^"]*)"', s):
            n = html.unescape(m.group(1)).strip()
            if n and n not in pins: pins.append(n)
        if pins and all(GENERIC_PIN.match(p) for p in pins): pins = []  # "pin1, pin2…" says nothing
        url = html.unescape(g("url")).strip()
        sheet = next((v for k, v in props.items() if "datasheet" in k and v.startswith("http")), "")
        if not sheet and re.search(r"datasheet|\.pdf", url, re.I): sheet = url
        text = " ".join([title, fam, props.get("chip", ""), props.get("type", ""), " ".join(tags)])
        out.append({ "n": clean(title, 120), "k": kind_of(text), "d": clean(desc, 240), "p": pins[:80], "ds": sheet if sheet.startswith("http") else "",
                     "f": clean(fam, 40), "t": [clean(t, 40) for t in tags[:8]], "src": "fritzing" })
    # the same board often exists in several variants with the same title: keep the one with the most pins
    best = {}
    for p in out:
        k = p["n"].lower()
        if k not in best or len(p["p"]) > len(best[k]["p"]): best[k] = p
    return list(best.values())

# ------------------------------------------------------------------ JLCPCB / LCSC: real, in-stock components
KEEP_CATS = {  # category -> how many of each subcategory to keep (most stocked first)
    "Embedded Processors & Controllers": 250, "Single Chip Microcomputer/Microcontroller": 120, "Sensors": 250, "Magnetic Sensors": 120, "Data Acquisition": 80,
    "RF And Wireless": 250, "IoT/Communication Modules": 300, "Radio Frequency Chip/Antenna": 60, "Interface": 120, "Communication Interface Chip/UART/485/232": 80,
    "Power Management (PMIC)": 120, "Power Modules": 150, "Power Supply Chip": 60, "Power Management ICs": 40, "Optoelectronics": 150,
    "Optocoupler/LED/Digital Tube/Photoelectric Device": 60, "Displays": 200, "Audio Products / Vibration Motors": 150, "Motor Driver ICs": 150, "Relays": 120,
    "Switches": 120, "Key/Switch": 60, "Connectors": 80, "Terminal": 30, "Memory": 80, "Clock/Timing": 60, "RTC/Clock Chip": 60,
    "Crystals, Oscillators, Resonators": 40, "Logic": 60, "Logic ICs": 30, "Amplifiers/Comparators": 60, "Operational Amplifier/Comparator": 40,
    "Transistors/Thyristors": 80, "Triode/MOS Tube/Transistor": 40, "ADC/DAC/Data Conversion": 60, "LED Drivers": 80, "Nixie Tube Driver/LED Driver": 30,
    "Optoisolators": 40, "Signal Isolation Devices": 30, "Circuit Protection": 30, "Diodes": 40, "Inductors, Coils, Chokes": 25, "Resistors": 30,
    "Capacitors": 30, "Filters": 15, "Wire/Cable/DataCable": 40, "Industrial Control Electrical": 40, "Electronic Tools/Instruments/Consumables": 40,
    "Hardware/Fasteners/Sealing": 40, "Hardware Fasteners": 30,
}
# JLCPCB subcategory -> part kind (checked in order; the first that matches wins). Text is only used to
# tell boost from buck converters and ESP32 from other Wi-Fi modules.
SUBCAT_KIND = [
    (r"^buzzer", "buzzer"), (r"^vibration motors", "vibe"), (r"microphones", "mic"), (r"^speakers", "speaker"), (r"audio (power )?amplifiers|audio power opamps", "amp"),
    (r"temperature and humidity|^temperature sensors$|ntc thermistors", "temp"), (r"rgb leds\(built-in ic\)", "ws2812"),
    (r"^light emitting diodes|^led indication|^rgb leds$|ultraviolet leds|infrared led emitters|infrared \(ir\) leds", "led"),
    (r"led segment|led dot matrix|digital tube", "matrix"), (r"oled display|lcd screen", "display"),
    (r"^wifi modules", "wifi-mcu"), (r"^bluetooth modules|zigbee", "wifi-mcu"), (r"^lora modules", "lora"), (r"^gnss modules", "gps"), (r"rfid", "rfid"),
    (r"microcontroller|mcus", "mcu"), (r"stepper motor driver|brushed dc motor drivers|brushless dc|^motor driver ics", "motor-driver"),
    (r"^mosfets", "mosfet"), (r"bipolar|^digital transistors|darlington transistors", "transistor"),
    (r"battery management", "charger"), (r"^dc-dc converters|dc-dc power modules|switching controllers|dc-dc controllers", "dcdc"),
    (r"hall switches|linear hall|^hall sensor|3d magnetic", "hall"), (r"reed switches", "reed"),
    (r"accelerometers|attitude sensor|gyroscope", "imu"), (r"ambient light|photoresistors|phototransistors|photodiodes", "light"),
    (r"real.?time clocks", "rtc"), (r"infrared remote receiver", "ir"), (r"^gas sensors", "gas"), (r"^current sensors", "current"),
    (r"ultrasonic", "ultrasonic"), (r"human body sensing", "pir"), (r"^touch sensors|capacitive sensor ic", "touch"), (r"vibration sensors", "vibe"),
    (r"^tactile switches|pushbutton switches|tact switch", "button"), (r"toggle switches|slide switches|rocker switches", "switch"),
    (r"rotary encoders", "encoder"), (r"potentiometers|variable resistors", "pot"), (r"navigation switches, joystick|multi-?directional switch", "joystick"),
    (r"^power relays|^signal relays|automotive relays|magnetic latching relays|reed relays|solid state relays", "relay"),
    (r"chip resistor|through hole resistors", "resistor"), (r"multilayer ceramic|electrolytic capacitors|tantalum|ceramic disc|film capacitors", "capacitor"),
    (r"^sd card|memory card connector", "sd"), (r"cooling fan", "fan"), (r"force sensors|load cells", "loadcell"), (r"heart rate", "pulse"), (r"image sensors", "camera"),
]
def lcsc_kind(sub, text):
    s = (sub or "").lower()
    for pat, k in SUBCAT_KIND:
        if re.search(pat, s):
            if k == "dcdc": return "boost" if re.search(r"boost|step.?up", text, re.I) else "buck" if re.search(r"buck|step.?down", text, re.I) else ""
            if k == "wifi-mcu" and re.search(r"esp32", text, re.I): return "esp32"
            if k == "mcu" and re.search(r"rp2040|rp2350", text, re.I): return "pico"
            return k
    if re.search(r"usb connectors", s) and re.search(r"type-?c", text, re.I): return "usb-c"
    return ""

def price1(s):
    m = re.match(r"\s*[^:]*:([\d.]+)", s or "")
    return round(float(m.group(1)), 4) if m else 0
def jlc(path):
    db = sqlite3.connect("file:" + path + "?mode=ro", uri=True)
    q = """SELECT lcsc, category, subcategory, mfr, package, manufacturer, description, datasheet, stock, price, basic, preferred
           FROM jlc_components WHERE present = 1 AND stock >= 20"""
    groups = defaultdict(list); keep = []
    for row in db.execute(q):
        cat = row[1] or ""
        if row[10] or row[11]: keep.append(row)
        elif cat in KEEP_CATS: groups[(cat, row[2] or "")].append(row)
    for (cat, sub), rows in groups.items():
        rows.sort(key=lambda r: -int(r[8] or 0))
        keep.extend(rows[:KEEP_CATS[cat]])
    out, seen = [], set()
    for (lcsc, cat, sub, mfr, pkg, man, desc, ds, stock, price, b, p) in keep:
        code = "C" + str(lcsc)
        if code in seen: continue
        seen.add(code)
        desc = re.sub(r"\s*ROHS\s*$", "", desc or "")
        name = clean(mfr or code, 80)
        text = " ".join([mfr or "", desc, sub or "", cat or ""])
        out.append({ "n": name, "k": lcsc_kind(sub, text), "d": clean(desc, 200) or clean(sub, 80), "c": code, "m": clean(man, 40), "pk": clean(pkg, 30),
                     "ds": ds if str(ds or "").startswith("http") else "", "usd": price1(price), "cat": clean(sub or cat, 50), "b": 1 if (b or p) else 0, "src": "lcsc" })
    return out

# ------------------------------------------------------------------ common hobby modules, written by hand (library/common-modules.csv)
def common():
    out = []
    for r in csv.DictReader(open(os.path.join(LIB, "common-modules.csv"), encoding="utf-8")):
        out.append({"n": r["name"], "k": r["kind"], "d": r["desc"], "p": [x.strip() for x in r["pins"].split(";") if x.strip()], "src": "common"})
    return out

def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--fritzing"); ap.add_argument("--jlc"); ap.add_argument("--out", default=os.path.join(LIB, "parts-db.json.gz"))
    a = ap.parse_args()
    if not a.fritzing and not a.jlc: ap.error("give --fritzing and/or --jlc")
    parts = common()
    print(f"common modules: {len(parts)}")
    if a.fritzing: f = fritzing(a.fritzing); print(f"fritzing: {len(f)} parts, {sum(1 for x in f if x['p'])} with pin names"); parts += f
    if a.jlc: j = jlc(a.jlc); print(f"lcsc: {len(j)} parts"); parts += j
    kinds = Counter(p["k"] for p in parts if p["k"])
    print(f"total {len(parts)}; with a kind: {sum(kinds.values())}; top kinds: {kinds.most_common(12)}")
    data = {"version": 1, "sources": {"fritzing": "Fritzing parts (CC BY-SA 3.0), github.com/fritzing/fritzing-parts",
                                      "common": "Common hobby modules, written for Lynxiv Hub", "lcsc": "JLCPCB/LCSC in-stock components via github.com/yaqwsx/jlcparts and cdfer.github.io/jlcpcb-parts-database"},
            "parts": parts}
    raw = json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    with gzip.open(a.out, "wb", compresslevel=9) as fh: fh.write(raw)
    print(f"wrote {a.out}: {len(raw)//1024} KB raw, {os.path.getsize(a.out)//1024} KB gzipped")

if __name__ == "__main__":
    main()
