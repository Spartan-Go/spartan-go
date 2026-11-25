// @ts-nocheck — plain JS, untyped (it began as a standalone serverless function).
// =============================================================================
// Shared LLM layer — used by calendar.js (classification) and summary.js (daily
// briefing). Every provider speaks the OpenAI /chat/completions shape, so one
// code path serves them all. A provider whose key is missing is skipped, so the
// chain grows on its own as keys are added.
// =============================================================================

// ---- LLM layer (optional) --------------------------------------------------
// The app's own offline engine (src/lib/schedule/answers.js) answers first and
// always. This chain only runs when the engine hands a question off, and for the
// daily briefing and the calendar's title classifier. It is GLM (free), plus an
// optional custom provider (LLM_API_KEY + LLM_BASE_URL + LLM_MODEL) that is tried
// before it. With no key at all the chain is empty and the callers fall back.
//
// Gemini was removed on 2026-11-14 by the owner's decision. GOOGLE_API_KEY and
// GEMINI_API_KEY are ignored, and nothing here talks to a Google host.
//
// ONLY models whose official pricing page says $0 AND which answered a live
// probe through this exact endpoint (checked 2026-08-19). Paid models are kept
// at the bottom, disabled, so they never get re-added by mistake.
//
// ⚠️ NAMING TRAP: on Zhipu, "-flashx" is PAID and one letter from the free
//    "-flash" (glm-4.7-flashx = $0.07/$0.40). Never add an x.
const PROVIDERS = [
	// Probed live 2026-10-30: it answers in ~500ms.
	{
		id: 'glm',
		keys: ['ZHIPU_API_KEY', 'GLM_API_KEY', 'LLM_API_KEY'],
		base: 'https://api.z.ai/api/paas/v4',
		models: ['glm-4.5-flash', 'glm-4.7-flash']
	}
];

// Excluded despite being free on paper:
//   glm-4.6v-flash -> free, but vision-only

// Paid platforms — OFF unless LLM_ALLOW_PAID=1.
//   MiMo  : all models billed (mimo.mi.com pay-as-you-go)
//   Kimi  : no free tier, only a one-time signup voucher
//   Qwen  : 1M tokens / 90 days then billed — a trial, not free
const PAID_PROVIDERS = [
	{
		id: 'mimo',
		keys: ['XIAOMI_API_KEY'],
		base: 'https://api.xiaomimimo.com/v1',
		models: ['mimo-v2.5-pro-ultraspeed', 'mimo-v2.5']
	},
	{
		id: 'kimi',
		keys: ['MOONSHOT_API_KEY', 'KIMI_API_KEY'],
		base: 'https://api.moonshot.ai/v1',
		models: ['kimi-k2.6', 'kimi-k2.5']
	},
	{
		id: 'qwen',
		keys: ['DASHSCOPE_API_KEY', 'QWEN_API_KEY'],
		base: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1',
		models: ['qwen3.7-flash', 'qwen-flash']
	}
];

function envKey(names) {
	for (const n of names) {
		const v = process.env[n];
		if (v && v.trim()) return v.trim();
	}
	// Env var names are case-sensitive on Lambda, but a name typed by hand into a
	// dashboard often is not — "zhipu_api_key" silently matches nothing. Retry
	// case-insensitively so a lowercase entry still works.
	const byLower = new Map(Object.keys(process.env).map((k) => [k.toLowerCase(), k]));
	for (const n of names) {
		const hit = byLower.get(n.toLowerCase());
		if (hit) {
			const v = process.env[hit];
			if (v && v.trim()) return v.trim();
		}
	}
	return null;
}

// Flat list of every usable {key, base, model}, custom override first.
function llmCandidates() {
	const out = [];
	const custom = envKey(['LLM_API_KEY']);
	const customBase = (process.env.LLM_BASE_URL || '').trim().replace(/\/$/, '');
	if (custom && customBase) {
		for (const m of (process.env.LLM_MODEL || '')
			.split(',')
			.map((x) => x.trim())
			.filter(Boolean)) {
			out.push({ id: 'custom', key: custom, base: customBase, model: m });
		}
	}
	const allowPaid = /^(1|true|yes)$/i.test(process.env.LLM_ALLOW_PAID || '');
	const list = allowPaid ? PROVIDERS.concat(PAID_PROVIDERS) : PROVIDERS;
	for (const p of list) {
		// With LLM_BASE_URL set, LLM_API_KEY belongs to that host. GLM also lists it
		// as a key name (a bare LLM_API_KEY has always worked as a GLM key), so keep
		// it from being sent to api.z.ai (BUG-API-03).
		const key = envKey(customBase ? p.keys.filter((n) => n !== 'LLM_API_KEY') : p.keys);
		if (!key) continue;
		let base = p.base;
		const override = process.env[p.id.toUpperCase() + '_BASE_URL'];
		if (override) base = override.replace(/\/$/, '');
		for (const m of p.models) out.push({ id: p.id, key, base, model: m });
	}
	return out;
}

function llmConfig() {
	const c = llmCandidates();
	return c.length ? c[0] : null;
}

async function callModel(cand, prompt, opts) {
	const o = opts || {};
	const body = {
		model: cand.model,
		temperature: 0,
		max_tokens: o.maxTokens || 900,
		messages: [
			{ role: 'system', content: o.system || 'You output JSON only. No prose.' },
			{ role: 'user', content: prompt }
		]
	};
	// GLM reasoning models spend their entire budget on reasoning_content unless
	// thinking is turned down, and the families take DIFFERENT shapes:
	//   glm-4.x -> thinking:{type:"disabled"}   glm-5.x -> cannot disable; needs an effort
	if (/^glm-5/i.test(cand.model)) {
		body.thinking = { type: 'enabled' };
		body.reasoning_effort = 'low';
	} else if (/^glm/i.test(cand.model)) body.thinking = { type: 'disabled' };

	const ctl = new AbortController();
	const timer = setTimeout(() => ctl.abort(), o.timeoutMs || 9000);
	try {
		const res = await fetch(cand.base + '/chat/completions', {
			method: 'POST',
			signal: ctl.signal,
			headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + cand.key },
			body: JSON.stringify(body)
		});
		if (!res.ok) return null; // 429 / 4xx -> next candidate
		const data = await res.json();
		let text = ((data.choices || [])[0] || {}).message?.content || '';
		// Some open models emit their scratchpad inline as <thought>…</thought>
		// (and occasionally leave it unclosed when truncated). Drop it either way.
		text = text
			.replace(/<(thought|think|thinking)>[\s\S]*?<\/\1>/gi, '')
			.replace(/<(thought|think|thinking)>[\s\S]*$/i, '')
			.replace(/<\/?(thought|think|thinking)>/gi, '');
		if (!text.trim()) return null; // pure-reasoning reply -> next candidate
		if (o.expectJson) {
			const m = text.match(/\{[\s\S]*\}/);
			return m ? m[0] : null;
		}
		return text;
	} catch {
		return null;
	} finally {
		clearTimeout(timer);
	}
}

// Resolves as soon as ANY promise yields a truthy value; null if all fail.
function firstSuccess(promises) {
	return new Promise((resolve) => {
		let pending = promises.length;
		if (!pending) return resolve(null);
		let done = false;
		promises.forEach((p) =>
			p
				.then((v) => {
					if (done) return;
					if (v) {
						done = true;
						resolve(v);
					} else if (--pending === 0) resolve(null);
				})
				.catch(() => {
					if (!done && --pending === 0) resolve(null);
				})
		);
	});
}

// Generic one-shot chat. Candidates are raced in small batches in PROVIDERS
// order: racing means one slow endpoint (one measured 36s) can't stall the
// request — the first good answer wins. Returns { text, provider } or null.
async function chat(prompt, opts) {
	const o = opts || {};
	const cands = llmCandidates();
	if (!cands.length) return null;
	// The order in PROVIDERS is deliberate — fastest, most reliable first. This
	// used to be rotated by a random offset to spread load across free tiers,
	// which meant a call could spend its whole budget on dead providers before
	// reaching the one that works. A fallback chain has to be a chain.
	const ordered = cands;
	const BATCH = o.batch || 3;
	// One budget for the whole chain. Each batch used to get a fresh 9s, so a
	// slow first batch pushed the second past the old host's 10s function limit (BUG-API-02).
	const deadline = Date.now() + (o.deadlineMs || 8500);
	// Zhipu's free tier answers 429 "temporarily overloaded" in ~300ms at busy
	// hours (probed 2026-11-03: a single request, no concurrency involved), so
	// one pass could fail in half a second with 8s of budget left. When a whole
	// pass fails fast, wait a beat and go round again while there's time.
	for (let pass = 0; pass < 3; pass++) {
		for (let i = 0; i < ordered.length; i += BATCH) {
			const left = deadline - Date.now();
			if (left < 800) return null;
			const batch = ordered.slice(i, i + BATCH);
			let settled = false;
			const attempt = async (cand, budget) => {
				const text = await callModel(cand, prompt, {
					...o,
					timeoutMs: Math.min(o.timeoutMs || 9000, budget)
				});
				if (!text || !text.trim()) return null;
				if (o.validate && !o.validate(text.trim())) return null;
				return { text: text.trim(), provider: cand.id + ':' + cand.model };
			};
			// Hedge: GLM sometimes sits on a request for 8s+ while the very next
			// identical one answers in ~2s (measured 2026-11-03). If the batch's
			// lead model hasn't answered in 3s, send it once more and take
			// whichever reply lands first.
			const hedge = new Promise((r) => setTimeout(r, 3000)).then(() => {
				const budget = deadline - Date.now();
				return settled || budget < 1500 ? null : attempt(batch[0], budget);
			});
			const win = await firstSuccess([...batch.map((c) => attempt(c, left)), hedge]);
			settled = true;
			if (win) return win;
		}
		if (deadline - Date.now() < 3000) break;
		await new Promise((r) => setTimeout(r, 700 * (pass + 1)));
	}
	return null;
}

export { PROVIDERS, PAID_PROVIDERS, envKey, llmCandidates, llmConfig, callModel, chat };
