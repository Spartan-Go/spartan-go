/**
 * The online model chain (src/lib/server/llm.js). The owner's decision of 2026-11-14: no Gemini. The app's own
 * offline engine answers first; this chain is GLM plus an optional custom provider, and nothing here may talk
 * to a Google host, whatever is in the environment.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { llmCandidates, llmConfig, chat, callModel, PROVIDERS, PAID_PROVIDERS } from './llm.js';

/** Every variable the chain reads, plus the Google ones it must now ignore (any letter case). */
const KEY_RE = /^(ZHIPU|GLM|GOOGLE|GEMINI|XIAOMI|MOONSHOT|KIMI|DASHSCOPE|QWEN|LLM|MIMO)_/i;

/** @type {Record<string, string | undefined>} */
let saved = {};

/** Start every test from an environment with no provider variables, whatever the machine has set. */
beforeEach(() => {
	saved = {};
	for (const k of Object.keys(process.env))
		if (KEY_RE.test(k)) {
			saved[k] = process.env[k];
			delete process.env[k];
		}
});

afterEach(() => {
	for (const k of Object.keys(process.env)) if (KEY_RE.test(k)) delete process.env[k];
	for (const [k, v] of Object.entries(saved)) if (v !== undefined) process.env[k] = v;
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

/** @param {Record<string, string>} vars */
const setEnv = (vars) => Object.assign(process.env, vars);

/** @param {{ base: string }[]} cands */
const hostsOf = (cands) => [...new Set(cands.map((c) => new URL(c.base).hostname))];

/** Any host that belongs to Google. @param {string} host */
const isGoogle = (host) => /(^|\.)(google|googleapis|googleusercontent|gstatic)\.com$/i.test(host);

const GLM_MODELS = ['glm-4.5-flash', 'glm-4.7-flash'];

describe('with no keys at all', () => {
	it('the chain is empty, and llmConfig is null', () => {
		expect(llmCandidates()).toEqual([]);
		expect(llmConfig()).toBeNull();
	});

	it('blank or whitespace-only values count as no key', () => {
		setEnv({ ZHIPU_API_KEY: '', GLM_API_KEY: '   ', LLM_API_KEY: '\t' });
		expect(llmCandidates()).toEqual([]);
	});

	it('chat answers null and never touches the network', async () => {
		const calls = stubFetch(() => ({ ok: true }));
		expect(await chat('hello')).toBeNull();
		expect(calls).toEqual([]);
	});
});

describe('with a GLM key only', () => {
	it('gives the two free GLM models, in order, against the Z.ai endpoint', () => {
		setEnv({ ZHIPU_API_KEY: 'glm-test-key' });
		const c = llmCandidates();
		expect(c.map((x) => x.model)).toEqual(GLM_MODELS);
		for (const x of c) {
			expect(x.id).toBe('glm');
			expect(x.key).toBe('glm-test-key');
			expect(x.base).toBe('https://api.z.ai/api/paas/v4');
		}
		expect(llmConfig()).toEqual(c[0]);
	});

	it('accepts GLM_API_KEY, a lowercase name typed into a dashboard, and trims the value', () => {
		setEnv({ GLM_API_KEY: ' alias-key ' });
		expect(llmCandidates().map((x) => x.key)).toEqual(['alias-key', 'alias-key']);
		delete process.env.GLM_API_KEY;
		setEnv({ zhipu_api_key: 'lower-key' });
		expect(llmCandidates().map((x) => x.key)).toEqual(['lower-key', 'lower-key']);
	});

	it('a bare LLM_API_KEY (no LLM_BASE_URL) has always worked as a GLM key', () => {
		setEnv({ LLM_API_KEY: 'bare-key' });
		const c = llmCandidates();
		expect(c.map((x) => x.id)).toEqual(['glm', 'glm']);
		expect(c[0].key).toBe('bare-key');
	});

	it('GLM_BASE_URL still overrides the endpoint, with one trailing slash stripped', () => {
		setEnv({ ZHIPU_API_KEY: 'k', GLM_BASE_URL: 'https://glm.example.test/v4/' });
		expect(hostsOf(llmCandidates())).toEqual(['glm.example.test']);
		expect(llmCandidates()[0].base).toBe('https://glm.example.test/v4');
	});
});

describe('Gemini is gone: Google keys are ignored entirely', () => {
	it('GOOGLE_API_KEY and GEMINI_API_KEY alone give an empty chain', () => {
		setEnv({ GOOGLE_API_KEY: 'google-test-key', GEMINI_API_KEY: 'gemini-test-key' });
		expect(llmCandidates()).toEqual([]);
		expect(llmConfig()).toBeNull();
	});

	it('so do lowercase spellings and a GEMINI_BASE_URL override', () => {
		setEnv({
			google_api_key: 'google-test-key',
			gemini_api_key: 'gemini-test-key',
			GEMINI_BASE_URL: 'https://generativelanguage.googleapis.com/v1beta/openai'
		});
		expect(llmCandidates()).toEqual([]);
	});

	it('with a GLM key as well, only GLM candidates come back and no key of Google is used', () => {
		setEnv({
			ZHIPU_API_KEY: 'glm-test-key',
			GOOGLE_API_KEY: 'google-test-key',
			GEMINI_API_KEY: 'gemini-test-key'
		});
		const c = llmCandidates();
		expect(c.map((x) => x.model)).toEqual(GLM_MODELS);
		expect(c.every((x) => x.id === 'glm' && x.key === 'glm-test-key')).toBe(true);
		expect(c.some((x) => /gemini/i.test(x.model) || /gemini/i.test(x.id))).toBe(false);
		expect(hostsOf(c).some(isGoogle)).toBe(false);
	});

	it('no provider the code lists names Gemini or Google, paid ones included', () => {
		const listed = JSON.stringify([...PROVIDERS, ...PAID_PROVIDERS]);
		expect(listed).not.toMatch(/gemini|google|gemma|generativelanguage/i);
		for (const p of [...PROVIDERS, ...PAID_PROVIDERS])
			expect(isGoogle(new URL(p.base).hostname)).toBe(false);
	});

	it('the chain source names no Google AI host', () => {
		const src = readFileSync(new URL('./llm.js', import.meta.url), 'utf8');
		expect(src).not.toMatch(/generativelanguage|googleapis/i);
	});

	it('every variable set at once (paid on) still never reaches a Google host', () => {
		setEnv({
			ZHIPU_API_KEY: 'a',
			GLM_API_KEY: 'b',
			GOOGLE_API_KEY: 'c',
			GEMINI_API_KEY: 'd',
			XIAOMI_API_KEY: 'e',
			MOONSHOT_API_KEY: 'f',
			DASHSCOPE_API_KEY: 'g',
			LLM_ALLOW_PAID: '1'
		});
		expect(hostsOf(llmCandidates()).some(isGoogle)).toBe(false);
	});
});

describe('the custom provider (LLM_API_KEY + LLM_BASE_URL + LLM_MODEL)', () => {
	const custom = {
		LLM_API_KEY: 'custom-key',
		LLM_BASE_URL: 'https://llm.example.test/v1/',
		LLM_MODEL: ' model-a, model-b,, model-c '
	};

	it('makes one candidate per listed model, trimmed, with the trailing slash stripped', () => {
		setEnv(custom);
		const c = llmCandidates();
		expect(c.map((x) => x.model)).toEqual(['model-a', 'model-b', 'model-c']);
		for (const x of c) {
			expect(x.id).toBe('custom');
			expect(x.key).toBe('custom-key');
			expect(x.base).toBe('https://llm.example.test/v1');
		}
	});

	it('is tried before GLM when both are set up', () => {
		setEnv({ ...custom, ZHIPU_API_KEY: 'glm-test-key' });
		const c = llmCandidates();
		expect(c.map((x) => x.id)).toEqual(['custom', 'custom', 'custom', 'glm', 'glm']);
		expect(c.slice(3).map((x) => x.key)).toEqual(['glm-test-key', 'glm-test-key']);
		expect(llmConfig()?.id).toBe('custom');
	});

	it('never sends its key to GLM: with LLM_BASE_URL set, LLM_API_KEY is not a GLM key', () => {
		setEnv(custom);
		const c = llmCandidates();
		expect(c.some((x) => x.id === 'glm')).toBe(false);
		expect(hostsOf(c)).toEqual(['llm.example.test']);
	});

	it('even with no LLM_MODEL (nothing to call) its key is not handed to GLM', () => {
		setEnv({ LLM_API_KEY: 'custom-key', LLM_BASE_URL: 'https://llm.example.test/v1' });
		expect(llmCandidates()).toEqual([]);
	});

	it('without LLM_BASE_URL it is not a custom provider, only the old GLM fallback', () => {
		setEnv({ LLM_API_KEY: 'k', LLM_MODEL: 'model-a' });
		expect(llmCandidates().map((x) => x.id)).toEqual(['glm', 'glm']);
	});

	it('ignores Google keys beside it', () => {
		setEnv({ ...custom, GOOGLE_API_KEY: 'g', GEMINI_API_KEY: 'h' });
		expect(hostsOf(llmCandidates())).toEqual(['llm.example.test']);
	});
});

describe('LLM_ALLOW_PAID gates the paid providers', () => {
	const paidKeys = {
		XIAOMI_API_KEY: 'x',
		MOONSHOT_API_KEY: 'm',
		DASHSCOPE_API_KEY: 'd',
		ZHIPU_API_KEY: 'glm-test-key'
	};

	it('off (unset): only GLM, even with every paid key present', () => {
		setEnv(paidKeys);
		expect([...new Set(llmCandidates().map((x) => x.id))]).toEqual(['glm']);
	});

	it.each(['0', 'no', 'false', '', 'on', '2'])('off for LLM_ALLOW_PAID=%j', (v) => {
		setEnv({ ...paidKeys, LLM_ALLOW_PAID: v });
		expect([...new Set(llmCandidates().map((x) => x.id))]).toEqual(['glm']);
	});

	it.each(['1', 'true', 'YES', 'True'])(
		'on for LLM_ALLOW_PAID=%j: paid ones come after GLM',
		(v) => {
			setEnv({ ...paidKeys, LLM_ALLOW_PAID: v });
			const c = llmCandidates();
			expect([...new Set(c.map((x) => x.id))]).toEqual(['glm', 'mimo', 'kimi', 'qwen']);
			expect(c[0].id).toBe('glm');
			expect(hostsOf(c).some(isGoogle)).toBe(false);
		}
	);

	it('on, but with no paid keys, adds nothing', () => {
		setEnv({ ZHIPU_API_KEY: 'glm-test-key', LLM_ALLOW_PAID: '1' });
		expect(llmCandidates().map((x) => x.id)).toEqual(['glm', 'glm']);
	});

	it('the paid list holds only the three it always did', () => {
		expect(PAID_PROVIDERS.map((p) => p.id)).toEqual(['mimo', 'kimi', 'qwen']);
		expect(PROVIDERS.map((p) => p.id)).toEqual(['glm']);
	});
});

/**
 * Replaces fetch with a recorder. Nothing leaves the machine.
 * @param {() => unknown} answer what each call resolves with
 */
function stubFetch(answer) {
	/** @type {{ url: string, init: unknown }[]} */
	const calls = [];
	vi.stubGlobal('fetch', async (/** @type {string} */ url, /** @type {unknown} */ init) => {
		calls.push({ url: String(url), init });
		return answer();
	});
	return calls;
}

/** @param {{ url: string }[]} calls */
const calledHosts = (calls) => [...new Set(calls.map((c) => new URL(c.url).hostname))];

describe('chat() on the wire', () => {
	/** A model reply in the OpenAI shape. @param {string} text */
	const reply = (text) => ({
		ok: true,
		status: 200,
		json: async () => ({ choices: [{ message: { content: text } }] })
	});
	const googleEnv = { GOOGLE_API_KEY: 'google-test-key', GEMINI_API_KEY: 'gemini-test-key' };

	it('with GLM and Google keys set, asks only api.z.ai and never sends a Google key', async () => {
		setEnv({ ZHIPU_API_KEY: 'glm-test-key', ...googleEnv });
		vi.useFakeTimers();
		const calls = stubFetch(() => reply('Third period starts at 9:50 AM.'));
		const res = await chat('when is third period?');
		expect(res?.text).toBe('Third period starts at 9:50 AM.');
		expect(res?.provider).toMatch(/^glm:glm-4\.[57]-flash$/);
		expect(calledHosts(calls)).toEqual(['api.z.ai']);
		expect(JSON.stringify(calls)).not.toMatch(/google-test-key|gemini-test-key/);
	});

	it('when GLM is busy (429) the chain gives up; it does not fall through to Google', async () => {
		setEnv({ ZHIPU_API_KEY: 'glm-test-key', ...googleEnv });
		vi.useFakeTimers();
		const calls = stubFetch(() => ({ ok: false, status: 429, json: async () => ({}) }));
		const pending = chat('when is third period?');
		await vi.advanceTimersByTimeAsync(20000);
		expect(await pending).toBeNull();
		expect(calls.length).toBeGreaterThan(0);
		expect(calledHosts(calls)).toEqual(['api.z.ai']);
		expect(JSON.stringify(calls)).not.toMatch(/google-test-key|gemini-test-key/);
	});

	it('with only Google keys set, nothing is sent anywhere', async () => {
		setEnv(googleEnv);
		const calls = stubFetch(() => reply('should never be asked'));
		expect(await chat('when is third period?')).toBeNull();
		expect(calls).toEqual([]);
	});
});

describe('a provider that goes quiet (Cloudflare sets no limit on a request of its own)', () => {
	/** A fetch that never answers and lets go when its signal aborts, as a real one does. */
	const quiet = () =>
		vi.fn(
			(/** @type {string} */ _url, /** @type {{ signal?: AbortSignal }} */ init) =>
				new Promise((_, reject) =>
					init.signal?.addEventListener('abort', () => reject(new Error('aborted')))
				)
		);

	it('callModel gives up at its own timeout with null (the next provider is tried), and the request was given a signal', async () => {
		vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
		const fetchFn = quiet();
		vi.stubGlobal('fetch', fetchFn);
		const cand = {
			id: 'glm',
			key: 'fake-key',
			base: 'https://llm.example/v1',
			model: 'glm-4.5-flash'
		};
		let result = /** @type {unknown} */ ('pending');
		const p = callModel(cand, 'hi', { timeoutMs: 4000 }).then((v) => (result = v));
		await vi.advanceTimersByTimeAsync(3999);
		expect(result).toBe('pending');
		await vi.advanceTimersByTimeAsync(2);
		await p;
		expect(result).toBeNull();
		expect(fetchFn.mock.calls[0][1].signal).toBeInstanceOf(AbortSignal);
		expect(vi.getTimerCount()).toBe(0); // its timer is let go too
	});

	it('callModel with no timeout asked for still has one (9 s), not none', async () => {
		vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
		vi.stubGlobal('fetch', quiet());
		const cand = {
			id: 'glm',
			key: 'fake-key',
			base: 'https://llm.example/v1',
			model: 'glm-4.5-flash'
		};
		let done = false;
		const p = callModel(cand, 'hi', {}).then(() => (done = true));
		await vi.advanceTimersByTimeAsync(8999);
		expect(done).toBe(false);
		await vi.advanceTimersByTimeAsync(2);
		await p;
		expect(done).toBe(true);
	});

	it('chat gives up by its deadline when every provider is quiet, instead of waiting for them', async () => {
		vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
		setEnv({ ZHIPU_API_KEY: 'fake-key-for-test' });
		vi.stubGlobal('fetch', quiet());
		let result = /** @type {unknown} */ ('pending');
		const p = chat('hi', { deadlineMs: 3000 }).then((v) => (result = v));
		await vi.advanceTimersByTimeAsync(3000 + 4000);
		await p;
		expect(result).toBeNull();
	});
});
