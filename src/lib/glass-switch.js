// @ts-check
/**
 * Pointer drag, the Enter key and the pressed state of the GlassSwitch (design system v19,
 * components.md "GlassSwitch"). It is a Svelte action for `<label class="gswitch">`.
 *
 * The native `<input type="checkbox" role="switch">` inside the label owns the value, the change
 * event and the accessible state, so a plain tap, the Space key and a screen reader's click all stay
 * native. This adds what the native control lacks: the thumb follows the pointer and settles on the
 * nearer end, Enter flips it, and `data-pressed` shows the glass thumb while a key is held.
 *
 * @param {HTMLLabelElement} root
 */
export function glassSwitch(root) {
	const input = /** @type {HTMLInputElement} */ (root.querySelector('input'));
	/** @type {number | null} */
	let pid = null;
	let moved = false;
	let lastX = 0;
	let v = 0;
	let eat = false; // swallow the click that follows a drag
	const TRAVEL = 20; // track width - thumb width - 4, per components.md

	/** @param {boolean} next */
	function set(next) {
		if (input.checked === next) return;
		input.checked = next;
		input.dispatchEvent(new Event('change', { bubbles: true }));
	}
	function reset() {
		pid = null;
		root.style.removeProperty('--v');
		root.classList.remove('is-dragging');
	}

	root.addEventListener('pointerdown', (e) => {
		if (e.button !== 0 || input.disabled) return;
		eat = false; // a stale flag (a drag released off the control, so no click followed) must not eat the next tap
		try {
			root.setPointerCapture(e.pointerId);
		} catch {
			/* a synthetic pointer: the press still shows, only the drag is lost */
		}
		pid = e.pointerId;
		moved = false;
		lastX = e.clientX;
		v = input.checked ? 1 : 0;
		root.classList.add('is-dragging');
	});
	root.addEventListener('pointermove', (e) => {
		if (pid !== e.pointerId) return;
		const dx = e.clientX - lastX;
		lastX = e.clientX;
		if (!dx) return;
		moved = true;
		v = Math.min(1, Math.max(0, v + dx / TRAVEL));
		root.style.setProperty('--v', String(v));
	});
	root.addEventListener('pointerup', (e) => {
		if (pid !== e.pointerId) return;
		const dragged = moved;
		const next = v >= 0.5;
		reset();
		if (dragged) {
			eat = true; // a dragged release must not also toggle through the native click
			set(next);
		}
	});
	root.addEventListener('pointercancel', reset);
	root.addEventListener(
		'click',
		(e) => {
			if (!eat) return;
			eat = false;
			e.preventDefault();
			e.stopPropagation();
		},
		true
	);

	root.addEventListener('keydown', (e) => {
		if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) root.setAttribute('data-pressed', '');
		if (e.key === 'Enter') e.preventDefault();
	});
	root.addEventListener('keyup', (e) => {
		if (e.key !== ' ' && e.key !== 'Enter') return;
		root.removeAttribute('data-pressed');
		if (e.key === 'Enter') input.click(); // Space toggles natively
	});
	root.addEventListener('focusout', () => root.removeAttribute('data-pressed'));
}
