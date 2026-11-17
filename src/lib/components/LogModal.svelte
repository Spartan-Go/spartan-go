<script>
	import Icon from './Icon.svelte';
	import { ICON_SM, ICON_TOOLBAR } from '#lib/icons.js';
	import { ui } from '#lib/state/ui.svelte.js';
	import { CHANGELOG } from '#lib/changelog.js';
	const close = () => (ui.logOpen = false);

	/** @type {HTMLDialogElement | undefined} */
	let dlg = $state();
	// ui.logOpen still opens and closes it; showModal() adds the scrim, the focus
	// trap and Escape, and close() puts focus back on the View button.
	$effect(() => {
		if (!dlg) return;
		if (ui.logOpen && !dlg.open) dlg.showModal();
		else if (!ui.logOpen && dlg.open) dlg.close();
	});
</script>

<!-- The dialog has no padding, so a click on the dialog itself is a click on the
     scrim. No key handler needed: Escape closes a modal dialog natively, and
     Svelte counts <dialog> as interactive, so no a11y ignore is needed either. -->
<dialog
	bind:this={dlg}
	class="modal modal--lg glass"
	aria-labelledby="log-title"
	onclose={close}
	onclick={(e) => e.target === e.currentTarget && close()}
>
	{#if ui.logOpen}
		<div class="modal-body log-body">
			<button
				class="btn btn--icon modal-close"
				data-glass-interact
				aria-label="Close"
				onclick={close}><Icon name="close" size={ICON_TOOLBAR} /></button
			>
			<div class="modal-date">Update log</div>
			<h2 class="modal-title" id="log-title">What&rsquo;s new</h2>
			<div class="log-list">
				{#each CHANGELOG as e, i (e.v)}
					<!-- Native <details>: no JS to open and close; the newest starts open. -->
					<details class="log-item" open={i === 0}>
						<summary>
							<span class="log-ver" class:old={i > 0}>v{e.v}</span>
							<span class="log-title">{e.title}</span>
							<span class="log-date">{e.date}</span>
							<span class="log-chev"><Icon name="down" size={ICON_SM} /></span>
						</summary>
						<ul class="log-items">
							<!-- eslint-disable-next-line svelte/no-at-html-tags -- authored in changelog.js, not user input -->
							{#each e.items as item, j (j)}<li>{@html item}</li>{/each}
						</ul>
					</details>
				{/each}
			</div>
		</div>
	{/if}
</dialog>

<style>
	/* A long log scrolls inside the dialog; the title stays put. */
	.log-body {
		display: flex;
		flex-direction: column;
		max-height: min(82svh, 780px);
	}
	.log-list {
		flex: 1 1 auto;
		min-height: 0;
		overflow-y: auto;
		overscroll-behavior: contain;
		margin-top: var(--space-3);
	}
	.log-item {
		border-top: 0.5px solid var(--border);
	}
	.log-item:first-child {
		border-top: none;
	}
	.log-item > summary {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		cursor: pointer;
		padding: var(--space-3) var(--space-1);
		list-style: none;
		user-select: none;
		border-radius: var(--radius-xs);
	}
	/* The list scrolls, so an outer ring would clip: draw it inside. */
	.log-item > summary:focus-visible {
		box-shadow: inset 0 0 0 2px var(--accent);
	}
	.log-item > summary::-webkit-details-marker {
		display: none;
	}
	.log-item > summary:hover .log-title {
		text-decoration: underline;
		text-decoration-color: var(--accent);
		text-underline-offset: 0.2em;
	}
	/* A badge is a flat tint, not a solid fill (the one solid accent is for the
	   primary action). The newest version takes the accent tint; copy stays full
	   ink, since accent text on the scrimmed dialog glass is only about 3.4:1. */
	.log-ver {
		flex: 0 0 auto;
		font-family: var(--font-numeric);
		font-size: var(--font-size-sm);
		font-weight: var(--fw-tap);
		color: var(--text-primary);
		background: var(--accent-soft);
		border-radius: var(--radius-pill);
		padding: var(--space-1) 10px;
		line-height: var(--leading-tight);
		font-variant-numeric: tabular-nums;
	}
	/* Copy on dialog glass stays full-strength ink, older versions included. */
	.log-ver.old {
		background: var(--fill);
		color: var(--text-primary);
	}
	.log-title {
		flex: 1 1 auto;
		min-width: 0;
		font-size: var(--font-size-md);
		font-weight: var(--fw-tap);
		/* Up to two lines, then an ellipsis (as a long value in Facts does), not one line cut short: Quicksand is wider
		   than the face these titles were fitted to, and "The assistant answers again" lost its last word at 390. */
		display: -webkit-box;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		overflow: hidden;
		text-wrap: balance;
	}
	.log-date {
		flex: 0 0 auto;
		font-family: var(--font-numeric);
		font-size: var(--font-size-sm);
		font-weight: var(--fw-small);
		color: var(--text-primary);
		font-variant-numeric: tabular-nums;
	}
	.log-chev {
		flex: 0 0 auto;
		display: inline-flex;
		color: var(--text-primary);
		transition: transform var(--t-fast);
	}
	.log-item[open] .log-chev {
		transform: rotate(180deg);
	}
	.log-items {
		margin: 0 0 var(--space-4);
		padding-left: var(--space-5);
		display: flex;
		flex-direction: column;
		gap: var(--space-1);
	}
	.log-items li {
		font-size: var(--font-size-md);
		font-weight: var(--fw-small);
		line-height: var(--leading-relaxed);
		color: var(--text-primary);
	}
	/* Injected HTML is never scoped, so the <b> inside each item needs :global. */
	.log-items li :global(b) {
		color: var(--text-primary);
		font-weight: var(--fw-tap);
	}
	@media (max-width: 520px) {
		.log-date {
			display: none;
		}
	}
</style>
