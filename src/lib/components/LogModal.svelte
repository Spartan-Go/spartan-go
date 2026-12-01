<script>
	import Icon from './Icon.svelte';
	import { ICON_SM, ICON_TOOLBAR } from '#lib/ui/icons.js';
	import { ui } from '#lib/state/ui.svelte.js';
	import { CHANGELOG } from '#lib/updates/changelog.js';
	const close = () => (ui.logOpen = false);

	/** @type {HTMLDivElement | undefined} */
	let scroller = $state();
	// A long log scrolls inside the dialog. A scroll area the keyboard cannot reach is a trap, so it joins the tab
	// order only while it actually overflows (the same rule as the Privacy dialog and the What's new card).
	$effect(() => {
		if (!scroller || !ui.logOpen) return;
		const sync = () => {
			if (scroller) scroller.tabIndex = scroller.scrollHeight > scroller.clientHeight + 1 ? 0 : -1;
		};
		sync();
		const ro = new ResizeObserver(sync);
		ro.observe(scroller);
		return () => ro.disconnect();
	});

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
	aria-describedby="log-desc"
	onclose={close}
	onclick={(e) => e.target === e.currentTarget && close()}
>
	{#if ui.logOpen}
		<div class="modal-body log-body">
			<button
				class="btn btn--icon modal-close"
				data-glass-interact
				aria-label="Close"
				title="Close"
				onclick={close}><Icon name="close" size={ICON_TOOLBAR} /></button
			>
			<div class="modal-date">Update log</div>
			<h2 class="modal-title" id="log-title">What&rsquo;s new</h2>
			<p class="sr-only" id="log-desc">Every version, newest first. Press a version to open it.</p>
			<div class="log-list" bind:this={scroller} role="region" aria-label="Update history">
				{#each CHANGELOG as e, i (e.v)}
					<!-- Native <details>: no JS to open and close; the newest starts open. -->
					<details class="log-item" open={i === 0}>
						<summary>
							<span class="label log-ver">v{e.v}</span>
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
			<div class="modal-actions log-actions">
				<button class="btn" data-glass-interact onclick={close}><span>Done</span></button>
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
	/* The scroll area is focusable only while it overflows; its ring is drawn inside, where it cannot be clipped. */
	.log-list:focus-visible {
		box-shadow: inset 0 0 0 2px var(--accent);
		border-radius: var(--radius-xs);
	}
	/* The shared .modal-actions row (app.css): the list above keeps flex: 1, so Done stays on a short phone. */
	.log-actions {
		flex: none;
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
	/* The version is the system's neutral Label (.label in app.css: fill-subtle, ink), the same for every entry: the
	   accent wash is the pressed-chip colour and nothing here is pressed. It is a figure, so Nunito. */
	.log-ver {
		flex: 0 0 auto;
		font-family: var(--font-numeric);
		font-variant-numeric: tabular-nums;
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
	/* A list inside an item (the 2.4 note's "what comes over" and "what stays behind" and its steps): the same type as the
	   item, set in under it, with the same gap between rows as the log's own. The links in an item are the app's .link. */
	.log-items li :global(ul),
	.log-items li :global(ol) {
		margin: var(--space-2) 0;
		padding-left: var(--space-5);
		display: flex;
		flex-direction: column;
		gap: var(--space-1);
	}
	/* A web address in an item stays on one line: it would otherwise break after its hyphen ("spartan-" and "go.pages.dev"). */
	.log-items li :global(.addr) {
		white-space: nowrap;
	}
	@media (max-width: 520px) {
		.log-date {
			display: none;
		}
	}
</style>
