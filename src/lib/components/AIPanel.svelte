<script>
	import Icon from './Icon.svelte';
	import { brief, loadBrief } from '#lib/state/brief.svelte.js';
	import { ui } from '#lib/state/ui.svelte.js';
	import { nowParts } from '#lib/state/clock.svelte.js';
	import { askLocal, askChips, askFacts } from '#lib/schedule/ask.js';

	/** @type {{ M: import('#lib/schedule/home.js').StageModel, today: {y:number,m:number,d:number} }} */
	let { M, today } = $props();

	const chips = $derived(askChips(M));

	let question = $state('');
	/** @type {{text:string, src:string, thinking:boolean} | null} */
	let answer = $state(null);
	let flash = $state(false);
	let askSeq = 0;
	/** @type {HTMLInputElement | undefined} */ let input = $state();
	/** @type {HTMLDivElement | undefined} */ let card = $state();

	/** @param {string} raw */
	async function submit(raw) {
		const q = String(raw || '').trim();
		if (!q) return;
		question = q;
		const local = askLocal(q, nowParts());
		if (local) {
			answer = { text: local, src: 'answered instantly', thinking: false };
			return;
		}
		const mine = ++askSeq;
		answer = { text: 'Thinking…', src: '', thinking: true };
		try {
			const r = await fetch('/api/ask', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ question: q, facts: askFacts(nowParts()) })
			});
			const j = await r.json();
			if (mine !== askSeq) return; // a newer question already replaced this one
			answer = j.answer
				? { text: j.answer, src: 'AI', thinking: false }
				: {
						text: "I couldn't reach the assistant. Try the Calendar tab for that date.",
						src: '',
						thinking: false
					};
		} catch {
			if (mine === askSeq)
				answer = {
					text: "I couldn't reach the assistant. Try the Calendar tab for that date.",
					src: '',
					thinking: false
				};
		}
	}

	/** @param {KeyboardEvent} e */
	function onKey(e) {
		// isComposing: don't submit mid-way through an IME composition (BUG-AI-19).
		if (e.key === 'Enter' && !e.isComposing) {
			e.preventDefault();
			submit(question);
		}
	}

	// The floating Ask pill and the "/" shortcut set ui.askPending from any page.
	// One-shot, so coming back to Home later doesn't steal focus again.
	// The timers live outside the effect's cleanup: clearing askPending re-runs
	// the effect, and a cleanup there cancelled the focus before it happened.
	/** @type {ReturnType<typeof setTimeout>[]} */
	let timers = [];
	$effect(() => {
		if (!ui.askPending || !card) return;
		ui.askPending = false;
		card.scrollIntoView({ behavior: 'smooth', block: 'center' });
		flash = true;
		timers = [
			setTimeout(() => (flash = false), 700),
			setTimeout(() => input?.focus({ preventScroll: true }), 160)
		];
	});
	$effect(() => () => timers.forEach(clearTimeout));
</script>

<div class="surface card brief m12 aipanel" class:thinking={brief.thinking} bind:this={card}>
	<div class="brief-head">
		<span class="brief-badge"><Icon name="spark" size={15} /> Today's briefing</span>
		<button
			class="brief-refresh"
			class:spin={brief.thinking}
			aria-label="Rewrite briefing"
			onclick={() => loadBrief(today, { force: true })}><Icon name="refresh" size={15} /></button
		>
	</div>
	{#if brief.text}
		{#key brief.text}<p class="brief-text">{brief.text}</p>{/key}
	{:else}
		<div class="brief-skel"></div>
		<div class="brief-skel"></div>
	{/if}

	<div class="aipanel-split">
		<span>Ask a follow-up</span><span class="rail-sub">{answer?.src ?? ''}</span>
	</div>
	<div class="ask-card">
		<div class="ask-field" class:flash>
			<span class="ask-ic"><Icon name="ask" size={18} /></span>
			<input
				bind:this={input}
				bind:value={question}
				onkeydown={onKey}
				type="text"
				enterkeyhint="go"
				autocomplete="off"
				placeholder="Ask anything"
				aria-label="Ask about your schedule"
			/>
			<button class="icon-btn ask-go" aria-label="Ask" onclick={() => submit(question)}
				><Icon name="right" /></button
			>
		</div>
		<div class="ask-chips">
			{#each chips as c (c)}
				<button class="ask-chip" onclick={() => submit(c)}><span>{c}</span></button>
			{/each}
		</div>
		{#if answer}
			{#key answer.text}<div class="ask-answer" class:thinking={answer.thinking} aria-live="polite">
					{answer.text}
				</div>{/key}
		{/if}
	</div>
</div>

<style>
	.brief {
		display: flex;
		flex-direction: column;
		gap: 12px;
	}
	.aipanel {
		gap: var(--space-4);
	}
	.brief-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
	}
	.brief-badge {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		font-size: var(--font-size-sm);
		font-weight: var(--fw-caps);
		letter-spacing: 0.09em;
		text-transform: uppercase;
		color: var(--text-3);
	}
	.brief-badge :global(svg) {
		width: 15px;
		height: 15px;
		color: var(--accent);
	}
	.brief-text {
		font-size: var(--font-size-base);
		line-height: 1.55;
		letter-spacing: -0.01em;
		color: var(--text);
		margin: 0;
		max-width: 68ch;
		animation: briefIn 0.45s cubic-bezier(0.2, 0.9, 0.3, 1);
	}
	.brief-refresh {
		appearance: none;
		width: 32px;
		height: 32px;
		border-radius: var(--radius-pill);
		cursor: pointer;
		border: 0.5px solid var(--border-strong);
		background: var(--ctrl-bg);
		color: var(--text-2);
		display: inline-flex;
		align-items: center;
		justify-content: center;
		transition:
			background var(--t-fast),
			transform var(--t-fast);
	}
	.brief-refresh:hover {
		background: var(--ctrl-bg-hover);
		color: var(--text);
	}
	.brief-refresh:active {
		transform: scale(0.94);
	}
	.brief-refresh.spin :global(svg) {
		animation: spin 900ms linear infinite;
	}
	.brief-skel {
		height: 16px;
		border-radius: var(--radius-xs);
		background: var(--fill);
		animation: pulse 1.4s ease-in-out infinite;
	}
	.brief-skel + .brief-skel {
		margin-top: 8px;
		width: 72%;
	}
	.brief.thinking .brief-badge :global(svg) {
		animation: spin 1.6s linear infinite;
	}
	.brief.thinking .brief-text {
		opacity: 0.62;
		transition: opacity var(--t-med);
	}

	.aipanel-split {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-3);
		font-size: var(--font-size-2xs);
		font-weight: var(--fw-caps);
		letter-spacing: 0.07em;
		text-transform: uppercase;
		color: var(--text-3);
		padding-top: var(--space-4);
		border-top: 0.5px solid var(--border);
	}
	.aipanel-split .rail-sub {
		text-transform: none;
		letter-spacing: 0;
		font-weight: var(--fw-tap);
	}
	.ask-card {
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
	}
	.ask-field {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		height: 54px;
		padding: 0 var(--space-2) 0 var(--space-4);
		border-radius: var(--radius-pill);
		background: var(--fill-soft);
		border: 0.5px solid var(--border);
		transition:
			box-shadow var(--t-fast),
			border-color var(--t-fast);
	}
	/* Follows the chosen accent now — both rings were hard-coded blue (BUG-AI-08). */
	.ask-field:focus-within {
		border-color: var(--accent);
		box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 18%, transparent);
	}
	.ask-field.flash {
		box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 28%, transparent);
	}
	.ask-ic {
		display: inline-flex;
		color: var(--text-3);
		flex: 0 0 auto;
	}
	.ask-field input {
		flex: 1;
		min-width: 0;
		border: none;
		background: transparent;
		outline: none;
		font-family: inherit;
		font-size: var(--font-size-base);
		font-weight: var(--fw-tap);
		letter-spacing: -0.01em;
		color: var(--text);
	}
	.ask-field input::placeholder {
		color: var(--text-3);
		font-weight: var(--fw-tap);
	}
	.ask-go {
		width: 38px;
		height: 38px;
		flex: 0 0 auto;
	}
	.ask-chips {
		display: flex;
		gap: var(--space-2);
		overflow-x: auto;
		scrollbar-width: none;
	}
	.ask-chips::-webkit-scrollbar {
		display: none;
	}
	.ask-chip {
		flex: 0 0 auto;
		padding: 7px 14px;
		border-radius: var(--radius-pill);
		border: 0.5px solid var(--border-strong);
		font-size: var(--font-size-sm);
		font-weight: var(--fw-tap);
		color: var(--text-2);
		cursor: pointer;
		font-family: inherit;
		background: var(--fill-soft);
		white-space: nowrap;
	}
	.ask-chip:hover {
		color: var(--text);
	}
	/* {#key} remounts it per answer, so the animation plays every time, not just once (BUG-AI-21). */
	.ask-answer {
		background: var(--fill-soft);
		border: 0.5px solid var(--border);
		border-radius: var(--radius-md);
		padding: var(--space-5);
		font-size: var(--font-size-base);
		line-height: 1.55;
		animation: briefIn 0.4s cubic-bezier(0.2, 0.9, 0.3, 1);
	}
	.ask-answer.thinking {
		color: var(--text-3);
	}
</style>
