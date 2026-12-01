<script>
	import Icon from './Icon.svelte';
	import { ICON_SM, ICON_TOOLBAR } from '#lib/ui/icons.js';
	import { ui } from '#lib/state/ui.svelte.js';
	import { fmtDate } from '#lib/schedule/time.js';

	const ev = $derived(ui.event);
	const isUrl = (/** @type {string|undefined} */ s) => /^https?:\/\//i.test(s || '');
	const close = () => (ui.event = null);

	/** @type {HTMLDialogElement | undefined} */
	let dlg = $state();
	// ui.event still opens and closes it. showModal() adds the scrim, the focus
	// trap and Escape, and close() puts focus back on whatever opened it.
	$effect(() => {
		if (!dlg) return;
		if (ev && !dlg.open) dlg.showModal();
		else if (!ev && dlg.open) dlg.close();
	});
</script>

<!-- The dialog has no padding, so a click on the dialog itself is a click on the
     scrim. No key handler needed: Escape closes a modal dialog natively, and
     Svelte counts <dialog> as interactive, so no a11y ignore is needed either. -->
<dialog
	bind:this={dlg}
	class="modal glass"
	aria-labelledby="ev-title"
	aria-describedby="ev-when"
	onclose={close}
	onclick={(e) => e.target === e.currentTarget && close()}
>
	{#if ev}
		<div class="modal-body">
			<button
				class="btn btn--icon modal-close"
				data-glass-interact
				aria-label="Close"
				title="Close"
				onclick={close}><Icon name="close" size={ICON_TOOLBAR} /></button
			>
			<div class="modal-date" id="ev-when">
				{fmtDate(ev.y, ev.m, ev.d, { weekday: 'long', month: 'long', day: 'numeric' })}{ev.time
					? ' · ' + ev.time
					: ''}
			</div>
			<h2 class="modal-title" id="ev-title">{ev.t}</h2>
			{#if ev.loc}
				<div class="modal-row">
					{#if isUrl(ev.loc)}
						<!-- External links: resolve() is for this app's own routes. -->
						<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
						<a class="link" href={ev.loc} target="_blank" rel="noopener">Online link</a>
					{:else}<Icon name="pin" size={ICON_SM} /> {ev.loc}{/if}
				</div>
			{/if}
			{#if ev.url && isUrl(ev.url)}
				<div class="modal-row">
					<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
					<a class="link" href={ev.url} target="_blank" rel="noopener">View on school calendar</a>
				</div>
			{/if}
			<div class="modal-actions">
				<button class="btn" data-glass-interact onclick={close}><span>Done</span></button>
			</div>
		</div>
	{/if}
</dialog>
