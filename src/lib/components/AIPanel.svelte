<script>
	import { tick } from 'svelte';
	import Icon from './Icon.svelte';
	import { ICON_SM, ICON_TOOLBAR } from '#lib/icons.js';
	import { lens } from '#lib/glass-lens.js';
	import { brief, loadBrief } from '#lib/state/brief.svelte.js';
	import { ui } from '#lib/state/ui.svelte.js';
	import { nowParts } from '#lib/state/clock.svelte.js';
	import { askLocal, askChips, askFacts } from '#lib/schedule/ask.js';
	import { askOnDevice } from '#lib/state/ondevice.svelte.js';
	import { countAsk } from '#lib/state/stats.svelte.js';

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
	/** @type {HTMLDivElement | undefined} */ let field = $state();
	/** @type {HTMLDivElement | undefined} */ let answerEl = $state();

	const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
	// The answer lands below the chips. On a phone that is under the bottom
	// blur edge, so bring it into view (reduced motion jumps instead of gliding).
	async function reveal() {
		await tick();
		answerEl?.scrollIntoView({ block: 'nearest', behavior: calm() ? 'auto' : 'smooth' });
	}

	const FAILED = "I couldn't reach the assistant. Try the Calendar tab for that date.";
	const OFFLINE =
		"You're offline. I can still answer questions about bell times, classes and days off, but this one needs the internet.";

	/** @param {string} raw */
	async function submit(raw) {
		const q = String(raw || '').trim();
		if (!q) return;
		question = q;
		// Every question takes a number, instant ones too, so a slower answer to an
		// earlier question can't land on top of a newer one.
		const mine = ++askSeq;
		const local = askLocal(q, nowParts());
		if (local) {
			answer = { text: local, src: 'answered instantly', thinking: false };
			countAsk('instant'); // a tally only: how the question ended, never what it said
			reveal();
			return;
		}
		answer = { text: 'Thinking…', src: '', thinking: true };
		reveal();
		const facts = askFacts(nowParts());
		/** @type {string|null} */ let text = null;
		let src = 'AI';
		if (navigator.onLine !== false) {
			try {
				const r = await fetch('/api/ask', {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({ question: q, facts })
				});
				text = (await r.json()).answer || null;
			} catch {
				/* no network or a bad reply: the on-device model may still answer */
			}
			if (text) countAsk('ai');
			if (mine !== askSeq) return; // a newer question already replaced this one
		}
		if (!text) {
			// Returns null at once unless Chrome's model is downloaded; never downloads.
			text = await askOnDevice(q, facts);
			src = 'on-device AI';
			if (text) countAsk('device');
			if (mine !== askSeq) return;
		}
		if (!text) countAsk(navigator.onLine === false ? 'offline' : 'none');
		answer = text
			? { text, src, thinking: false }
			: { text: navigator.onLine === false ? OFFLINE : FAILED, src: '', thinking: false };
		reveal();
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
		card.scrollIntoView({ behavior: calm() ? 'auto' : 'smooth', block: 'center' });
		flash = true;
		timers = [
			setTimeout(() => (flash = false), 700),
			setTimeout(() => input?.focus({ preventScroll: true }), 160)
		];
	});
	$effect(() => () => timers.forEach(clearTimeout));

	// While the composer is on screen the floating Ask pill would sit on top of
	// it (glass on glass, and redundant), so app.css hides the pill.
	$effect(() => {
		if (!field) return;
		const root = document.documentElement;
		const io = new IntersectionObserver(([e]) =>
			root.toggleAttribute('data-ask-visible', e.isIntersecting)
		);
		io.observe(field);
		return () => {
			io.disconnect();
			root.removeAttribute('data-ask-visible');
		};
	});
</script>

<div class="surface card brief aipanel" class:thinking={brief.thinking} bind:this={card}>
	<div class="brief-head">
		<span class="brief-badge"><Icon name="spark" size={ICON_SM} /> Today's briefing</span>
		<button
			class="btn btn--icon brief-refresh"
			class:spin={brief.thinking}
			data-glass-interact
			aria-label="Rewrite briefing"
			onclick={() => loadBrief(today, { force: true })}
			><Icon name="refresh" size={ICON_SM} /></button
		>
	</div>
	{#if brief.text}
		{#key brief.text}<p class="brief-text">{brief.text}</p>{/key}
	{:else}
		<div class="brief-skel"></div>
		<div class="brief-skel"></div>
	{/if}

	<div class="aipanel-split"><span>Ask a follow-up</span></div>
	<!-- The composer is glass (Standard preset, Clear material, and it stays Clear
	     while typing), so it sits on a solid well (the ground colour), not on the
	     white card: glass needs a step to register against. No press glass on it:
	     it holds a text field. -->
	<div class="ask-card">
		<div class="ask-field glass" data-material="clear" class:flash bind:this={field} use:lens>
			<span class="ask-ic"><Icon name="ask" size={ICON_TOOLBAR} /></span>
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
			<button class="btn-primary btn--icon" aria-label="Ask" onclick={() => submit(question)}
				><Icon name="right" size={ICON_TOOLBAR} /></button
			>
		</div>
		<div class="ask-chips">
			{#each chips as c (c)}
				<!-- A pressable pill is a button (the chip rule). Glow only: the row scrolls sideways. -->
				<button
					class="btn btn--compact ask-chip"
					data-glass-interact="glow"
					onclick={() => submit(c)}><span>{c}</span></button
				>
			{/each}
		</div>
		{#if answer}
			{#key answer.text}<div
					class="ask-answer"
					class:thinking={answer.thinking}
					aria-live="polite"
					bind:this={answerEl}
				>
					<p class="ask-text">
						{#if answer.thinking}<span class="ask-spin"><Icon name="refresh" size={ICON_SM} /></span
							>{/if}{answer.text}
					</p>
					{#if answer.src}<div class="ask-src">{answer.src}</div>{/if}
				</div>{/key}
		{/if}
	</div>
</div>

<style>
	.brief {
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
	}
	.brief-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-3);
	}
	.brief-badge {
		display: inline-flex;
		align-items: center;
		gap: var(--space-2);
		font-size: var(--font-size-sm);
		font-weight: var(--fw-caps);
		line-height: var(--leading-normal);
		letter-spacing: var(--tracking-wide);
		text-transform: uppercase;
		color: var(--text-secondary);
	}
	.brief-badge :global(svg) {
		color: var(--accent-text);
	}
	.brief-text {
		font-size: var(--type-body);
		line-height: var(--leading-loose);
		letter-spacing: var(--tracking-snug);
		color: var(--text-primary);
		margin: 0;
		max-width: var(--prose-max);
		/* A paragraph, not a label: "pretty" keeps its last line from being a stub ("7 days." on a line of its own). */
		text-wrap: pretty;
		animation: briefIn 0.35s var(--ease-spring);
	}
	.brief-refresh.spin :global(svg) {
		animation: spin 900ms linear infinite;
	}
	.brief-skel {
		height: var(--space-4);
		border-radius: var(--radius-xs);
		background: var(--fill);
		animation: pulse 1.4s var(--ease) infinite;
	}
	.brief-skel + .brief-skel {
		margin-top: calc(-1 * var(--space-2));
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
		font-size: var(--font-size-sm);
		font-weight: var(--fw-caps);
		line-height: var(--leading-normal);
		letter-spacing: var(--tracking-wide);
		text-transform: uppercase;
		color: var(--text-secondary);
		padding-top: var(--space-4);
		border-top: 0.5px solid var(--border);
	}
	/* No box of its own: a grey well here read as a box inside a box inside a box.
	   The composer, chips and answer sit straight on the white card. */
	.ask-card {
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
	}
	/* The composer: Standard preset, Clear material, a capsule (radius 28 on a 56px
	   bar). Its send button is the panel's one solid primary. */
	.ask-field {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		height: var(--space-14);
		padding: 0 var(--space-2) 0 var(--space-4);
		border-radius: var(--radius-xl);
		/* The Standard preset's soft shadow: the capsule's own (.18) is for a bar floating
		   over content and smeared dark across a card. */
		box-shadow: var(--glass-shadow-standard);
		transition: box-shadow var(--t-fast);
	}
	/* The ring follows the chosen accent (BUG-AI-08) and ADDS to the shadow.
	   The material does not change while typing: it stays Clear. The same ring is
	   the flash when the Ask pill sends focus here. */
	.ask-field:focus-within,
	.ask-field.flash {
		box-shadow: var(--focus-ring), var(--glass-shadow-standard);
	}
	.ask-ic {
		display: inline-flex;
		color: var(--text-secondary);
		flex: 0 0 auto;
	}
	.ask-field input {
		flex: 1;
		min-width: 0;
		border: none;
		background: transparent;
		outline: none;
		font-size: var(--font-size-base);
		font-weight: var(--fw-read);
		letter-spacing: var(--tracking-snug);
		color: var(--text-primary);
	}
	/* The field shows focus as a whole (above), so the input's own ring is off. */
	.ask-field input:focus-visible {
		box-shadow: none;
	}
	.ask-field input::placeholder {
		color: var(--text-secondary); /* on glass the placeholder is secondary, not tertiary */
	}
	/* Padding keeps the chips' focus rings inside the scroll box. */
	.ask-chips {
		display: flex;
		gap: var(--space-2);
		padding: var(--space-1);
		margin: calc(-1 * var(--space-1));
		overflow-x: auto;
		scrollbar-width: none;
	}
	.ask-chips::-webkit-scrollbar {
		display: none;
	}
	.ask-chip {
		flex: 0 0 auto;
	}
	/* The answer is a message: solid, the ground colour raised off the white card, a
	   hairline. {#key} remounts it per answer, so the animation plays every time
	   (BUG-AI-21). */
	.ask-answer {
		background: var(--bg);
		border: 0.5px solid var(--border);
		border-radius: var(--radius-md);
		padding: var(--space-4) var(--space-5);
		/* Clear of the bottom scroll-edge blur when the answer is scrolled in. */
		scroll-margin-bottom: calc(var(--edge-h) + var(--space-4));
		font-size: var(--type-chat);
		line-height: var(--leading-loose);
		animation: briefIn 0.35s var(--ease-spring);
	}
	.ask-answer.thinking {
		color: var(--text-secondary);
	}
	.ask-spin {
		display: inline-flex;
		vertical-align: -0.15em;
		margin-right: var(--space-2);
		animation: spin 900ms linear infinite;
	}
	/* Where the answer came from sits with the answer it describes. */
	.ask-src {
		margin-top: var(--space-3);
		font-size: var(--type-fine);
		font-weight: var(--fw-small);
		color: var(--text-secondary);
	}
</style>
