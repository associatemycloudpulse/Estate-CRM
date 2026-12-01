/** Brings the list a summary card filtered into view; on a phone it sits below the cards. */
export function scrollToSection(ref) {
  // Wait one frame, so the filtered list is on the page before scrolling to it.
  requestAnimationFrame(() => ref.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' }));
}

/** Glides back to the top of the page, for example after saving a long form from its last button. */
export function scrollToTop() {
  document.scrollingElement?.scrollTo?.({ top: 0, behavior: 'smooth' });
}
