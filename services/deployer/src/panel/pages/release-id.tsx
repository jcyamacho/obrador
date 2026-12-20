import type { JSX } from "hono/jsx/jsx-runtime";
import { shortId } from "@/release-id.ts";

export function ReleaseId({ id }: { id: string }): JSX.Element {
  return <code title={id}>{shortId(id)}</code>;
}
