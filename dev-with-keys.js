// Local dev: loads your AI keys from a file of your own (the file named by
// AI_KEYS_FILE, then a .env in the project root) into the environment, then
// starts the SvelteKit dev server, so the calendar sync, daily briefing and
// Ask all work on localhost as they do when deployed.
//
//   node dev-with-keys.js      ->  http://localhost:4180
//
// Cloudflare never runs this file — there the same variables are Pages secrets
// (Settings -> Variables and Secrets). A .dev.vars file next to wrangler.jsonc
// also works for `npm run dev` (the Cloudflare adapter reads it); variables
// already in the environment, like the ones loaded here, win over it.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

// Gemini was removed from the chain on 2026-11-14, so GOOGLE_* / GEMINI_* are not loaded.
const KEY_NAMES = /^(ZHIPU|GLM|XIAOMI|MOONSHOT|KIMI|DASHSCOPE|QWEN|LLM)_/;
const SOURCES = [process.env.AI_KEYS_FILE, path.join(import.meta.dirname, '.env')].filter(Boolean);

const loaded = [];
for (const file of SOURCES) {
	if (!fs.existsSync(file)) continue;
	for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
		const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
		if (!m) continue;
		const value = m[2].trim().replace(/^["']|["']$/g, '');
		if (!value || !KEY_NAMES.test(m[1]) || process.env[m[1]]) continue;
		process.env[m[1]] = value;
		loaded.push(m[1]);
	}
}
console.log(
	loaded.length
		? 'Loaded keys: ' + loaded.join(', ')
		: 'No AI keys found — the app still runs, AI features fall back.'
);
spawn('npx', ['vite', 'dev', '--port', '4180', '--strictPort'], {
	stdio: 'inherit',
	env: process.env
});
