<script>
	import Icon from './Icon.svelte';
	import { ICON_TOOLBAR } from '#lib/ui/icons.js';
	import { ui } from '#lib/state/ui.svelte.js';
	import { PRIVACY } from '#lib/stats/privacy.js';

	const close = () => (ui.privacyOpen = false);

	/** @type {HTMLDialogElement | undefined} */
	let dlg = $state();
	/** @type {HTMLButtonElement | undefined} */
	let done = $state();
	/** @type {HTMLDivElement | undefined} */
	let scroller = $state();
	// On a short phone the list scrolls inside the dialog. A scroll area the keyboard cannot reach is a trap, so
	// it joins the tab order only while it actually overflows (the same rule as the What's new card).
	$effect(() => {
		if (!scroller || !ui.privacyOpen) return;
		const sync = () => {
			if (scroller) scroller.tabIndex = scroller.scrollHeight > scroller.clientHeight + 1 ? 0 : -1;
		};
		sync();
		const ro = new ResizeObserver(sync);
		ro.observe(scroller);
		return () => ro.disconnect();
	});
	// ui.privacyOpen still opens and closes it. showModal() adds the scrim, the focus trap and Escape, and
	// close() puts focus back on the button in Settings that opened it.
	$effect(() => {
		if (!dlg) return;
		if (ui.privacyOpen && !dlg.open) {
			dlg.showModal();
			done?.focus();
		} else if (!ui.privacyOpen && dlg.open) dlg.close();
	});
</script>

<!-- "What is shared": the plain-words list from PRIVACY, the same sentences docs/privacy.md holds. Same recipe as
     the other dialogs: Regular glass over the flat scrim, radius 28, copy in --text-primary, one solid primary.
     The dialog has no padding, so a click on the dialog itself is a click on the scrim. -->
<dialog
	bind:this={dlg}
	class="modal glass"
	aria-labelledby="priv-title"
	aria-describedby="priv-lead"
	onclose={close}
	onclick={(e) => e.target === e.currentTarget && close()}
>
	{#if ui.privacyOpen}
		<div class="modal-body priv-body">
			<button
				class="btn btn--icon modal-close"
				data-glass-interact
				aria-label="Close"
				title="Close"
				onclick={close}><Icon name="close" size={ICON_TOOLBAR} /></button
			>
			<div class="modal-date">Privacy</div>
			<h2 class="modal-title" id="priv-title">What is shared</h2>
			<div
				class="priv-scroll"
				bind:this={scroller}
				role="region"
				aria-label="Everything that is shared"
			>
				<p class="priv-lead" id="priv-lead">
					Once a day, this phone adds one tally to a total. This is everything in it.
				</p>
				<p class="priv-p">{PRIVACY.timing}</p>

				<h3 class="priv-h">This phone shares</h3>
				<ul class="priv-list">
					{#each PRIVACY.shared as item (item.name)}
						<li><b>{item.name}.</b> {item.text}</li>
					{/each}
				</ul>

				<h3 class="priv-h">Only if you ask it to</h3>
				<ul class="priv-list">
					<li><b>{PRIVACY.optIn.name}.</b> {PRIVACY.optIn.text}</li>
				</ul>
				<p class="priv-p">{PRIVACY.rules.summary}</p>

				<h3 class="priv-h">Never shared</h3>
				<ul class="priv-list">
					{#each PRIVACY.never as line (line)}
						<li>{line}</li>
					{/each}
				</ul>

				<h3 class="priv-h">{PRIVACY.separate.name}</h3>
				<p class="priv-p">{PRIVACY.separate.text}</p>
			</div>
			<div class="modal-actions priv-actions">
				<button class="btn-primary" bind:this={done} onclick={close}>Done</button>
			</div>
		</div>
	{/if}
</dialog>

<style>
	/* A long list scrolls inside the dialog, so the title and the button never leave a short phone. */
	.priv-body {
		display: flex;
		flex-direction: column;
		max-height: min(86svh, 760px);
	}
	.priv-scroll {
		flex: 1 1 auto;
		min-height: 0;
		overflow-y: auto;
		overscroll-behavior: contain;
		margin-top: var(--space-4);
	}
	/* The area scrolls, so an outer ring would clip: draw it inside (same as the update log). */
	.priv-scroll:focus-visible {
		box-shadow: inset 0 0 0 2px var(--accent);
		border-radius: var(--radius-xs);
	}
	/* Copy on dialog glass is full-strength ink: --text-secondary measures 3.66:1 on the 70% tint. */
	.priv-lead,
	.priv-p,
	.priv-list li {
		font-size: var(--font-size-md);
		font-weight: var(--fw-small);
		line-height: var(--leading-relaxed);
		color: var(--text-primary);
	}
	.priv-lead {
		margin: 0 0 var(--space-4);
	}
	.priv-p {
		margin: var(--space-3) 0 0;
	}
	.priv-h {
		font-family: var(--font-body);
		font-size: var(--font-size-sm);
		font-weight: var(--fw-caps);
		line-height: var(--leading-normal);
		letter-spacing: var(--tracking-wide);
		text-transform: uppercase;
		color: var(--text-primary);
		margin: var(--space-5) 0 var(--space-2);
	}
	.priv-list {
		margin: 0;
		padding-left: var(--space-5);
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
	}
	.priv-list li b {
		font-weight: var(--fw-tap);
	}
	/* The shared .modal-actions row (app.css); in this column it never shrinks away from a short phone. */
	.priv-actions {
		flex: none;
	}
</style>
