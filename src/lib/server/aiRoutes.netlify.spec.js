/**
 * POST /api/ask and POST /api/summary as the OLD Netlify site runs them (`#host` is host/netlify.js, the request carries
 * `platform.context`). They need nothing from the host, and these tests show it: the same environment variable names as
 * on Cloudflare (ZHIPU_API_KEY and its aliases are read from process.env, which a Netlify function has), the same answers,
 * and the same Cache-Control on every one, because Netlify's `_headers` / netlify.toml rules reach static files only.
 * The AI provider is a stub: nothing here reaches the network.
 */
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';

const KEY_RE = /^(ZHIPU|GLM|LLM|GOOGLE|GEMINI|XIAOMI|MOONSHOT|KIMI|DASHSCOPE|QWEN|MIMO)_/i;
beforeEach(() => {
	for (const k of Object.keys(process.env)) if (KEY_RE.test(k)) vi.stubEnv(k, '');
});
afterEach(() => {
	vi.unstubAllEnvs();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

const platform = { context: { site: { id: 'site-1' }, waitUntil() {} } };
/** @param {unknown} body */
const jsonPost = (body) =>
	new Request('https://spartan-go.netlify.app/api/x', {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: typeof body === 'string' ? body : JSON.stringify(body)
	});

/** A provider that answers with `text` in the OpenAI shape. Returns the fetch stub. @param {string} text */
function provider(text) {
	const fetchFn = vi.fn(
		async () => new Response(JSON.stringify({ choices: [{ message: { content: text } }] }))
	);
	vi.stubGlobal('fetch', fetchFn);
	return fetchFn;
}

const BRIEFING =
	'Today is a regular day at La Cañada High School, so school runs on the normal bell schedule from the first bell to dismissal. ' +
	'Lunch is at the usual time, and nothing special is coming up before the weekend, so just bring what you need and have a good day.';

describe('POST /api/ask on Netlify', () => {
	it('answers from the model when ZHIPU_API_KEY is set, with no-store, and names the provider', async () => {
		vi.stubEnv('ZHIPU_API_KEY', 'test-key-not-real');
		const fetchFn = provider('Lunch starts at 12:05 PM.');
		const { POST } = await import('../../routes/api/ask/+server.js');
		const res = await POST(
			/** @type {any} */ ({
				request: jsonPost({ question: 'when is lunch?', facts: 'Lunch 12:05 PM' }),
				platform
			})
		);
		expect(res.status).toBe(200);
		expect(res.headers.get('cache-control')).toBe('no-store');
		const body = await res.json();
		expect(body.answer).toBe('Lunch starts at 12:05 PM.');
		expect(body.provider).toBe('glm:glm-4.5-flash');
		expect(fetchFn).toHaveBeenCalled();
		// the key goes to the provider only, never into the answer
		expect(JSON.stringify(body)).not.toContain('test-key-not-real');
	});

	it('reads the key under any of its names (the aliases and a lowercase one typed by hand into the dashboard)', async () => {
		for (const name of ['GLM_API_KEY', 'LLM_API_KEY', 'zhipu_api_key']) {
			vi.stubEnv('ZHIPU_API_KEY', '');
			vi.stubEnv(name, 'test-key-not-real');
			provider('Lunch starts at 12:05 PM.');
			const { POST } = await import('../../routes/api/ask/+server.js');
			const res = await POST(
				/** @type {any} */ ({ request: jsonPost({ question: 'when is lunch?' }), platform })
			);
			expect(res.status, name).toBe(200);
			vi.stubEnv(name, '');
		}
	});

	it('with no key: 503 no-store and the network is never touched; with no question: 400 no-store', async () => {
		const fetchFn = vi.fn();
		vi.stubGlobal('fetch', fetchFn);
		const { POST } = await import('../../routes/api/ask/+server.js');
		const noKey = await POST(
			/** @type {any} */ ({ request: jsonPost({ question: 'when is lunch?' }), platform })
		);
		expect(noKey.status).toBe(503);
		expect(noKey.headers.get('cache-control')).toBe('no-store');
		for (const body of ['', '{"question":"  "}', 'not json']) {
			const res = await POST(/** @type {any} */ ({ request: jsonPost(body), platform }));
			expect(res.status, body).toBe(400);
			expect(res.headers.get('cache-control'), body).toBe('no-store');
		}
		expect(fetchFn).not.toHaveBeenCalled();
	});

	it('Google keys are ignored (Gemini was removed): nothing is sent to a Google host', async () => {
		vi.stubEnv('GEMINI_API_KEY', 'test-key-not-real');
		vi.stubEnv('GOOGLE_API_KEY', 'test-key-not-real');
		const fetchFn = vi.fn();
		vi.stubGlobal('fetch', fetchFn);
		const { POST } = await import('../../routes/api/ask/+server.js');
		const res = await POST(
			/** @type {any} */ ({ request: jsonPost({ question: 'when is lunch?' }), platform })
		);
		expect(res.status).toBe(503);
		expect(fetchFn).not.toHaveBeenCalled();
	});
});

describe('POST /api/summary on Netlify', () => {
	it('writes the briefing from the facts when a key is set, with no-store', async () => {
		vi.stubEnv('ZHIPU_API_KEY', 'test-key-not-real');
		provider(BRIEFING);
		const { POST } = await import('../../routes/api/summary/+server.js');
		const res = await POST(
			/** @type {any} */ ({
				request: jsonPost({ date: '2026-11-30', dayName: 'Monday', type: 'REGULAR' }),
				platform
			})
		);
		expect(res.status).toBe(200);
		expect(res.headers.get('cache-control')).toBe('no-store');
		const body = await res.json();
		expect(body.summary).toBe(BRIEFING);
		expect(body.provider).toBe('glm:glm-4.5-flash');
	});

	it('with no key: 503 no-store; with no context: 400 no-store; and no request is sent', async () => {
		const fetchFn = vi.fn();
		vi.stubGlobal('fetch', fetchFn);
		const { POST } = await import('../../routes/api/summary/+server.js');
		const noKey = await POST(
			/** @type {any} */ ({
				request: jsonPost({ date: '2026-11-30', dayName: 'Monday' }),
				platform
			})
		);
		expect(noKey.status).toBe(503);
		expect(noKey.headers.get('cache-control')).toBe('no-store');
		for (const body of ['', '{}', 'not json']) {
			const res = await POST(/** @type {any} */ ({ request: jsonPost(body), platform }));
			expect(res.status, body).toBe(400);
			expect(res.headers.get('cache-control'), body).toBe('no-store');
		}
		expect(fetchFn).not.toHaveBeenCalled();
	});
});
