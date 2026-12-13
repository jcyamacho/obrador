export type CappedBody = { kind: "ok"; bytes: Uint8Array<ArrayBuffer> } | { kind: "too_large" };

/**
 * Reads a request body up to `maxBytes`. As soon as more arrives, it stops
 * reading, cancels the stream and reports `too_large`, so an oversized upload
 * is never held in memory past the cap.
 */
export async function readCappedBody(
  body: ReadableStream<Uint8Array> | null,
  maxBytes: number,
): Promise<CappedBody> {
  if (body === null) {
    return { kind: "ok", bytes: new Uint8Array(0) };
  }

  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      return { kind: "too_large" };
    }
    chunks.push(value);
  }

  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { kind: "ok", bytes };
}

/** True when a declared `Content-Length` is already over the cap, before any byte is read. */
export function declaresTooLarge(headers: Headers, maxBytes: number): boolean {
  const declared = Number(headers.get("content-length") ?? 0);
  return Number.isFinite(declared) && declared > maxBytes;
}
