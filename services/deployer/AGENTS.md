# Agent guide: deployer

These rules add to the root `AGENTS.md`. They apply to the deployer, its panel and the `obrador`
CLI.

## Hono and Bun first

- Before you write a helper, a middleware or a parser, and before you add a dependency, check
  whether Hono or Bun already provides the piece. If one of them does, use it. Code that repeats
  what they provide is code that this project must maintain.
- Check the piece in the installed version: read its type declarations under `node_modules`, or
  the documentation of that version. Both projects change faster than what you remember of them.
- Do not use an API that the installed version marks as deprecated. Use the replacement that its
  declaration names.
- If the built-in piece does not cover the case, keep the custom code and say in your final
  response which built-in you checked and what it lacks.
- If the built-in piece is weaker on a rule of `docs/security.md`, stop before you replace
  anything. Tell the user what the built-in does not enforce, and let the user choose.

## Small files

- A file holds one concern. A new page, a new family of components or a new concern gets its own
  file. Do not add it to a file that already holds something else.
- When several files share a concern, put them in a folder named after it.
- Each page of the panel has its own file in `src/panel/pages/`.
- Styles live in `.css` files, which the code imports as text. Do not write CSS in a TypeScript
  string.

## The panel

- The panel runs no client-side script, and its content security policy forbids scripts. Do not
  add a script and do not loosen that policy. If a feature seems to need a script, stop and ask
  the user.
- A part of a page that must update by itself is a document of its own. The page shows it in a
  frame, and the document reloads itself.
- An action is a `POST` that answers with a redirect to the page that shows its result. The next
  page shows the result once, as a notice. The only exception is a result that must not be
  stored, such as a one-time link: its `POST` answers with the page.
- Controls keep their place. In every state of a card, each control stays in the same position. A
  state changes how a control looks, not where it is. In the card of a part that turns on and
  off, the links that open the part stay on the left, and the control that turns it on or off
  stays on the right.
- A card has at most one button in the primary color: the action that is useful in the card's
  current state.
- A person must be able to tell a state or an action without reading its label. Give each one a
  shape, a color or an icon as well. Take icons from the panel's shared icon set, and draw a
  missing icon in the same outline style.
- A link that leaves the panel for a part of the installation opens a new tab, so the panel stays
  open. Use the panel's shared link component for it.
- A confirmation must not move the rest of the page. It covers the card that asked for it, and the
  button that confirms takes the place of the control that asked.
- Do not ask for confirmation of a choice that is already in force.
- No test sees layout. After a visual change, look at the rendered page at a desktop width and at
  a phone width. If you cannot, report the change as unverified.
