// The address of a page on one of the installation's hosts, for text that is read outside a
// browser. Obrador is served over HTTPS, except on `localhost` names, which reach the reader's
// own machine.
export function publicUrl(host: string, path: string): string {
  const name = host.replace(/:[0-9]+$/, "").toLowerCase();
  const local = name === "localhost" || name.endsWith(".localhost");
  return `${local ? "http" : "https"}://${host}${path}`;
}
