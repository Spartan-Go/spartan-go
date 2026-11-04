<script>
	import { GLYPHS } from '#lib/icons.js';

	/** @type {{ name: string, size?: number }} */
	let { name, size = 17 } = $props();
</script>

<!-- GLYPHS is this app's own constant icon markup, never user input. -->
<svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
	<!-- eslint-disable-next-line svelte/no-at-html-tags -->
	{@html GLYPHS[name] ?? ''}
</svg>
