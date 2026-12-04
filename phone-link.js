// Prints the phone link (and a QR code) for Stock on Hand.
(function main() {
const { execSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const QR = require("qrcode");
const dir = process.env.STOCK_ON_HAND_DIR || path.join(process.env.XDG_DATA_HOME || path.join(os.homedir(), ".local", "share"), "stock-on-hand");
const cfg = JSON.parse(fs.readFileSync(path.join(dir, "config.json"), "utf8"));
let host = null;
try { host = execSync("tailscale ip -4", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim().split("\n")[0]; } catch {}
if (!host) { console.log("Tailscale isn't connected on this PC yet, so there's no link that works away from home.\nRun: sudo tailscale up"); process.exit(1); }
// prefer the https address from `tailscale serve` (needed for the app to open while the laptop is off)
let url = `http://${host}:${cfg.port}/m/${cfg.token}/`;
try {
  const st = JSON.parse(execSync("tailscale status --json", { stdio: ["ignore", "pipe", "ignore"] }).toString());
  const serve = JSON.parse(execSync("tailscale serve status --json", { stdio: ["ignore", "pipe", "ignore"] }).toString() || "{}");
  const name = st.Self.DNSName.replace(/\.$/, "");
  if (serve && serve.TCP && serve.TCP["443"]) url = `https://${name}/m/${cfg.token}/`;
  else console.log("Note: secure (https) address isn't set up, so the app won't open on the phone while the laptop is off.\n");
} catch {}
if (process.argv.includes("--png")) { QR.toFile(process.argv[process.argv.indexOf("--png") + 1], url, { width: 520, margin: 3 }, () => console.log(url)); return; }
QR.toString(url, { type: "terminal", small: true }, (e, s) => {
  console.log(s);
  console.log(url);
  console.log("\nOn the iPhone: Tailscale app connected → scan this with the Camera → open in Safari → Share → Add to Home Screen.");
});
})();
