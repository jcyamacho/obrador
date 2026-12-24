// How far from the end still counts as the end: a browser can round the position.
const MARGIN_PX = 8;

function isAtEnd(element: Element): boolean {
  return element.scrollHeight - element.clientHeight - element.scrollTop <= MARGIN_PX;
}

/**
 * Keeps the text that `container` shows in a `pre` scrolled to its end while the text grows. An
 * admin who scrolls up stops that, and starts it again by scrolling back to the end.
 */
export function followEnd(container: HTMLElement): void {
  let following = true;

  // A scroll event does not bubble, so the container listens while the event travels down.
  container.addEventListener(
    "scroll",
    ({ target }) => {
      if (target instanceof HTMLPreElement) following = isAtEnd(target);
    },
    { capture: true, passive: true },
  );

  const observer = new MutationObserver(() => {
    if (!following) return;
    const text = container.querySelector("pre");
    text?.scrollTo({ top: text.scrollHeight });
  });
  observer.observe(container, { childList: true, characterData: true, subtree: true });
}
