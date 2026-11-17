/**
 * The one server hook: put the two font files in the head of every page.
 *
 * Spartan Go is prerendered and boots from script, so the first text appears a moment after the stylesheet. Fonts
 * are only fetched once the stylesheet has been read and some text needs them, which is later than the first
 * paint and shows as a late swap (a title that jumps when Nunito arrives). SvelteKit knows the hashed font files
 * Vite built from the @font-face rules in src/app.css and can preload them, but only the scripts and stylesheets
 * by default: this turns the fonts on too (`<link rel="preload" as="font" type="font/woff2" crossorigin>`, written
 * into each prerendered page at build time). Both faces are on every page (Quicksand sets the text, Nunito the
 * titles and the figures), so both are worth the early request.
 *
 * The same links are how the service worker finds the files (static/serviceWorker.js reads the cached pages).
 *
 * @type {import('@sveltejs/kit/hooks').Handle}
 */
export const handle = ({ event, resolve }) =>
	resolve(event, { preload: ({ type }) => type === 'js' || type === 'css' || type === 'font' });
