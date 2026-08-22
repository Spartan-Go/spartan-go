// Local dev launcher: loads your AI keys from ~/ai-server/start.sh into the
// environment, then starts dev-server.js so the calendar sync, daily briefing
// and Ask box all work on localhost exactly as they will on Netlify.
//
//   node dev-with-keys.js      ->  http://localhost:4180
//
// Netlify never runs this file — there you set the same variables under
// Site configuration -> Environment variables.
const fs = require("fs");
const os = require("os");
const path = require("path");

const KEY_NAMES = /^(ZHIPU|GLM|GOOGLE|GEMINI|XIAOMI|MOONSHOT|KIMI|DASHSCOPE|QWEN|LLM|CLOUDFLARE|OPENROUTER)_/;
const SOURCES = [
  path.join(os.homedir(), "ai-server/start.sh"),
  path.join(__dirname, ".env"),
];

let loaded = [];
for (const file of SOURCES) {
  if (!fs.existsSync(file)) continue;
  for (const line of fs.readFileSync(file, "utf8").split("\n")) {
    const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!m) continue;
    const name = m[1];
    const value = m[2].trim().replace(/^["']|["']$/g, "");
    if (!value || !KEY_NAMES.test(name) || process.env[name]) continue;
    process.env[name] = value;
    loaded.push(name);
  }
}

console.log(loaded.length ? "Loaded keys: " + loaded.join(", ") : "No AI keys found — the app still runs, AI features fall back.");
require("./dev-server.js");
