import type { JSX } from "hono/jsx/jsx-runtime";
import { ReleaseId } from "./release-id.tsx";

// The owner reads versions, not commit hashes: the image's own release has a name.
export function VersionName({ id }: { id: string }): JSX.Element {
  if (id === "seed") return <>Starting version</>;
  return (
    <>
      Version <ReleaseId id={id} />
    </>
  );
}
