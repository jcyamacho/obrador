// For editors, which type check with TypeScript's language server. `bun check` already knows
// that a file imported with `type: "text"` is a string.
declare module "*.css" {
  const content: string;
  export default content;
}
