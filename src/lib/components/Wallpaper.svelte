<script>
	import { wallpaper, rejectWallpaper } from '#lib/state/wallpaper.svelte.js';

	/**
	 * Decode off the main thread, then fade the layer in: the flat ground paints first and nothing shifts.
	 * A value that will not decode (a truncated string) is dropped for the session and the flat ground stays.
	 * @param {HTMLImageElement} img
	 * @param {string} src
	 */
	function reveal(img, src) {
		let live = true;
		img
			.decode()
			.then(() => live && img.parentElement?.setAttribute('data-ready', ''))
			.catch(() => live && rejectWallpaper(src));
		return {
			destroy() {
				live = false;
			}
		};
	}
</script>

<!-- The ground layer: fixed, full viewport, behind everything (z-index -1; the content is 1, the scroll-edge
     bands 90 to 120, the glass 150 and up). The photo is an <img>, so the stored string is only ever an
     image source and never part of any CSS or markup. The wash that follows the theme is app.css (.wallpaper::after). -->
{#if wallpaper.src}
	{#key wallpaper.src}
		<div class="wallpaper" aria-hidden="true">
			<img
				src={wallpaper.src}
				alt=""
				decoding="async"
				draggable="false"
				use:reveal={wallpaper.src}
			/>
		</div>
	{/key}
{/if}
