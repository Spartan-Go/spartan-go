<script>
	import { tick } from 'svelte';
	import Icon from './Icon.svelte';
	import { ICON_SM, ICON_TOOLBAR } from '#lib/ui/icons.js';
	import { brief, loadBrief } from '#lib/state/brief.svelte.js';
	import { ui } from '#lib/state/ui.svelte.js';
	import { nowParts } from '#lib/state/clock.svelte.js';
	import { askLocal, askChips, askFacts } from '#lib/schedule/ask.js';
	import { askOnDevice } from '#lib/state/ondevice.svelte.js';
	import { countAsk } from '#lib/state/stats.svelte.js';
	import { modelLabel } from '#lib/ai/model-label.js';
	import { revealOnKeyFocus } from '#lib/ui/focus-reveal.js';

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
	/** @type {HTMLElement | undefined} */ let answerEl = $state();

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
				const j = await r.json();
				text = j.answer || null;
				// The label under the reply is the model the server says it used, never what a model says about itself.
				if (text) src = modelLabel(j.provider);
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
	// it (redundant, and it would cover the field), so app.css hides the pill.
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
		<span class="label brief-badge"><Icon name="spark" size={ICON_SM} /> Today's briefing</span>
		<button
			class="btn btn--icon brief-refresh"
			class:spin={brief.thinking}
			data-glass-interact
			aria-label="Rewrite briefing"
			title="Rewrite briefing"
			onclick={() => loadBrief(today, { force: true })}
			><Icon name="refresh" size={ICON_TOOLBAR} /></button
		>
	</div>
	{#if brief.text}
		{#key brief.text}<p class="brief-text">{brief.text}</p>{/key}
	{:else}
		<div class="brief-skel"></div>
		<div class="brief-skel"></div>
	{/if}

	<div class="aipanel-split"><span>Ask a follow-up</span></div>
	<!-- The field is a solid text-field capsule (components/text-field, M10: the one input that may be a pill): the
	     card's input fill, a 1px edge, a leading glyph. It sits inside a card, so it is never glass. The floating Ask
	     pill is the glass one. The send button is the panel's one solid primary and only appears with text. -->
	<div class="ask-card">
		<div class="ask-composer" class:flash bind:this={field}>
			<div class="search ask-search">
				<span class="icon"><Icon name="ask" size={ICON_SM} /></span>
				<input
					class="input input--search"
					bind:this={input}
					bind:value={question}
					onkeydown={onKey}
					type="text"
					enterkeyhint="go"
					autocomplete="off"
					placeholder="Ask anything"
					aria-label="Ask about your schedule"
				/>
			</div>
			{#if question.trim()}
				<button
					class="btn-primary btn--icon ask-send"
					aria-label="Ask"
					title="Ask"
					onclick={() => submit(question)}><Icon name="send" size={ICON_TOOLBAR} /></button
				>
			{/if}
		</div>
		<div class="ask-chips" role="group" aria-label="Suggested questions">
			{#each chips as c (c)}
				<!-- A pressable pill is a button (the chip rule). Glow only: the row scrolls sideways. -->
				<button
					class="btn btn--compact ask-chip"
					data-glass-interact="glow"
					onfocus={revealOnKeyFocus}
					onclick={() => submit(c)}><span>{c}</span></button
				>
			{/each}
		</div>
		<!-- The transcript is a log that exists before the first answer, so a screen reader hears each new reply
		     (a live region has to be in the page before its text changes). The reply is bare text (components/message-bubble):
		     no tile, no border, at most 90% wide, with the model label under it. {#key} remounts the reply per answer, so
		     its entrance plays every time (BUG-AI-21). -->
		<div
			class="msg-list ask-log"
			role="log"
			aria-live="polite"
			aria-relevant="additions text"
			aria-label="Answer"
		>
			{#if answer}
				{#key answer.text}
					<article
						class="msg-ai ask-answer"
						class:thinking={answer.thinking}
						aria-label="Assistant reply"
						bind:this={answerEl}
					>
						<p class="ask-text">
							{#if answer.thinking}<span class="ask-spin"
									><Icon name="refresh" size={ICON_SM} /></span
								>{/if}{answer.text}
						</p>
						{#if answer.src}<div class="msg-model">{answer.src}</div>{/if}
					</article>
				{/key}
			{/if}
		</div>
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
	/* The briefing's tag is the system's Label (.label in app.css); its glyph takes the accent. */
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
	   The field, the chips and the reply sit straight on the white card. The spacing is margins, not a gap,
	   because the transcript below is in the page (empty) before the first answer and must take no room. */
	.ask-card {
		display: flex;
		flex-direction: column;
	}
	/* The composer row: the capsule, then the send button once there is text. The capsule is the system's
	   text field (44px, radius-pill, 1px edge-strong, the card's fill) and the send button is a 44px solid circle. */
	.ask-composer {
		display: flex;
		align-items: center;
		gap: var(--space-2);
	}
	.ask-search {
		flex: 1 1 auto;
		min-width: 0;
	}
	/* The ring is the system's (the input's own); the flash is the same ring when the Ask pill sends focus here. */
	.ask-composer.flash .input {
		border-color: var(--accent);
		box-shadow: var(--focus-ring);
	}
	/* "Ask anything" is the field's only visible prompt, so it stays text-secondary (5.1:1 on white, 4.7:1 on the
	   fill) rather than the text-field page's text-tertiary (2.4:1 on the light fill). */
	.ask-search .input::placeholder {
		color: var(--text-secondary);
	}
	.ask-send {
		width: var(--target-touch);
		height: var(--target-touch);
	}
	/* The field is 40px on a desktop (app.css, .input), so the button beside it is too. */
	@media (min-width: 861px) and (pointer: fine) {
		.ask-send {
			width: var(--space-10);
			height: var(--space-10);
		}
	}
	/* Padding keeps the chips' focus rings inside the scroll box, and the scroll-padding is the room a chip is scrolled
	   to when it takes keyboard focus (revealOnKeyFocus), so its ring is whole and the next chip shows its edge. */
	.ask-chips {
		display: flex;
		gap: var(--space-2);
		padding: var(--space-1);
		scroll-padding-inline: var(--space-3);
		margin: calc(var(--space-3) - var(--space-1)) calc(-1 * var(--space-1))
			calc(-1 * var(--space-1));
		overflow-x: auto;
		scrollbar-width: none;
	}
	.ask-chips::-webkit-scrollbar {
		display: none;
	}
	.ask-chip {
		flex: 0 0 auto;
	}
	/* The reply is the system's .msg-ai (app.css): bare text, at most 90% wide. Only its size, its rhythm under the
	   chips and its entrance are set here. */
	.ask-answer {
		margin-top: var(--space-4);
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
</style>
