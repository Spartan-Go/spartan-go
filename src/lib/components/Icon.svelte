<script>
	import { GLYPHS, ICON_SM } from '#lib/ui/icons.js';

	/** @type {{ name: string, size?: import('#lib/ui/icons.js').IconSize }} */
	let { name, size = ICON_SM } = $props();
</script>

<!-- foundations/icons: a 1em box (sized by the --icon-size-* token the class names), the 24 by 24 glyph drawn at 88% of
     it, the second tone from --icon-tone-secondary. All of it is in app.css (.icon). GLYPHS is this app's own constant
     icon markup, never user input. -->
<span class="icon icon--{size}">
	<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
		<!-- eslint-disable-next-line svelte/no-at-html-tags -->
		{@html GLYPHS[name] ?? ''}
	</svg>
</span>
