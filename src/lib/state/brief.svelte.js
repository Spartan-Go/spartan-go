/**
 * The daily briefing: a per-day cache in localStorage (same key format as
 * before the port), a locally-composed line shown instantly, and the AI
 * version fetched at most once per student per day.
 */
import { KEYS } from './storage.js';
import { settings } from './settings.svelte.js';
import { activeLunchSlot } from '#lib/schedule/engine.js';
import { dateKey } from '#lib/schedule/time.js';
import { briefContext, localBrief } from '#lib/schedule/brief.js';

export const brief = $state({ text: '', thinking: false, fromAI: false });

/** Ignore a response that lost a race with a newer request (BUG-AI-06). */
let seq = 0;

/** @param {{y:number,m:number,d:number}} today */
const cacheKey = (today) =>
	KEYS.briefPrefix +
	dateKey(today.y, today.m, today.d) +
	'.' +
	settings.grade +
	'.' +
	activeLunchSlot();

/**
 * @param {{y:number,m:number,d:number}} today
 * @param {{force?: boolean}} [opts]
 */
export async function loadBrief(today, opts = {}) {
	// Every call takes a number, cache hits included, so an older request
	// still in flight can't overwrite what a newer call already showed.
	const mine = ++seq;
	const key = cacheKey(today);
	// The cache used to be written and never read, so every app open hit the AI.
	if (!opts.force) {
		try {
			const c = localStorage.getItem(key);
			if (c) {
				const j = JSON.parse(c);
				brief.text = j.t;
				brief.fromAI = true;
				brief.thinking = false;
				return;
			}
		} catch {
			/* fall through to a fresh briefing */
		}
	}
	if (!brief.text || !opts.force) {
		brief.text = localBrief(today);
		brief.fromAI = false;
	}
	brief.thinking = true;
	try {
		// Settings changes come in bursts (grade, then lunch, then P0). Only the
		// last one asks the AI, so a few clicks don't burn the free rate limit.
		if (!opts.force) await new Promise((r) => setTimeout(r, 600));
		if (mine !== seq) return;
		const res = await fetch('/api/summary', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(briefContext(today))
		});
		if (!res.ok) throw new Error('summary ' + res.status);
		const j = await res.json();
		if (!j.summary) throw new Error('empty');
		if (mine !== seq) return;
		brief.text = j.summary;
		brief.fromAI = true;
		try {
			for (const k of Object.keys(localStorage))
				if (k.startsWith(KEYS.briefPrefix) && k !== key) localStorage.removeItem(k);
			localStorage.setItem(key, JSON.stringify({ t: j.summary, s: '' }));
		} catch {
			/* storage full or blocked — the briefing still shows */
		}
	} catch {
		if (mine === seq) {
			brief.text = localBrief(today);
			brief.fromAI = false;
		}
	} finally {
		if (mine === seq) brief.thinking = false;
	}
}
