/**
 * The answer cache that lives in the memory of one Netlify function instance (memoryCache.js). The calendar route only
 * needs `match` and `put`, so that is what is held to the Cache API's behaviour here: a fresh Response on every match, an
 * answer forgotten when its own max-age is over, nothing kept that has no max-age, and a size that cannot grow.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { createMemoryCache } from './memoryCache.js';

afterEach(() => vi.useRealTimers());

const req = (/** @type {string} */ path) => new Request('https://spartan.test' + path);
const res = (/** @type {string} */ body, /** @type {string} */ cc = 'public, max-age=60') =>
	new Response(body, { status: 200, headers: { 'cache-control': cc, 'x-extra': 'yes' } });

describe('the in-memory answer cache', () => {
	it('keeps an answer by its address and hands back a NEW Response every time, with the same status, headers and body', async () => {
		const c = createMemoryCache();
		await c.put(req('/api/calendar?id=3'), res('one'));
		const a = /** @type {Response} */ (await c.match(req('/api/calendar?id=3')));
		const b = /** @type {Response} */ (await c.match(req('/api/calendar?id=3')));
		expect(a).not.toBe(b);
		expect([a.status, a.headers.get('x-extra'), a.headers.get('cache-control')]).toEqual([
			200,
			'yes',
			'public, max-age=60'
		]);
		expect(await a.text()).toBe('one');
		expect(await b.text()).toBe('one'); // reading one does not use up the other
		expect(await c.match(req('/api/calendar?id=2'))).toBeUndefined(); // another address is another answer
	});

	it('forgets an answer when its own max-age is over, not before', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		vi.setSystemTime(1_000_000);
		const c = createMemoryCache();
		await c.put(req('/a'), res('x', 'public, max-age=60'));
		vi.setSystemTime(1_000_000 + 59_999);
		expect(await c.match(req('/a'))).toBeDefined();
		vi.setSystemTime(1_000_000 + 60_000);
		expect(await c.match(req('/a'))).toBeUndefined();
		expect(c.size()).toBe(0); // and it is let go, not just hidden
	});

	it('keeps nothing that says nothing about how long it is good for (the Cache API does the same)', async () => {
		const c = createMemoryCache();
		for (const cc of ['', 'no-store', 'public', 'max-age=0', 'public, s-maxage=60'])
			await c.put(req('/a'), res('x', cc));
		expect(c.size()).toBe(0);
		await c.put(req('/a'), res('x', 'PUBLIC, MAX-AGE=5'));
		expect(c.size()).toBe(1);
	});

	it('a new copy of the same address replaces the old one and starts its time again', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		vi.setSystemTime(0);
		const c = createMemoryCache();
		await c.put(req('/a'), res('old', 'max-age=60'));
		vi.setSystemTime(40_000);
		await c.put(req('/a'), res('new', 'max-age=60'));
		vi.setSystemTime(70_000); // the old one would be gone by now
		expect(await (await c.match(req('/a')))?.text()).toBe('new');
		expect(c.size()).toBe(1);
	});

	it('holds at most `max` answers, dropping the oldest, so it cannot grow', async () => {
		const c = createMemoryCache({ max: 3 });
		for (const p of ['/1', '/2', '/3', '/4']) await c.put(req(p), res(p));
		expect(c.size()).toBe(3);
		expect(await c.match(req('/1'))).toBeUndefined();
		expect(await (await c.match(req('/4')))?.text()).toBe('/4');
		// putting /2 again makes it the newest, so the next one to go is /3
		await c.put(req('/2'), res('/2b'));
		await c.put(req('/5'), res('/5'));
		expect(await c.match(req('/3'))).toBeUndefined();
		expect(await (await c.match(req('/2')))?.text()).toBe('/2b');
	});

	it('the default size is 8 answers (the route keeps six calendars)', async () => {
		const c = createMemoryCache();
		for (let i = 0; i < 20; i++) await c.put(req('/' + i), res('x'));
		expect(c.size()).toBe(8);
	});
});
