<script>
	import Icon from './Icon.svelte';
	import { ui } from '#lib/state/ui.svelte.js';
	import { fmtDate } from '#lib/schedule/time.js';

	const ev = $derived(ui.event);
	const isUrl = (/** @type {string|undefined} */ s) => /^https?:\/\//i.test(s || '');
	const close = () => (ui.event = null);
</script>

{#if ev}
	<!-- The backdrop needs no key handler: Escape closes it globally. -->
	<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
	<div class="modal-backdrop open" onclick={(e) => e.target === e.currentTarget && close()}>
		<div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="ev-title">
			<button class="modal-close" aria-label="Close" onclick={close}><Icon name="close" /></button>
			<div class="modal-date">
				{fmtDate(ev.y, ev.m, ev.d, { weekday: 'long', month: 'long', day: 'numeric' })}{ev.time
					? ' · ' + ev.time
					: ''}
			</div>
			<div class="modal-title" id="ev-title">{ev.t}</div>
			{#if ev.loc}
				<div class="modal-row">
					{#if isUrl(ev.loc)}
						<!-- External links: resolve() is for this app's own routes. -->
						<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
						<a href={ev.loc} target="_blank" rel="noopener">Online link</a>
					{:else}<Icon name="pin" size={15} /> {ev.loc}{/if}
				</div>
			{/if}
			{#if ev.url && isUrl(ev.url)}
				<div class="modal-row">
					<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
					<a href={ev.url} target="_blank" rel="noopener">View on school calendar</a>
				</div>
			{/if}
		</div>
	</div>
{/if}
