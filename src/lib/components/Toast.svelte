<script>
	import Icon from './Icon.svelte';
	import { ICON_SM } from '#lib/ui/icons.js';
	import { toast, pauseToast, resumeToast, presentToast } from '#lib/ui/toast.svelte.js';

	/** @type {HTMLDivElement | undefined} */
	let capsule = $state();

	// Show the capsule in the top layer after any dialog that is open, and take it out again when it leaves. Reading
	// `seq` re-runs this for a message that replaces another, which puts it back on top of a dialog opened since.
	$effect(() => {
		void toast.seq;
		presentToast(capsule, toast.open);
	});
</script>

<!-- glass/toast Code: the live region is the container, and it is ALWAYS in the page (a region that appears already
     filled is not reliably announced), with the capsule shown and hidden inside it. One pattern for every message: role
     "status", polite, atomic. An error is the warning glyph and its words, never a louder role. Regular material
     (data-material), a popover so it sits above an open dialog (app.css, TOAST). The pointer and focus handlers only
     pause the timer; the toast holds no control, so there is nothing to operate. -->
<div class="toast-host" role="status" aria-live="polite" aria-atomic="true">
	<!-- The handlers only pause the timer; there is no control here, so no role is wanted (the host above is the status). -->
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div
		bind:this={capsule}
		class="toast glass"
		data-material="regular"
		popover="manual"
		hidden={!toast.open}
		data-leaving={toast.leaving ? '' : undefined}
		onpointerenter={() => pauseToast('hover')}
		onpointerleave={() => resumeToast('hover')}
		onfocusin={() => pauseToast('focus')}
		onfocusout={(e) =>
			!e.currentTarget.contains(/** @type {Node | null} */ (e.relatedTarget)) &&
			resumeToast('focus')}
	>
		{#if toast.icon}<span class="toast-ic"><Icon name={toast.icon} size={ICON_SM} /></span>{/if}
		<span class="toast-text">{toast.text}</span>
	</div>
</div>
