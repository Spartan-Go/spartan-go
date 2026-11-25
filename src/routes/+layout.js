// Spartan Go is a client app: it reads localStorage and a live clock, so there
// is nothing useful to render on a server. Pages are prerendered shells that
// hydrate in the browser; the /api routes run in the Cloudflare Pages Worker.
export const ssr = false;
export const prerender = true;
