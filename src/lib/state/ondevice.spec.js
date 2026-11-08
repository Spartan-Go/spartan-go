/**
 * Chrome's on-device model, against a stand-in LanguageModel. The rule that
 * matters most: nothing but the Download button may call create() before the
 * model is 'available', because create() starts a multi-GB download.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ondevice, checkOnDevice, downloadOnDevice, askOnDevice } from './ondevice.svelte.js';
import { SYSTEM, buildPrompt } from '#lib/ai/prompt.js';

const GOOD = 'School ends at 3:13 PM today.';

/**
 * @param {{availability?: string, reply?: string | (() => Promise<string>)}} [o]
 */
function fakeModel({ availability = 'available', reply = GOOD } = {}) {
	const session = {
		prompt: vi.fn(async () => (typeof reply === 'function' ? reply() : reply)),
		destroy: vi.fn()
	};
	const LM = {
		availability: vi.fn(async () => availability),
		/** @type {import('vitest').Mock<(opts?: any) => Promise<any>>} */
		create: vi.fn(async () => session)
	};
	vi.stubGlobal('LanguageModel', LM);
	return { LM, session };
}

beforeEach(() => {
	ondevice.availability = 'unsupported';
	ondevice.progress = 0;
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

describe('availability', () => {
	it('is unsupported outside Chrome', async () => {
		vi.stubGlobal('LanguageModel', undefined);
		expect(await checkOnDevice()).toBe('unsupported');
		expect(await askOnDevice('when is lunch?', 'facts')).toBe(null);
	});

	it('asks about English text, the same options create() uses', async () => {
		const { LM } = fakeModel({ availability: 'downloadable' });
		expect(await checkOnDevice()).toBe('downloadable');
		expect(ondevice.availability).toBe('downloadable');
		expect(LM.availability).toHaveBeenCalledWith({
			expectedInputs: [{ type: 'text', languages: ['en'] }],
			expectedOutputs: [{ type: 'text', languages: ['en'] }]
		});
	});

	it('treats a throwing or unknown answer as unavailable', async () => {
		const { LM } = fakeModel();
		LM.availability.mockRejectedValueOnce(new Error('policy'));
		expect(await checkOnDevice()).toBe('unavailable');
		LM.availability.mockResolvedValueOnce('readily');
		expect(await checkOnDevice()).toBe('unavailable');
	});
});

describe('askOnDevice', () => {
	it.each(['unavailable', 'downloadable', 'downloading'])(
		'never calls create() when the model is %s',
		async (availability) => {
			// Even if a stale state says it's ready: it re-checks first.
			ondevice.availability = 'available';
			const { LM } = fakeModel({ availability });
			expect(await askOnDevice('is there school friday?', 'facts')).toBe(null);
			expect(LM.create).not.toHaveBeenCalled();
		}
	);

	it('answers with the same system prompt and prompt as the server', async () => {
		const { LM, session } = fakeModel();
		expect(await askOnDevice('when does school end?', 'FACT')).toBe(GOOD);
		const opts = /** @type {any} */ (LM.create.mock.calls[0])[0];
		expect(opts.initialPrompts).toEqual([{ role: 'system', content: SYSTEM }]);
		expect(opts.signal).toBeInstanceOf(AbortSignal);
		expect(opts.monitor).toBeUndefined();
		expect(session.prompt).toHaveBeenCalledWith(buildPrompt('when does school end?', 'FACT'), {
			signal: opts.signal
		});
		expect(session.destroy).toHaveBeenCalledTimes(1);
	});

	it('cleans the answer like the server does', async () => {
		fakeModel({ reply: '"School ends at 3:13 PM.\n\nEnjoy the early day."\n' });
		expect(await askOnDevice('q', 'f')).toBe('School ends at 3:13 PM. Enjoy the early day.');
	});

	it.each([
		['a truncated sentence', 'The next holiday is on'],
		['no end punctuation', 'School ends at 3:13 PM'],
		['too short', 'Yes.'],
		['nothing', '']
	])('returns null for %s, and still destroys the session', async (_, reply) => {
		const { session } = fakeModel({ reply });
		expect(await askOnDevice('q', 'f')).toBe(null);
		expect(session.destroy).toHaveBeenCalledTimes(1);
	});

	it('returns null when the model throws', async () => {
		const { LM, session } = fakeModel();
		session.prompt.mockRejectedValueOnce(new DOMException('too long', 'QuotaExceededError'));
		expect(await askOnDevice('q', 'f')).toBe(null);
		expect(session.destroy).toHaveBeenCalledTimes(1);
		LM.create.mockRejectedValueOnce(new Error('crashed'));
		expect(await askOnDevice('q', 'f')).toBe(null);
	});

	it('gives up after 20 seconds, even if the model ignores the abort', async () => {
		vi.useFakeTimers();
		const { LM, session } = fakeModel({ reply: () => new Promise(() => {}) });
		const pending = askOnDevice('q', 'f');
		await vi.advanceTimersByTimeAsync(19000);
		expect(session.prompt).toHaveBeenCalled();
		await vi.advanceTimersByTimeAsync(1000);
		expect(await pending).toBe(null);
		expect(/** @type {any} */ (LM.create.mock.calls[0])[0].signal.aborted).toBe(true);
		expect(session.destroy).toHaveBeenCalledTimes(1);
	});

	it('destroys a session that only arrives after the timeout', async () => {
		vi.useFakeTimers();
		const { LM, session } = fakeModel();
		/** @type {(s: any) => void} */ let arrive = () => {};
		LM.create.mockImplementationOnce(() => new Promise((r) => (arrive = r)));
		const pending = askOnDevice('q', 'f');
		await vi.advanceTimersByTimeAsync(20000);
		expect(await pending).toBe(null);
		arrive(session);
		await vi.advanceTimersByTimeAsync(0);
		expect(session.destroy).toHaveBeenCalledTimes(1);
		expect(session.prompt).not.toHaveBeenCalled();
	});
});

describe('downloadOnDevice', () => {
	it('reports progress, then is ready, and destroys the session it made', async () => {
		const { LM, session } = fakeModel({ availability: 'downloadable' });
		/** @type {EventTarget} */ const monitor = new EventTarget();
		/** @type {(s: any) => void} */ let finish = () => {};
		LM.create.mockImplementationOnce((/** @type {any} */ opts) => {
			opts.monitor(monitor);
			return new Promise((r) => (finish = r));
		});
		const done = downloadOnDevice();
		expect(LM.create).toHaveBeenCalledTimes(1); // synchronously, inside the click
		expect(ondevice.availability).toBe('downloading');
		monitor.dispatchEvent(Object.assign(new Event('downloadprogress'), { loaded: 0.42, total: 1 }));
		expect(ondevice.progress).toBe(0.42);
		// A status poll mid-download must not flip the button back to "Download".
		await checkOnDevice();
		expect(ondevice.availability).toBe('downloading');
		finish(session);
		expect(await done).toBe('available');
		expect(ondevice.progress).toBe(1);
		expect(session.destroy).toHaveBeenCalledTimes(1);
	});

	it('shows the real state again when the download is refused', async () => {
		const { LM } = fakeModel({ availability: 'downloadable' });
		LM.create.mockRejectedValueOnce(new DOMException('needs a gesture', 'NotAllowedError'));
		expect(await downloadOnDevice()).toBe('downloadable');
		expect(ondevice.availability).toBe('downloadable');
	});
});
