#!/usr/bin/env node
/**
 * Counts `-webkit-backdrop-filter` and `backdrop-filter` in the built CSS of a build folder and fails unless they are
 * equal (7 and 7 now). The production minifier once dropped the unprefixed one, so glass had no blur in Chrome and Edge
 * while dev looked fine (docs/design-notes.md, "Glass").
 *
 *   node scripts/css-check.mjs <folder with the built CSS> [expected count, default 7]
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

/** @param {string} dir @returns {string[]} */
const cssFiles = (dir) =>
	readdirSync(dir).flatMap((f) => {
		const p = path.join(dir, f);
		return statSync(p).isDirectory() ? cssFiles(p) : p.endsWith('.css') ? [p] : [];
	});

const dir = process.argv[2];
const expected = Number(process.argv[3] ?? 7);
if (!dir) {
	console.error('usage: node scripts/css-check.mjs <folder> [expected]');
	process.exit(2);
}
let prefixed = 0;
let plain = 0;
for (const f of cssFiles(dir)) {
	const text = readFileSync(f, 'utf8');
	prefixed += (text.match(/-webkit-backdrop-filter/g) ?? []).length;
	plain += (text.match(/(?<!-webkit-)backdrop-filter/g) ?? []).length;
}
console.log(`built CSS in ${dir}: -webkit-backdrop-filter ${prefixed}, backdrop-filter ${plain}`);
if (prefixed !== expected || plain !== expected) {
	console.error(`Both counts must be ${expected}.`);
	process.exit(1);
}
