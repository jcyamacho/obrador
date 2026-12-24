// A release id as a person reads it: the start of the commit SHA, or the word `seed` in full. It is
// apart from the checks of a release id because the panel's pages also run in the browser, which
// must not download the library that those checks use.
export function shortId(id: string): string {
  return id.slice(0, 10);
}
