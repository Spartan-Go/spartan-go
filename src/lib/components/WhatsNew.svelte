<script>
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import Icon from './Icon.svelte';
	import { ICON_TOOLBAR } from '#lib/ui/icons.js';
	import { ui } from '#lib/state/ui.svelte.js';
	import { whatsNew, markWhatsNewSeen, isWhatsNewDue } from '#lib/state/whatsnew.svelte.js';

	/** The card waits this long after the app is up, then retries at the same pace while it is blocked. */
	const SHOW_AFTER_MS = 1000;

	const entry = $derived(whatsNew.entry);

	/** @type {HTMLDialogElement | undefined} */
	let dlg = $state();
	/** @type {HTMLButtonElement | undefined} */
	let gotIt = $state();
	/** "See everything" closes this card first and opens the update log once it has closed. */
	let toLog = false;

	// whatsNew.open still opens and closes it. showModal() adds the scrim, the focus trap and Escape, and
	// close() puts focus back where it was before the card opened. Focus goes to "Got it", the safe default.
	$effect(() => {
		if (!dlg) return;
		if (whatsNew.open && !dlg.open) {
			dlg.showModal();
			gotIt?.focus();
		} else if (!whatsNew.open && dlg.open) dlg.close();
	});

	/** A text field with the cursor in it: a person who is typing is never interrupted. */
	function isTyping() {
		const a = document.activeElement;
		if (!(a instanceof HTMLElement)) return false;
		if (a.isContentEditable || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT') return true;
		return (
			a.tagName === 'INPUT' &&
			!/^(button|checkbox|radio|submit|reset|range|color|file|image)$/i.test(
				/** @type {HTMLInputElement} */ (a).type
			)
		);
	}

	/** Never over another dialog, never over typing, never in a background tab, never on the owner's /admin page. */
	function blocked() {
		if (page.url.pathname.startsWith('/admin')) return true;
		if (document.hidden) return true;
		if (ui.event || ui.logOpen || document.querySelector('dialog[open]')) return true;
		return isTyping();
	}

	onMount(() => {
		if (!whatsNew.entry) return; // nothing is due: no timer at all
		let timer = 0;
		const attempt = () => {
			// Re-read storage first: another tab may have dismissed this version already.
			if (whatsNew.open || !isWhatsNewDue()) return;
			if (blocked()) timer = window.setTimeout(attempt, SHOW_AFTER_MS);
			else whatsNew.open = true;
		};
		timer = window.setTimeout(attempt, SHOW_AFTER_MS);
		return () => clearTimeout(timer);
	});

	/** @type {HTMLUListElement | undefined} */
	let list = $state();
	/** the list is taller than its box, so it scrolls */
	let overflows = $state(false);
	// On a short phone the list scrolls inside the card. A scroll area the keyboard cannot reach is a
	// trap, so it joins the tab order only while it actually overflows.
	$effect(() => {
		if (!list || !whatsNew.open) return;
		const sync = () => {
			if (!list) return;
			overflows = list.scrollHeight > list.clientHeight + 1;
			list.tabIndex = overflows ? 0 : -1;
		};
		sync();
		const ro = new ResizeObserver(sync);
		ro.observe(list);
		return () => ro.disconnect();
	});

	// Every way out ends here: Escape, the scrim, the close button, Got it and See everything. The version
	// is recorded as seen, so it is never shown twice.
	function onclose() {
		const log = toLog;
		toLog = false;
		markWhatsNewSeen();
		if (log) ui.logOpen = true;
	}
	const close = () => dlg?.close();
	function seeEverything() {
		toLog = true;
		dlg?.close();
	}
</script>

<!-- The dialog has no padding, so a click on the dialog itself is a click on the scrim. No key handler
     needed: Escape closes a modal dialog natively. Same recipe as EventModal and LogModal: Regular glass
     over the flat scrim, radius 28, copy in --text-primary, one solid primary and one grey glass pill. -->
<dialog
	bind:this={dlg}
	class="modal glass"
	aria-labelledby="wn-title"
	aria-describedby="wn-desc"
	{onclose}
	onclick={(e) => e.target === e.currentTarget && close()}
>
	{#if whatsNew.open && entry}
		<div class="modal-body wn-body">
			<button
				class="btn btn--icon modal-close"
				data-glass-interact
				aria-label="Close"
				title="Close"
				onclick={close}><Icon name="close" size={ICON_TOOLBAR} /></button
			>
			<div class="modal-date">What&rsquo;s new</div>
			<h2 class="modal-title" id="wn-title">{entry.headline}</h2>
			<p class="sr-only" id="wn-desc">What changed in this version of Spartan Go.</p>
			<!-- A hairline under a list that scrolls says there is more below (no gradient: the design system bans them). -->
			<ul
				class="wn-list"
				bind:this={list}
				data-scroll={overflows ? '' : undefined}
				aria-label="What changed"
			>
				{#each entry.highlights ?? [] as h (h.title)}
					<li class="wn-row">
						<span class="wn-ic"><Icon name={h.icon} size={ICON_TOOLBAR} /></span>
						<span class="wn-copy">
							<span class="wn-title">{h.title}</span>
							<span class="wn-text">{h.text}</span>
						</span>
					</li>
				{/each}
			</ul>
			<div class="modal-actions wn-actions">
				<button class="btn" data-glass-interact onclick={seeEverything}
					><span>See everything</span></button
				>
				<button class="btn-primary" bind:this={gotIt} onclick={close}>Got it</button>
			</div>
		</div>
	{/if}
</dialog>

<style>
	/* A long list scrolls inside the card, so the title and the buttons never leave a short phone. */
	.wn-body {
		display: flex;
		flex-direction: column;
		max-height: min(86svh, 720px);
	}
	.wn-list {
		flex: 1 1 auto;
		min-height: 0;
		overflow-y: auto;
		overscroll-behavior: contain;
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
		margin: var(--space-5) 0 0;
		padding: 0;
		list-style: none;
	}
	.wn-list[data-scroll] {
		padding-bottom: var(--space-3);
		border-bottom: 0.5px solid var(--border);
	}
	/* The list scrolls, so an outer ring would clip: draw it inside (same as the update log). */
	.wn-list:focus-visible {
		box-shadow: inset 0 0 0 2px var(--accent);
		border-radius: var(--radius-xs);
	}
	.wn-row {
		display: flex;
		align-items: flex-start;
		gap: var(--space-3);
	}
	/* A flat tint tile, not glass: the card is already the one glass layer. */
	.wn-ic {
		flex: 0 0 auto;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 36px;
		height: 36px;
		border-radius: var(--radius-sm);
		background: var(--fill);
		color: var(--text-primary);
	}
	.wn-copy {
		flex: 1 1 auto;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: var(--space-1);
	}
	/* Copy on dialog glass is full-strength ink: --text-secondary measures 3.66:1 on the 70% tint. */
	.wn-title {
		font-size: var(--font-size-md);
		font-weight: var(--fw-tap);
		line-height: var(--leading-normal);
		color: var(--text-primary);
	}
	.wn-text {
		font-size: var(--font-size-md);
		font-weight: var(--fw-small);
		line-height: var(--leading-relaxed);
		color: var(--text-primary);
		overflow-wrap: anywhere;
	}
	/* The shared .modal-actions row (app.css); in this column it never shrinks away from a short phone. */
	.wn-actions {
		flex: none;
	}
	/* On the narrowest phones two pills do not fit side by side: stack them, full width, in reading order. */
	@media (max-width: 359px) {
		/* ...and tighten the card, so all four rows fit above the buttons on a 320px phone without scrolling. */
		.wn-body {
			padding: var(--space-5);
		}
		.wn-list {
			gap: var(--space-3);
			margin-top: var(--space-4);
		}
		.wn-ic {
			width: 32px;
			height: 32px;
		}
		.wn-actions {
			flex-direction: column;
			margin-top: var(--space-4);
		}
		.wn-actions > :global(button) {
			width: 100%;
		}
	}
</style>
