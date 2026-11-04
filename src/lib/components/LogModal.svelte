<script>
	import Icon from './Icon.svelte';
	import { ui } from '#lib/state/ui.svelte.js';
	import { CHANGELOG } from '#lib/changelog.js';
	const close = () => (ui.logOpen = false);
</script>

{#if ui.logOpen}
	<!-- The backdrop needs no key handler: Escape closes it globally. -->
	<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
	<div class="modal-backdrop open" onclick={(e) => e.target === e.currentTarget && close()}>
		<div class="modal-card log-card" role="dialog" aria-modal="true" aria-labelledby="log-title">
			<button class="modal-close" aria-label="Close" onclick={close}><Icon name="close" /></button>
			<div class="modal-date">Update log</div>
			<div class="modal-title" id="log-title">What&rsquo;s new</div>
			<div class="log-list">
				{#each CHANGELOG as e, i (e.v)}
					<!-- Native <details>: no JS to open and close; the newest starts open. -->
					<details class="log-item" open={i === 0}>
						<summary>
							<span class="log-ver" class:old={i > 0}>v{e.v}</span>
							<span class="log-title">{e.title}</span>
							<span class="log-date">{e.date}</span>
							<span class="log-chev"><Icon name="down" size={16} /></span>
						</summary>
						<ul class="log-items">
							<!-- eslint-disable-next-line svelte/no-at-html-tags -- authored in changelog.js, not user input -->
							{#each e.items as item, j (j)}<li>{@html item}</li>{/each}
						</ul>
					</details>
				{/each}
			</div>
		</div>
	</div>
{/if}

<style>
	.log-card {
		width: min(100%, 580px);
		max-height: min(82vh, 780px);
		display: flex;
		flex-direction: column;
	}
	.log-list {
		overflow-y: auto;
		overscroll-behavior: contain;
		margin-top: var(--space-2);
		padding-right: 2px;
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
		padding: var(--space-3) 0;
		list-style: none;
		user-select: none;
		border-radius: var(--radius-xs);
	}
	.log-item > summary::-webkit-details-marker {
		display: none;
	}
	.log-item > summary:hover .log-title {
		color: var(--accent);
	}
	.log-ver {
		flex: 0 0 auto;
		font-size: var(--font-size-xs);
		font-weight: var(--fw-title);
		color: var(--on-accent);
		background: var(--accent);
		border-radius: var(--radius-pill);
		padding: 2px 9px;
		font-variant-numeric: tabular-nums;
	}
	.log-ver.old {
		background: var(--fill);
		color: var(--text-2);
	}
	.log-title {
		flex: 1 1 auto;
		min-width: 0;
		font-size: var(--font-size-md);
		font-weight: var(--fw-tap);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		transition: color var(--t-fast);
	}
	.log-date {
		flex: 0 0 auto;
		font-size: var(--font-size-xs);
		color: var(--text-3);
		font-variant-numeric: tabular-nums;
	}
	.log-chev {
		flex: 0 0 auto;
		display: inline-flex;
		color: var(--text-3);
		transition: transform var(--t-fast);
	}
	.log-item[open] .log-chev {
		transform: rotate(180deg);
	}
	.log-items {
		margin: 0 0 var(--space-4);
		padding-left: 18px;
		display: flex;
		flex-direction: column;
		gap: 5px;
	}
	.log-items li {
		font-size: var(--font-size-sm);
		line-height: 1.55;
		color: var(--text-primary);
	}
	/* Injected HTML is never scoped, so the <b> inside each item needs :global. */
	.log-items li :global(b) {
		color: var(--text);
		font-weight: var(--fw-tap);
	}
	@media (max-width: 520px) {
		.log-date {
			display: none;
		}
	}
</style>
