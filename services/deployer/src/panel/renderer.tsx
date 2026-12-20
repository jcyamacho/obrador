import { jsxRenderer } from "hono/jsx-renderer";
import { Page, type Shell } from "./layout.tsx";

declare module "hono" {
  interface ContextRenderer {
    (content: string | Promise<string>, props?: { shell: Shell }): Response | Promise<Response>;
  }
}

// Puts a page of the panel in its shell. A document that comes without a shell is whole already.
export const documents = jsxRenderer(({ children, shell }) => {
  if (shell === undefined) return <>{children}</>;
  return <Page shell={shell}>{children}</Page>;
});
