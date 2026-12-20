# Agent guide: services

These rules apply to every service in this folder.

## Tests and imports

- Tests live in `tests/`, next to `src/`, and mirror its folders: `tests/<path>/<name>.test.ts`
  tests `src/<path>/<name>.ts`. A test file that covers a whole folder goes in the mirrored
  folder. Test helpers also live in `tests/`, and no test file lives in `src/`.
- The `@/` alias points to `src/`. Use it for every import whose target is outside the importing
  file's folder: write `@/<path>.ts`, never `../<path>.ts`. Use `./` for the same folder and the
  folders below it. Keep the file extension, `.ts` or `.tsx`, in every import.
- Tests import the code under test through `@/`. They import test helpers by relative path,
  because the alias reaches only `src/`.

## Bun, Zod and Hono first

- Before you write a helper, a middleware or a parser, and before you add a dependency, check
  whether Bun, Zod, or Hono in a service that uses it, already provides the piece. If one of
  them does, use it. Code that repeats what they provide is code that this project must
  maintain.
- Check the piece in the installed version: read its type declarations under `node_modules`, or
  the documentation of that version. These projects change faster than what you remember of them.
- Do not use an API that the installed version marks as deprecated. Use the replacement that its
  declaration names.
- If the built-in piece does not cover the case, keep the custom code and say in your final
  response which built-in you checked and what it lacks.
- If the built-in piece is weaker on a rule of `docs/security.md`, stop before you replace
  anything. Tell the user what the built-in does not enforce, and let the user choose.
