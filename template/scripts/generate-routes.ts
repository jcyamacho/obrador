import { resolveConfig } from "vite";

// TanStack Start writes src/routeTree.gen.ts while Vite resolves its configuration, so the type
// check gets an up-to-date route tree without a build or a dev server.
await resolveConfig({}, "build");
