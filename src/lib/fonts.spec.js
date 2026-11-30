/**
 * The two typefaces are part of the design system and part of the offline app, so what makes them work is pinned
 * here, in the files that decide it:
 *
 *   - the font files are real, variable WOFF2 files that cover the weights the CSS declares (read from the
 *     bytes: the WOFF2 container, its fvar axis, its name table, its digit widths);
 *   - src/app.css declares them as the design system does, and the three font tokens resolve as it says;
 *   - Nunito's digits are one width at every weight and Quicksand's are not, which is why every number that
 *     changes in place or lines up in a column is set in Nunito (and the rule is checked in every stylesheet);
 *   - the server puts both files in the head, and the service worker keeps them for offline use;
 *   - no font family is spelled anywhere but the tokens, no weight is a bare number, nothing is italic.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { brotliDecompressSync } from 'node:zlib';
import { runInNewContext } from 'node:vm';
import path from 'node:path';
import { handle } from '../hooks.server.js';

const root = path.resolve(import.meta.dirname, '../..');
const read = (/** @type {string} */ rel) => readFileSync(path.join(root, rel), 'utf8');
const FONT_DIR = 'src/lib/assets/fonts';
const css = read('src/app.css');

// ---- reading a WOFF2 file (enough of it to check what matters; no dependency)

// The WOFF2 directory's known table tags, by index (a table with another tag is written out in full, index 63).
const TAGS = [
	...[
		'cmap',
		'head',
		'hhea',
		'hmtx',
		'maxp',
		'name',
		'OS/2',
		'post',
		'cvt ',
		'fpgm',
		'glyf',
		'loca',
		'prep'
	],
	...[
		'CFF ',
		'VORG',
		'EBDT',
		'EBLC',
		'gasp',
		'hdmx',
		'kern',
		'LTSH',
		'PCLT',
		'VDMX',
		'vhea',
		'vmtx',
		'BASE'
	],
	...[
		'GDEF',
		'GPOS',
		'GSUB',
		'EBSC',
		'JSTF',
		'MATH',
		'CBDT',
		'CBLC',
		'COLR',
		'CPAL',
		'SVG ',
		'sbix',
		'acnt'
	],
	...[
		'avar',
		'bdat',
		'bloc',
		'bsln',
		'cvar',
		'fdsc',
		'feat',
		'fmtx',
		'fvar',
		'gvar',
		'hsty',
		'just',
		'lcar'
	],
	...['mort', 'morx', 'opbd', 'prop', 'trak', 'Zapf', 'Silf', 'Glat', 'Gloc', 'Feat', 'Sill']
];

/**
 * The header and the decompressed tables of a WOFF2 file.
 * @param {string} rel
 */
function readWoff2(rel) {
	const b = readFileSync(path.join(root, rel));
	const header = {
		signature: b.toString('latin1', 0, 4),
		flavor: b.readUInt32BE(4),
		length: b.readUInt32BE(8),
		numTables: b.readUInt16BE(12),
		compressed: b.readUInt32BE(20),
		size: b.length
	};
	let o = 48;
	const base128 = () => {
		let v = 0;
		for (let i = 0; i < 5; i++) {
			const c = b[o++];
			v = (v << 7) | (c & 0x7f);
			if (!(c & 0x80)) return v >>> 0;
		}
		throw new Error('bad UIntBase128');
	};
	/** @type {{ tag: string, length: number, stored: number, offset: number }[]} */
	const dir = [];
	for (let i = 0; i < header.numTables; i++) {
		const flags = b[o++];
		const idx = flags & 0x3f;
		let tag;
		if (idx === 63) {
			tag = b.toString('latin1', o, o + 4);
			o += 4;
		} else tag = TAGS[idx];
		const version = flags >> 6;
		const length = base128();
		const transformed = tag === 'glyf' || tag === 'loca' ? version === 0 : version !== 0;
		dir.push({ tag, length, stored: transformed ? base128() : length, offset: 0 });
	}
	const data = brotliDecompressSync(b.subarray(o, o + header.compressed));
	let at = 0;
	for (const t of dir) {
		t.offset = at;
		at += t.stored;
	}
	const table = (/** @type {string} */ tag) => {
		const t = dir.find((x) => x.tag.trim() === tag);
		return t ? data.subarray(t.offset, t.offset + t.length) : null;
	};
	return { header, dir, stored: at, decompressed: data.length, table };
}

/** The wght axis of a variable font: [min, default, max]. @param {Buffer} fvar */
function wghtAxis(fvar) {
	const first = fvar.readUInt16BE(4);
	const count = fvar.readUInt16BE(8);
	const size = fvar.readUInt16BE(10);
	for (let i = 0; i < count; i++) {
		const a = first + i * size;
		if (fvar.toString('latin1', a, a + 4) === 'wght')
			return [4, 8, 12].map((d) => fvar.readInt32BE(a + d) / 65536);
	}
	return null;
}

/** The name table's strings, by id, from the Windows platform. @param {Buffer} name */
function names(name) {
	const count = name.readUInt16BE(2);
	const strings = name.readUInt16BE(4);
	/** @type {Record<number, string>} */
	const out = {};
	for (let i = 0; i < count; i++) {
		const r = 6 + i * 12;
		const [plat, id, len, off] = [0, 6, 8, 10].map((d) => name.readUInt16BE(r + d));
		if (plat === 3 && !(id in out))
			out[id] = Buffer.from(name.subarray(strings + off, strings + off + len))
				.swap16()
				.toString('utf16le');
	}
	return out;
}

/**
 * Everything that decides how wide each of the ten digits is, at every weight: the glyph's default advance and its
 * row of variation deltas (HVAR). Digits that share all of it are the same width at every weight, whatever the
 * axis does, with no need to work out the interpolation.
 * @param {ReturnType<typeof readWoff2>} font
 * @returns {string[]} one comparable string per digit 0-9
 */
function digitWidths(font) {
	const cmap = /** @type {Buffer} */ (font.table('cmap'));
	// A format 4 subtable (the Basic Multilingual Plane), which both files carry.
	let sub = -1;
	for (let i = 0; i < cmap.readUInt16BE(2); i++) {
		const off = cmap.readUInt32BE(8 + i * 8);
		if (cmap.readUInt16BE(off) === 4) sub = off;
	}
	expect(sub).toBeGreaterThan(0);
	const segX2 = cmap.readUInt16BE(sub + 6);
	const ends = sub + 14;
	const starts = ends + segX2 + 2;
	const deltas = starts + segX2;
	const ranges = deltas + segX2;
	/** @param {number} cp */
	const glyphOf = (cp) => {
		for (let s = 0; s < segX2; s += 2) {
			if (cp > cmap.readUInt16BE(ends + s) || cp < cmap.readUInt16BE(starts + s)) continue;
			const ro = cmap.readUInt16BE(ranges + s);
			if (ro === 0) return (cp + cmap.readInt16BE(deltas + s)) & 0xffff;
			const g = cmap.readUInt16BE(ranges + s + ro + (cp - cmap.readUInt16BE(starts + s)) * 2);
			return g === 0 ? 0 : (g + cmap.readInt16BE(deltas + s)) & 0xffff;
		}
		return 0;
	};
	const hmtx = /** @type {Buffer} */ (font.table('hmtx'));
	const longMetrics = /** @type {Buffer} */ (font.table('hhea')).readUInt16BE(34);
	const hvar = /** @type {Buffer} */ (font.table('HVAR'));
	const store = hvar.readUInt32BE(4);
	const mapAt = hvar.readUInt32BE(8);
	/** @param {number} gid delta-set (outer, inner) of a glyph's advance */
	const deltaIndex = (gid) => {
		if (!mapAt) return [0, gid];
		const entryFormat = hvar[mapAt + 1];
		const count = hvar[mapAt] === 0 ? hvar.readUInt16BE(mapAt + 2) : hvar.readUInt32BE(mapAt + 2);
		const head = hvar[mapAt] === 0 ? 4 : 6;
		const size = ((entryFormat & 0x30) >> 4) + 1;
		const bits = (entryFormat & 0x0f) + 1;
		const at = mapAt + head + Math.min(gid, count - 1) * size;
		let v = 0;
		for (let i = 0; i < size; i++) v = v * 256 + hvar[at + i];
		return [Math.floor(v / 2 ** bits), v % 2 ** bits];
	};
	/** @param {number} outer @param {number} inner the row of deltas, one number per region */
	const deltaRow = (outer, inner) => {
		const data = store + hvar.readUInt32BE(store + 8 + outer * 4);
		const items = hvar.readUInt16BE(data);
		const wordsRaw = hvar.readUInt16BE(data + 2);
		const long = (wordsRaw & 0x8000) !== 0;
		const words = wordsRaw & 0x7fff;
		const regions = hvar.readUInt16BE(data + 4);
		expect(inner).toBeLessThan(items);
		const rowSize = long ? words * 4 + (regions - words) * 2 : words * 2 + (regions - words);
		let p = data + 6 + regions * 2 + inner * rowSize;
		const row = [];
		for (let r = 0; r < regions; r++) {
			const wide = r < words;
			row.push(
				long
					? wide
						? hvar.readInt32BE(p)
						: hvar.readInt16BE(p)
					: wide
						? hvar.readInt16BE(p)
						: hvar.readInt8(p)
			);
			p += long ? (wide ? 4 : 2) : wide ? 2 : 1;
		}
		return row;
	};
	return [...'0123456789'].map((ch) => {
		const gid = glyphOf(ch.codePointAt(0) ?? 0);
		expect(gid).toBeGreaterThan(0); // the font has the digit
		const advance = hmtx.readUInt16BE(4 * Math.min(gid, longMetrics - 1));
		const [outer, inner] = deltaIndex(gid);
		return `${advance} ${deltaRow(outer, inner).join(',')}`;
	});
}

// ---- the stylesheets (app.css and every component's <style>)

/** @param {string} t */
const noComments = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '');
/** The innermost rules of a stylesheet: [selector, declarations]. @param {string} t */
const rulesOf = (t) =>
	[...noComments(t).matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({
		sel: m[1].trim(),
		body: m[2]
	}));
/** The value a rule gives a property, or undefined. @param {string} body @param {string} prop */
const decl = (body, prop) =>
	new RegExp(`(?:^|[;\\s])${prop}\\s*:\\s*([^;]+)`).exec(body)?.[1].trim();
/** @param {string} dir @returns {string[]} */
const walk = (dir) =>
	readdirSync(dir).flatMap((n) => {
		const p = path.join(dir, n);
		return statSync(p).isDirectory() ? walk(p) : [p];
	});
/** Every stylesheet: app.css and the <style> block of each .svelte file. */
const sheets = [
	{ file: 'src/app.css', css },
	...walk(path.join(root, 'src'))
		.filter((f) => f.endsWith('.svelte'))
		.map((f) => ({
			file: path.relative(root, f),
			css: [...readFileSync(f, 'utf8').matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)]
				.map((m) => m[1])
				.join('\n')
		}))
		.filter((s) => s.css)
];
/** Quote style does not matter: "Quicksand", 'Quicksand' and Quicksand are one family. @param {string | undefined} v */
const family = (v) => (v ?? '').replace(/["']/g, '').replace(/\s+/g, ' ').trim();
/** The :root custom property, as written. @param {string} name */
const token = (name) =>
	decl(rulesOf(css).find((r) => r.sel === ':root' && decl(r.body, name))?.body ?? '', name);

describe('the font files', () => {
	const files = {
		quicksand: { rel: `${FONT_DIR}/quicksand-var.woff2`, wght: [300, 300, 700], version: '3.006' },
		nunito: { rel: `${FONT_DIR}/nunito-var.woff2`, wght: [200, 200, 1000], version: '3.602' }
	};

	for (const [name, f] of Object.entries(files)) {
		describe(name, () => {
			const font = readWoff2(f.rel);

			it('is a WOFF2 file whose header, length and compressed tables are consistent', () => {
				expect(font.header.signature).toBe('wOF2');
				expect(font.header.flavor).toBe(0x00010000); // TrueType outlines
				expect(font.header.length).toBe(font.header.size);
				expect(font.decompressed).toBe(font.stored); // brotli gave back exactly the tables the directory lists
				for (const tag of ['cmap', 'head', 'hhea', 'hmtx', 'glyf', 'fvar', 'HVAR', 'name'])
					expect(font.table(tag), tag).not.toBeNull();
			});

			it('is a variable font with one weight axis that covers the declared range', () => {
				expect(wghtAxis(/** @type {Buffer} */ (font.table('fvar')))).toEqual(f.wght);
			});

			it('is the version the design system ships, with its copyright and licence in the file', () => {
				const n = names(/** @type {Buffer} */ (font.table('name')));
				expect(n[5]).toBe(`Version ${f.version}`);
				expect(n[0]).toContain(`The ${name === 'nunito' ? 'Nunito' : 'Quicksand'} Project Authors`);
				if (name === 'quicksand') expect(n[13]).toContain('SIL Open Font License, Version 1.1');
			});

			it('stays small (a whole family would be megabytes)', () => {
				expect(font.header.size).toBeLessThan(70_000);
			});
		});
	}

	it('ships the licence text beside the site, naming both copyright holders', () => {
		const ofl = read('static/licenses/OFL.txt');
		expect(ofl).toContain('SIL OPEN FONT LICENSE Version 1.1');
		expect(ofl).toContain('The Quicksand Project Authors');
		expect(ofl).toContain('The Nunito Project Authors');
	});
});

describe('digits: why numbers are set in Nunito', () => {
	it("Nunito's ten digits share one advance and one set of weight deltas, so they are one width at every weight", () => {
		const w = digitWidths(readWoff2(`${FONT_DIR}/nunito-var.woff2`));
		expect(new Set(w).size).toBe(1);
	});

	it("Quicksand's digits are not one width (and neither font has a tnum feature to fix that), so numbers do not use it", () => {
		const w = digitWidths(readWoff2(`${FONT_DIR}/quicksand-var.woff2`));
		expect(new Set(w).size).toBeGreaterThan(1);
	});
});

describe('src/app.css', () => {
	const faces = rulesOf(css).filter((r) => r.sel === '@font-face');
	const faceOf = (/** @type {string} */ fam) =>
		faces.find((r) => family(decl(r.body, 'font-family')) === fam);

	it('declares both faces as the design system does', () => {
		for (const [fam, range, file] of [
			['Quicksand', '300 700', 'quicksand-var.woff2'],
			['Nunito', '200 1000', 'nunito-var.woff2']
		]) {
			const face = faceOf(fam);
			expect(face, fam).toBeDefined();
			expect(decl(face?.body ?? '', 'font-weight')).toBe(range);
			expect(decl(face?.body ?? '', 'font-style')).toBe('normal');
			expect(decl(face?.body ?? '', 'font-display')).toBe('swap');
			const src = decl(face?.body ?? '', 'src') ?? '';
			expect(src).toMatch(/format\(['"]woff2['"]\)/);
			// The url is relative to app.css, so it must point at the file that is really there.
			const url = /url\(['"]?([^'")]+)['"]?\)/.exec(src)?.[1] ?? '';
			expect(path.basename(url)).toBe(file);
			expect(() => statSync(path.resolve(root, 'src', url))).not.toThrow();
		}
		expect(faces).toHaveLength(2);
	});

	it('sets the font tokens exactly as tokens.css does, with the system stack kept as --font-rounded', () => {
		expect(family(token('--font-body'))).toBe('Quicksand, ui-rounded, system-ui, sans-serif');
		expect(family(token('--font-display'))).toBe(
			'Nunito, Quicksand, ui-rounded, system-ui, sans-serif'
		);
		expect(family(token('--font-rounded'))).toBe(
			'ui-rounded, SF Pro Rounded, -apple-system, BlinkMacSystemFont, system-ui, sans-serif'
		);
		expect(family(token('--font-mono'))).toContain('ui-monospace');
	});

	it('has --font-numeric as the display face: a role, not a third family', () => {
		expect(token('--font-numeric')).toBe('var(--font-display)');
	});

	it('keeps every weight token inside both fonts’ ranges, and --fw-small at 500', () => {
		for (const t of [
			'--fw-read',
			'--fw-small',
			'--fw-tap',
			'--fw-caps',
			'--fw-title',
			'--fw-hero'
		]) {
			const v = Number(token(t));
			expect(v, t).toBeGreaterThanOrEqual(300); // Quicksand's lowest
			expect(v, t).toBeLessThanOrEqual(700); // Quicksand's highest
		}
		expect(Number(token('--fw-small'))).toBe(500);
	});

	it('gives the glass countdown 800, inside Nunito\u2019s range (it is the only face the clock uses)', () => {
		expect(Number(token('--fw-clock-glass'))).toBe(800);
		expect(Number(token('--fw-clock-glass'))).toBeLessThanOrEqual(1000);
		const rule = (/** @type {string} */ sel) => rulesOf(css).find((r) => r.sel === sel);
		expect(decl(rule(".stage-clock[data-clock-style='glass']")?.body ?? '', 'font-weight')).toBe(
			'var(--fw-clock-glass)'
		);
		// the hidden measuring copy is set at the weight the glass digits have, or it would measure other widths
		expect(decl(rule('.stage-clock.clock-probe')?.body ?? '', 'font-weight')).toBe(
			'var(--fw-clock-glass)'
		);
		expect(decl(rule('.stage-clock')?.body ?? '', 'font-weight')).toBe('var(--fw-hero)');
	});

	it('draws the glass edge behind the glyph, so the overlapping contours of a variable font never show', () => {
		const rule = (/** @type {string} */ sel) => rulesOf(css).find((r) => r.sel === sel);
		// the glyph itself carries no stroke over its fill ...
		const glyph = rule(".stage-clock[data-clock-style='glass'][data-clock-ground='photo'] .g");
		expect(decl(glyph?.body ?? '', 'background-clip')).toBe('text');
		expect(decl(glyph?.body ?? '', '-webkit-text-stroke')).toBeUndefined();
		// ... its edge is a copy of the character behind it, stroked at twice the edge width ...
		const edge = rule(
			".stage-clock[data-clock-style='glass'][data-clock-ground='photo'] .g:not(.ghost)::before"
		);
		expect(decl(edge?.body ?? '', 'content')).toBe('attr(data-ch)');
		expect(decl(edge?.body ?? '', 'z-index')).toBe('-1');
		expect(decl(edge?.body ?? '', '-webkit-text-stroke')).toBe(
			'calc(2 * var(--clock-edge-w)) var(--clock-glass-edge)'
		);
		// ... which needs the character on the glyph
		expect(read('src/lib/components/ClockDigits.svelte')).toContain('data-ch={c.ch}');
	});

	it("gives each glass digit's paint box room for ink past its advance, and takes the room back so nothing moves", () => {
		// background-clip: text paints only inside the border box, and the box is the advance less the tightest tracking.
		// Nunito's 4 passes it by 0.0193em at 800 (2.9px at 150px, measured in Chrome with measureText; every other
		// glyph the clock sets fits), so its crossbar's fill ended in a cut while the edge went on round it.
		const OVERSHOOT_OF_THE_4 = 0.0193;
		const room = token('--clock-glass-room') ?? '';
		expect(room).toMatch(/^[\d.]+em$/);
		expect(parseFloat(room)).toBeGreaterThanOrEqual(2 * OVERSHOOT_OF_THE_4 - 0.001);
		// the room is on the glass glyph (the ghost too, which is the same rule) and an equal negative margin takes it back
		const glyph = rulesOf(css).find(
			(r) => r.sel === ".stage-clock[data-clock-style='glass'][data-clock-ground='photo'] .g"
		);
		expect(decl(glyph?.body ?? '', 'padding-inline-end')).toBe('var(--clock-glass-room)');
		expect(decl(glyph?.body ?? '', 'margin-inline-end')).toBe('calc(-1 * var(--clock-glass-room))');
		// and only the glass look has it: the solid and plate digits are painted as text and need none
		for (const r of rulesOf(css))
			if (!r.sel.includes("'glass'"))
				expect(decl(r.body, 'padding-inline-end'), r.sel).not.toBe('var(--clock-glass-room)');
	});

	it('draws no rim on a rolling or leaving glyph (the overlapping contours would show as seams), and fades it in when the glyph settles', () => {
		const rule = (/** @type {string} */ sel) =>
			rulesOf(css).find((r) => r.sel.replace(/\s+/g, ' ') === sel);
		// the outgoing copy has no text of its own: it is its ::before
		expect(decl(rule('.stage-clock .g.ghost::before')?.body ?? '', 'content')).toBe(
			'attr(data-ch)'
		);
		// (the glass look is for a photo only now: the flat ground's numerals are plain ink and have no rim at all)
		for (const ground of ['photo']) {
			const base = `.stage-clock[data-clock-style='glass'][data-clock-ground='${ground}']`;
			// settled: the rim copy behind the glyph is there, and it comes in over --clock-rim-ms
			const rim = rule(`${base} .g:not(.ghost)::before`);
			expect(decl(rim?.body ?? '', 'opacity'), ground).toBe('1');
			expect(decl(rim?.body ?? '', 'transition'), ground).toBe(
				'opacity var(--clock-rim-ms) var(--ease)'
			);
			// rolling, or fading in under reduced motion (the cross-fade is an opacity animation, which makes the glyph a
			// stacking context just as will-change does, and the copy would paint over the glyph's own fill): the copy is
			// transparent (not display: none, which cannot be faded from) and takes no transition
			const held = `${base} .glyph:is([data-rolling], [data-fading]) .g:not(.ghost)::before`;
			const rolling = rule(held);
			expect(rolling, ground).toBeDefined();
			expect(decl(rolling?.body ?? '', 'opacity'), ground).toBe('0');
			expect(decl(rolling?.body ?? '', 'transition'), ground).toBe('none');
			expect(decl(rolling?.body ?? '', 'display'), ground).toBeUndefined();
			// and the leaving digit (.ghost) is never matched by it: it is drawn by its own ::before
			expect(held).toContain(':not(.ghost)');
		}
		// the script marks a slot data-fading when reduced motion cross-fades it (nothing rolls, so it is not data-rolling),
		// and takes both marks off at the end; without that the hold above would never apply to a reduced-motion change
		const roll = read('src/lib/clock-roll.js');
		expect(roll).toContain("el.setAttribute(reduced ? 'data-fading' : 'data-rolling', '')");
		expect(roll).toMatch(
			/removeAttribute\('data-rolling'\);\s*s\.removeAttribute\('data-fading'\)/
		);
		// no rule strokes the glyph itself: a text stroke is on the rim copies only, so the ghost and the rolling glyph,
		// which used to carry a direct one, show no seams (measured frozen at 60, 120, 200 and 300ms: scripts/clock-smoke.mjs)
		const stroked = rulesOf(css).filter((r) => decl(r.body, '-webkit-text-stroke') !== undefined);
		// (the flat ground has none: its numerals are plain ink, so nothing there is stroked)
		expect(stroked.map((r) => r.sel.replace(/\s+/g, ' ')).sort()).toEqual([
			".stage-clock[data-clock-style='glass'][data-clock-ground='photo'] .g:not(.ghost)::before"
		]);
		// the fade is a token of its own, 120ms, and the reduced-motion rule takes every transition off (so it just appears)
		expect(token('--clock-rim-ms')).toBe('120ms');
		const reduced = rulesOf(css).find(
			(r) => r.sel.includes('*::before') && decl(r.body, 'transition')?.startsWith('none')
		);
		expect(
			reduced,
			'a reduced-motion rule that takes every transition off, pseudo-elements too'
		).toBeDefined();
	});

	it('never slants a face: no italic anywhere, and the browser may not fake one', () => {
		expect(
			rulesOf(css).find((r) => r.sel === 'body' && decl(r.body, 'font-synthesis') === 'none')
		).toBeDefined();
		for (const s of sheets)
			expect(noComments(s.css), s.file).not.toMatch(/font-style\s*:\s*(italic|oblique)/);
	});
});

describe('every stylesheet', () => {
	it('spells a font family only through the tokens (apart from the two @font-face names)', () => {
		for (const s of sheets)
			for (const r of rulesOf(s.css)) {
				const v = decl(r.body, 'font-family');
				if (v === undefined || r.sel === '@font-face') continue;
				expect(v, `${s.file}: ${r.sel}`).toMatch(
					/^(var\(--font-(body|display|numeric|mono|rounded)\)|inherit)$/
				);
			}
	});

	it('sets every font-weight from a --fw token (the two @font-face ranges aside)', () => {
		for (const s of sheets)
			for (const r of rulesOf(s.css)) {
				const v = decl(r.body, 'font-weight');
				if (v === undefined || r.sel === '@font-face') continue;
				expect(v, `${s.file}: ${r.sel}`).toMatch(
					/^(var\(--fw-(read|small|tap|caps|title|hero|clock-glass)\)|inherit)$/
				);
			}
	});

	it('puts every tabular-nums rule on Nunito (Quicksand has no tabular figures to give)', () => {
		let seen = 0;
		for (const s of sheets)
			for (const r of rulesOf(s.css)) {
				if (decl(r.body, 'font-variant-numeric') !== 'tabular-nums') continue;
				seen++;
				expect(decl(r.body, 'font-family'), `${s.file}: ${r.sel}`).toMatch(
					/^var\(--font-(numeric|display)\)$/
				);
			}
		expect(seen).toBeGreaterThan(10); // the rule is looking at the stylesheets it thinks it is
	});

	it('sets the Home countdown, the day rail times, the week strip and the calendar numbers in the figure face', () => {
		/** Some rule of the file whose selector list includes `sel`. */
		const ruleFor = (/** @type {string} */ file, /** @type {string} */ sel) =>
			rulesOf(sheets.find((s) => s.file === file)?.css ?? '').filter((r) =>
				r.sel.split(',').some((x) => x.trim().replace(/\s+/g, ' ') === sel)
			);
		for (const [file, sel] of [
			['src/app.css', '.stage-clock'],
			['src/app.css', '.rail-sub'],
			['src/lib/components/DayRail.svelte', '.rail-row .t'],
			['src/lib/components/WeekStrip.svelte', '.wk-cell .d'],
			['src/lib/components/Stage.svelte', '.stage-ends'],
			['src/lib/components/Stage.svelte', '.stage-meta'],
			['src/lib/components/Facts.svelte', '.w'],
			// the figures a font scan (CSS.getPlatformFontsForNode over Home, the Calendar, Settings, the dialogs and /admin)
			// found in Quicksand: a block label that is a code or a count, a label that changes in place, an inline figure
			['src/lib/components/WeekStrip.svelte', '.wk-cell .t'],
			['src/lib/components/ComingUp.svelte', '.d'],
			['src/app.css', '.digits'],
			['src/routes/calendar/+page.svelte', '.clabel'],
			['src/routes/calendar/+page.svelte', '.dnum'],
			['src/routes/calendar/+page.svelte', '.evcount'],
			['src/routes/calendar/+page.svelte', '.dd-ends'],
			['src/lib/components/admin/ColumnChart.svelte', '.tick'],
			['src/lib/components/admin/ColumnChart.svelte', '.val']
		]) {
			const faces = ruleFor(file, sel).map((r) => decl(r.body, 'font-family'));
			expect(faces.length, `${file}: ${sel}`).toBeGreaterThan(0);
			expect(
				faces.some((f) => /^var\(--font-(numeric|display)\)$/.test(f ?? '')),
				`${file}: ${sel}`
			).toBe(true);
		}
	});
});

describe('the figures found in Quicksand are set in the figure face now', () => {
	it('keeps a figure set inline in a label in the figure face: .digits is the numeric family with tabular figures', () => {
		const r = rulesOf(css).find((x) => x.sel === '.digits');
		expect(decl(r?.body ?? '', 'font-family')).toBe('var(--font-numeric)');
		expect(decl(r?.body ?? '', 'font-variant-numeric')).toBe('tabular-nums');
	});
	it('sets the count in "Show all N events" in it, and the button text around it stays in the text face', () => {
		const cal = read('src/routes/calendar/+page.svelte');
		expect(cal).toContain('Show all <span class="digits">{events.length}</span> events');
		expect(cal).toContain('Show fewer');
	});
	it('sets a fact value that is a time or a date in it: the Facts card puts the figure class on the value cell that the model flags', () => {
		const facts = read('src/lib/components/Facts.svelte');
		expect(facts).toContain('class:digits={c.num}');
		// which cells are flagged is facts() itself: src/lib/schedule/countdown.spec.js ("the Facts card")
	});
	it("sets the app-version names in the admin's meter list (figures that line up) in it, and class and teacher names not", () => {
		const meters = read('src/lib/components/admin/MeterRows.svelte');
		expect(meters).toContain('class:digits={numeric}');
		const admin = read('src/routes/admin/+page.svelte');
		const versions = /<MeterRows\s+numeric\s+rows=\{ver\.rows/.test(admin);
		expect(versions).toBe(true);
		expect((admin.match(/<MeterRows\b/g) ?? []).length).toBe(3);
		expect((admin.match(/<MeterRows\s+numeric/g) ?? []).length).toBe(1);
	});
	it('keeps the Coming up label baseline-aligned in a row the height it was (the figure face needs its line height trimmed)', () => {
		const rule = rulesOf(
			read('src/lib/components/ComingUp.svelte')
				.replace(/^[\s\S]*<style>/, '')
				.replace(/<\/style>[\s\S]*$/, '')
		).find((r) => r.sel === '.d');
		expect(decl(rule?.body ?? '', 'line-height')).toBe(
			'calc(var(--leading-caps) * 1em - var(--figure-trim-2xs))'
		);
		expect(css).toMatch(/--figure-trim-2xs:\s*2\.01px/);
	});
});

describe('the Settings credit', () => {
	const settings = read('src/routes/settings/+page.svelte');

	it('names the fonts and their licence beside the icons credit', () => {
		// the icons line is the design system's own, with its licence a link (CC BY asks for one): see chrome.spec.js
		expect(settings).toMatch(/Icons: Solar Icon Set,\s*<a[^>]*>CC BY 4\.0<\/a\s*>, modified/);
		expect(settings).toContain('Fonts: Quicksand and Nunito,');
		expect(settings).toContain('SIL Open Font License 1.1');
	});

	it('links the licence name to the copy of the licence served with the site', () => {
		// a plain same-origin anchor on the file in static/ (asset() is how SvelteKit spells a static file's URL)
		expect(settings).toContain("import { asset } from '$app/paths';");
		const a = /<a\s+([^>]*)>\s*SIL Open Font License 1\.1\s*<\/a/.exec(settings);
		expect(a, 'the licence name is the text of a link').not.toBeNull();
		expect(a?.[1]).toContain("href={asset('licenses/OFL.txt')}");
		expect(a?.[1]).toContain('rel="noopener"'); // it opens in a new tab, so the app stays where it is
		expect(statSync(path.join(root, 'static/licenses/OFL.txt')).size).toBeGreaterThan(1000);
	});

	it('sets that link in ink and keeps its name on one line (the blue link is 2.8:1 on a glass plate over a dark photo)', () => {
		const footer = sheets
			.find((x) => x.file === 'src/routes/settings/+page.svelte')
			?.css.split('}')
			.map((b) => b + '}')
			.find((b) => /\.footer a\s*\{/.test(b));
		expect(decl(footer?.split('{')[1] ?? '', 'color')).toBe('var(--text-primary)');
		expect(decl(footer?.split('{')[1] ?? '', 'white-space')).toBe('nowrap');
	});
});

describe('text at phone widths (Quicksand and Nunito are wider than the face the labels were fitted to)', () => {
	/** The rules of one stylesheet (a component's <style>, or app.css) whose selector list has `sel`. */
	const rulesFor = (/** @type {string} */ file, /** @type {string} */ sel) =>
		rulesOf(sheets.find((s) => s.file === file)?.css ?? '').filter((r) =>
			r.sel.split(',').some((x) => x.trim().replace(/\s+/g, ' ') === sel)
		);
	const value = (
		/** @type {string} */ file,
		/** @type {string} */ sel,
		/** @type {string} */ prop
	) =>
		rulesFor(file, sel)
			.map((r) => decl(r.body, prop))
			.find((v) => v !== undefined);

	it('balances the short labels that wrap, so none ends on a lone word', () => {
		for (const [file, sel] of [
			['src/lib/components/Stage.svelte', '.stage-eyebrow > span:first-child'],
			['src/lib/components/Facts.svelte', '.w'],
			['src/routes/settings/+page.svelte', '.lbl'],
			['src/routes/settings/+page.svelte', '.footer'],
			['src/routes/calendar/+page.svelte', '.cal-status'],
			['src/lib/components/LogModal.svelte', '.log-title']
		])
			expect(value(file, sel, 'text-wrap'), `${file}: ${sel}`).toBe('balance');
	});

	it('breaks the facts\u2019 second lines between their parts only (keepParts), and the eyebrow never before its middot', () => {
		const facts = read('src/lib/components/Facts.svelte');
		expect(facts).toContain("import { keepParts } from '#lib/wrap.js';");
		expect(facts).toContain('{keepParts(c.w)}');
		expect(facts).not.toMatch(/\{c\.w\}/); // the raw string is not what is shown
		// a part wider than its cell may break inside itself rather than run out of the card
		expect(value('src/lib/components/Facts.svelte', '.w', 'overflow-wrap')).toBe('break-word');
		expect(read('src/lib/components/Stage.svelte')).toContain('{greeting(M.p.hour)}&nbsp;&middot;');
	});

	it('sets a paragraph (the briefing) with text-wrap: pretty, so its last line is never a stub', () => {
		expect(value('src/lib/components/AIPanel.svelte', '.brief-text', 'text-wrap')).toBe('pretty');
	});

	it('shows an update-log title in up to two lines and then an ellipsis, not one line cut short', () => {
		const f = 'src/lib/components/LogModal.svelte';
		expect(value(f, '.log-title', 'display')).toBe('-webkit-box');
		expect(value(f, '.log-title', '-webkit-line-clamp')).toBe('2');
		expect(value(f, '.log-title', 'line-clamp')).toBe('2');
		expect(value(f, '.log-title', 'overflow')).toBe('hidden');
		expect(value(f, '.log-title', 'white-space')).toBeUndefined(); // it used to be nowrap
		expect(value(f, '.log-title', 'text-overflow')).toBeUndefined();
	});

	it('gives the percent column of a split figure room for "100%" (three digits and a percent sign), in every row', () => {
		// "100%" at the tap weight is 35px against the 31px of a 4ch track at 13px; 5ch is 39px
		const f = 'src/lib/components/admin/SplitFigure.svelte';
		for (const sel of ['.rows li', '.rows li.sum'])
			expect(value(f, sel, 'grid-template-columns'), sel).toMatch(/ 5ch$/);
		expect(noComments(sheets.find((x) => x.file === f)?.css ?? '')).not.toMatch(/\b4ch\b/);
	});

	it('never lets a week-strip label run out of its column: wider columns where a word needs them, a hyphen where they cannot', () => {
		const file = 'src/lib/components/WeekStrip.svelte';
		const css = sheets.find((s) => s.file === file)?.css ?? '';
		// from 360px the glass card's columns are never narrower than their widest word (and the rest share what is left)
		expect(css).toMatch(
			/@media \(min-width: 360px\)\s*\{\s*:global\(\.glass\) \.wk-strip\s*\{[^}]*grid-template-columns:\s*repeat\(5, minmax\(min-content, 1fr\)\)/
		);
		// below it a word wider than its equal column breaks inside it
		expect(css).toMatch(
			/@media \(max-width: 359px\)\s*\{\s*:global\(\.glass\) \.wk-cell \.t\s*\{[^}]*hyphens:\s*auto;[^}]*overflow-wrap:\s*break-word/
		);
		// and the equal columns it started from are still the base
		expect(value(file, '.wk-strip', 'grid-template-columns')).toBe('repeat(5, minmax(0, 1fr))');
	});

	it('keeps the weights the design system gives these two faces: 400 to read, 500 to small, 600 to tap', () => {
		// The design system's weight map for Quicksand and Nunito is 400 / 500 / 600 / 700 / 600 / 300 (read, small, tap, caps,
		// title, hero). Body copy, the briefing and the Ask field stay at 400: it is the design system's own weight for
		// paragraphs, and only text of 13px and under was lifted to 500 (its ink loss is what that step answers).
		expect(Number(token('--fw-read'))).toBe(400);
		expect(Number(token('--fw-small'))).toBe(500);
		expect(Number(token('--fw-tap'))).toBe(600);
	});
});

describe('the server preloads both fonts', () => {
	it('lets SvelteKit write a <link rel="preload" as="font"> for each, as well as the scripts and styles', () => {
		/** @type {any} */ let opts;
		handle({
			event: /** @type {any} */ ({}),
			resolve: /** @type {any} */ (
				(/** @type {any} */ _e, /** @type {any} */ o) => ((opts = o), new Response(''))
			)
		});
		const wants = (/** @type {string} */ type) => opts.preload({ type, path: '/x', filename: 'x' });
		expect(wants('font')).toBe(true);
		expect(wants('js')).toBe(true);
		expect(wants('css')).toBe(true);
		expect(wants('asset')).toBe(false);
	});
});

describe('the service worker keeps the fonts for offline use', () => {
	const src = read('static/serviceWorker.js');
	const ORIGIN = 'https://spartan.test';

	/**
	 * Run the worker's install step in a sandbox, against a fake site. `site` maps a path to its text (a path that is
	 * not there is a 404, which makes a fetch reject like addAll does).
	 * @param {Record<string, string>} site
	 */
	async function install(site) {
		/** @type {Record<string, (e: any) => void>} */
		const on = {};
		/** @type {Map<string, string>} */
		const cached = new Map();
		const key = (/** @type {string} */ u) => new URL(u, ORIGIN).href;
		const fetchText = async (/** @type {string} */ u) => {
			const p = new URL(u, ORIGIN).pathname;
			if (!(p in site)) throw new TypeError('404 ' + p);
			return site[p];
		};
		const cache = {
			add: async (/** @type {string} */ u) => void cached.set(key(u), await fetchText(u)),
			addAll: async (/** @type {string[]} */ us) => {
				const got = await Promise.all(us.map(async (u) => [key(u), await fetchText(u)]));
				for (const [k, v] of got) cached.set(k, v);
			},
			match: async (/** @type {string} */ u) => {
				const t = cached.get(key(u));
				return t === undefined ? undefined : { text: async () => t };
			}
		};
		const self = {
			addEventListener: (/** @type {string} */ n, /** @type {any} */ f) => (on[n] = f),
			skipWaiting() {},
			clients: { claim() {} }
		};
		runInNewContext(src, {
			self,
			location: new URL(ORIGIN),
			URL,
			Set,
			Promise,
			Response,
			caches: {
				open: async () => cache,
				keys: async () => [],
				delete: async () => true,
				match: async () => undefined
			}
		});
		/** @type {Promise<unknown>[]} */
		const waits = [];
		on.install({ waitUntil: (/** @type {Promise<unknown>} */ p) => waits.push(p) });
		await Promise.all(waits);
		return [...cached.keys()].map((k) => new URL(k).pathname);
	}

	const base = {
		'/manifest.json': '{}',
		'/icon.svg': '',
		'/icon-mask.svg': '',
		'/_app/immutable/entry/start.A1.js': '',
		'/_app/immutable/assets/0.C1.css':
			'@font-face{font-family:Quicksand;src:url(./quicksand-var.Q1.woff2)format("woff2")}@font-face{font-family:Nunito;src:url("./nunito-var.N1.woff2")format("woff2")}',
		'/_app/immutable/assets/quicksand-var.Q1.woff2': 'q',
		'/_app/immutable/assets/nunito-var.N1.woff2': 'n'
	};
	const page = (/** @type {string} */ extra) =>
		`<link href="./_app/immutable/entry/start.A1.js" rel="modulepreload">${extra}<link href="./_app/immutable/assets/0.C1.css" rel="stylesheet">`;
	const preloads =
		'<link href="./_app/immutable/assets/quicksand-var.Q1.woff2" rel="preload" as="font" type="font/woff2" crossorigin><link href="./_app/immutable/assets/nunito-var.N1.woff2" rel="preload" as="font" type="font/woff2" crossorigin>';
	const FONTS = [
		'/_app/immutable/assets/quicksand-var.Q1.woff2',
		'/_app/immutable/assets/nunito-var.N1.woff2'
	];

	it("keeps the error page's node too, so the app opens offline straight after it is installed", async () => {
		// the pages modulepreload nodes 0, 2, 4 and 5; the entry file lists every node, node 1 (the error page) among them
		const nodes = (/** @type {string} */ n) => '/_app/immutable/nodes/' + n + '.js';
		const entry =
			'const nodes=[()=>import("../nodes/0.A0.js"),()=>import("../nodes/1.B1.js"),()=>import("../nodes/2.C2.js")];';
		const files = await install({
			...base,
			'/_app/immutable/entry/app.E1.js': entry,
			[nodes('0.A0')]: '',
			[nodes('1.B1')]: '',
			[nodes('2.C2')]: '',
			'/': page(preloads + '<link href="./_app/immutable/entry/app.E1.js" rel="modulepreload">'),
			'/calendar': page(''),
			'/settings': page('')
		});
		expect(files).toContain(nodes('1.B1'));
		// only the error page's node: the other nodes are the pages' own (preloaded), and one is the owner's dashboard
		expect(files).not.toContain(nodes('0.A0'));
		expect(files).not.toContain(nodes('2.C2'));
	});

	it('still installs when a node the entry file names cannot be fetched', async () => {
		const files = await install({
			...base,
			'/_app/immutable/entry/app.E1.js': 'import("../nodes/1.B1.js")',
			'/': page(preloads + '<link href="./_app/immutable/entry/app.E1.js" rel="modulepreload">'),
			'/calendar': page(''),
			'/settings': page('')
		});
		expect(files).toContain('/_app/immutable/entry/app.E1.js');
		expect(files).not.toContain('/_app/immutable/nodes/1.B1.js');
	});

	it('has a cache name newer than the one that shipped without the error node', () => {
		const v = Number(/const CACHE = 'spartan-go-v(\d+)'/.exec(src)?.[1]);
		expect(v).toBeGreaterThanOrEqual(6);
	});

	it('caches the fonts the pages preload', async () => {
		const files = await install({
			...base,
			'/': page(preloads),
			'/calendar': page(preloads),
			'/settings': page(preloads)
		});
		for (const f of FONTS) expect(files).toContain(f);
		expect(files).toContain('/_app/immutable/assets/0.C1.css');
	});

	it('caches them from the stylesheet alone, when the pages say nothing about them', async () => {
		const files = await install({
			...base,
			'/': page(''),
			'/calendar': page(''),
			'/settings': page('')
		});
		for (const f of FONTS) expect(files).toContain(f);
	});

	it('still keeps the scripts and styles when a font cannot be fetched', async () => {
		/** @type {Record<string, string>} */
		const broken = { ...base };
		delete broken['/_app/immutable/assets/nunito-var.N1.woff2']; // 404: the font cannot be fetched
		const files = await install({
			...broken,
			'/': page(preloads),
			'/calendar': page(preloads),
			'/settings': page(preloads)
		});
		expect(files).toContain('/_app/immutable/entry/start.A1.js');
		expect(files).toContain('/_app/immutable/assets/0.C1.css');
		expect(files).toContain('/_app/immutable/assets/quicksand-var.Q1.woff2');
		expect(files).not.toContain('/_app/immutable/assets/nunito-var.N1.woff2');
	});
});

describe('fontsEpoch', () => {
	afterEach(() => vi.unstubAllGlobals());

	it('goes up when the page says a font has finished loading, so the clock measures its digits again', async () => {
		vi.resetModules();
		const fonts = Object.assign(new EventTarget(), { ready: Promise.resolve() });
		vi.stubGlobal('document', { fonts });
		const { fontsEpoch } = await import('./state/fonts.svelte.js');
		await Promise.resolve(); // `ready` has settled
		const first = fontsEpoch();
		expect(first).toBeGreaterThanOrEqual(1);
		fonts.dispatchEvent(new Event('loadingdone'));
		expect(fontsEpoch()).toBe(first + 1);
	});

	it('does nothing, and does not throw, where there is no document.fonts', async () => {
		vi.resetModules();
		vi.stubGlobal('document', {});
		const { fontsEpoch } = await import('./state/fonts.svelte.js');
		expect(fontsEpoch()).toBe(0);
	});
});
