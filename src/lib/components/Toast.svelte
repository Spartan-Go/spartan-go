<script>
	import Icon from './Icon.svelte';
	import { ICON_SM } from '#lib/icons.js';
	import { toast, pauseToast, resumeToast } from '#lib/toast.svelte.js';
</script>

<!-- Standard preset, Regular material. The live region is in the DOM from the first render
     and `hidden` toggles, so the text change is what a screen reader announces. The pointer
     and focus handlers only pause the timer; the toast holds no control, so there is nothing
     to operate. -->
<div
	class="toast glass"
	role={toast.alert ? 'alert' : 'status'}
	aria-live={toast.alert ? 'assertive' : 'polite'}
	hidden={!toast.open}
	data-leaving={toast.leaving ? '' : undefined}
	onpointerenter={() => pauseToast('hover')}
	onpointerleave={() => resumeToast('hover')}
	onfocusin={() => pauseToast('focus')}
	onfocusout={(e) =>
		!e.currentTarget.contains(/** @type {Node | null} */ (e.relatedTarget)) && resumeToast('focus')}
>
	{#if toast.icon}<span class="toast-ic"><Icon name={toast.icon} size={ICON_SM} /></span>{/if}
	<span class="toast-text">{toast.text}</span>
</div>
