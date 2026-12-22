interface LocationChange {
  /** The page being left. Undefined while the first page of the document loads. */
  fromLocation?: unknown;
  pathChanged: boolean;
}

/**
 * Whether a navigation animates, in the form that the router's `defaultViewTransition` expects: a
 * list of transition types, or `false` for no animation. Only a move to another page animates. A
 * new search or page number in the URL and a reload of the page's data update the page in place.
 *
 * `animatedByBrowser` is true when the browser has already moved the page itself, as it does for a
 * swipe back on a phone. A second animation would then replay the move.
 */
export function pageTransitionTypes(
  { fromLocation, pathChanged }: LocationChange,
  animatedByBrowser: boolean,
): string[] | false {
  const isNavigation = fromLocation !== undefined && pathChanged;

  return isNavigation && !animatedByBrowser ? [] : false;
}
