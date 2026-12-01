/**
 * A row that scrolls sideways (the Ask chips on a phone) has items that sit half outside it, and the browser's own scroll
 * on keyboard focus can leave the focused one there (measured at 390px: the fourth chip had a quarter of its width
 * showing). This is the handler for such an item's `onfocus`: when the focus came from the keyboard it scrolls the row
 * just far enough to show all of the item (`inline: 'nearest'`, which stops at the row's scroll-padding, so the focus
 * ring is whole too); a press or a tap does not move the row. It never scrolls the page up or down for it
 * (`block: 'nearest'` is a no-op for an item that is already in view).
 *
 * @param {{ currentTarget: { matches: (selector: string) => boolean, scrollIntoView: (options: ScrollIntoViewOptions) => void } }} e a focus event
 */
export function revealOnKeyFocus(e) {
	const item = e.currentTarget;
	if (item.matches(':focus-visible')) item.scrollIntoView({ inline: 'nearest', block: 'nearest' });
}
