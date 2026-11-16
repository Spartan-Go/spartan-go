/**
 * Reading a design token back into script, safely.
 *
 * `getComputedStyle(el).getPropertyValue('--token')` gives the token's TEXT as the stylesheet spells it, and the
 * production build respells it: the CSS minifier turns `rgba(245, 245, 247, 0.14)` into `#f5f5f724` and `780ms`
 * into `.78s`, and a parser written against the source text (rgba(...), parseFloat of a duration) then fails
 * only in production: every clock took the plate and every roll lasted under a millisecond, and the dev server
 * (where it was tested) never showed it. So script never trusts a token's text:
 *
 *   - a colour or a length is resolved by the browser: `computedTokens` puts it in a throwaway probe element
 *     (`color: var(--token)`) and reads the COMPUTED value back, which is always rgb()/rgba() (or color(srgb ...))
 *     for a colour and px for a length, whatever the token was written as;
 *   - and the parsers below accept every spelling a minifier or a browser can produce, so a text that does come
 *     through (a duration, which has no computed form that is immune to the reduced-motion `transition: none`
 *     rule) still reads right: `parseColor('#00000061')`, `parseDuration('.78s')`.
 *
 * Pure parsers first (tested in tokens.spec.js), the one DOM helper last.
 */

/** @typedef {{ r: number, g: number, b: number, a: number }} Rgba */

/** @param {number} n 0..255 or 0..1 as the notation says @param {number} scale */
const clamp = (n, scale) => Math.min(scale, Math.max(0, n));

/**
 * A CSS colour as { r, g, b } in 0..255 and a in 0..1, or null when it is not one this can read. Reads the
 * notations a browser reports for a computed colour (rgb(), rgba(), the space and slash form, `color(srgb ...)`)
 * and the ones a minifier writes (#rgb, #rgba, #rrggbb, #rrggbbaa). Not `transparent`, named colours or
 * wide-gamut spaces: null, so the caller falls back to the safe look instead of guessing.
 * @param {string | null | undefined} s
 * @returns {Rgba | null}
 */
export function parseColor(s) {
	const t = (s ?? '').trim();
	const hex = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(t);
	if (hex) {
		let h = hex[1];
		if (h.length <= 4) h = [...h].map((c) => c + c).join('');
		const v = (/** @type {number} */ i) => parseInt(h.slice(i, i + 2), 16);
		return { r: v(0), g: v(2), b: v(4), a: h.length === 8 ? v(6) / 255 : 1 };
	}
	const fn = /^rgba?\(\s*([^)]*)\)$/i.exec(t);
	const srgb = /^color\(\s*srgb\s+([^)]*)\)$/i.exec(t);
	const body = fn ? fn[1] : srgb ? srgb[1] : null;
	if (body === null) return null;
	const parts = body.split(/[\s,/]+/).filter(Boolean);
	if (parts.length < 3 || parts.length > 4) return null;
	/** @param {string} p @param {number} full what 100% / 1 means for this channel */
	const num = (p, full) => {
		const v = parseFloat(p);
		if (!Number.isFinite(v)) return NaN;
		return p.endsWith('%') ? (v / 100) * full : v;
	};
	const scale = srgb ? 1 : 255; // channels are 0..1 in color(srgb ...), 0..255 in rgb()
	const rgb = parts.slice(0, 3).map((p) => num(p, scale));
	const a = parts.length === 4 ? num(parts[3], 1) : 1;
	if (rgb.some((v) => Number.isNaN(v)) || Number.isNaN(a)) return null;
	const k = srgb ? 255 : 1;
	return {
		r: clamp(rgb[0], scale) * k,
		g: clamp(rgb[1], scale) * k,
		b: clamp(rgb[2], scale) * k,
		a: clamp(a, 1)
	};
}

/**
 * A CSS time ("780ms", ".78s", "0.78s", "1e3ms") in milliseconds, or null when it is not a time.
 * @param {string | null | undefined} s
 * @returns {number | null}
 */
export function parseDuration(s) {
	const m = /^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)(ms|s)$/i.exec((s ?? '').trim());
	if (!m) return null;
	const v = parseFloat(m[1]) * (m[2].toLowerCase() === 's' ? 1000 : 1);
	return Number.isFinite(v) ? v : null;
}

/** A computed length ("24px") as a number, or null. @param {string | null | undefined} s @returns {number | null} */
export function parsePx(s) {
	const m = /^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)px$/i.exec((s ?? '').trim());
	return m ? parseFloat(m[1]) : null;
}

/**
 * Resolve tokens through the browser: for each entry a throwaway, hidden probe element is given
 * `prop: var(token)` and its COMPUTED value is read back (so a colour is always rgb()/rgba() and a length is
 * always px, however the stylesheet spelled the token and however the minifier respelled it). The probes live
 * in `host` (so the theme and any local override apply) for one style recalculation and are gone again.
 *
 * `prop` must be a property whose computed value is the thing wanted: `color` for a colour, `padding-left` for
 * a length. A token that is not defined gives '' (the property is invalid at computed-value time and falls
 * back to its initial value, which this reports as the empty string rather than as the initial colour).
 *
 * @template {string} K
 * @param {Element} host
 * @param {Record<K, [prop: string, token: string]>} want
 * @returns {Record<K, string>}
 */
export function computedTokens(host, want) {
	const keys = /** @type {K[]} */ (Object.keys(want));
	const probes = keys.map((k) => {
		const [prop, token] = want[k];
		const el = document.createElement('span');
		el.setAttribute('aria-hidden', 'true');
		// Out of the flow and never painted, so it can never move or add anything to the page.
		el.style.cssText = `position:absolute;width:0;height:0;overflow:hidden;visibility:hidden;pointer-events:none;${prop}:var(${token})`;
		host.appendChild(el);
		return el;
	});
	const out = /** @type {Record<K, string>} */ ({});
	probes.forEach((el, i) => {
		const [prop, token] = want[keys[i]];
		out[keys[i]] = getComputedStyle(host).getPropertyValue(token).trim()
			? getComputedStyle(el).getPropertyValue(prop).trim()
			: '';
	});
	for (const el of probes) el.remove();
	return out;
}
