# Agent guide: deployer

These rules apply to the deployer, its panel and the `obrador` CLI.

## Small files

- A file holds one concern. A new page, a new family of components or a new concern gets its own
  file. Do not add it to a file that already holds something else.
- When several files share a concern, put them in a folder named after it.
- Each page of the panel has its own file in `src/panel/pages/`.
- Styles live in `.css` files, which the code imports as text. Do not write CSS in a TypeScript
  string.

## The panel

- The panel runs one client-side script, which is built from `src/panel/browser/`. The content
  security policy names it by its hash and forbids every other script. Do not add another script,
  an inline event handler or another source to that policy. If a feature seems to need one, stop
  and ask the user.
- The server renders every page. In the browser, the script renders again, with the same
  components, the parts that change by themselves or need state, such as a copy button. Do not
  build or replace HTML by hand.
- Keep the state of a browser component in signals from `hono/jsx/signal`, not in hooks such as
  `useState`. Create a signal inside its component or in the entry point of the script, never at
  the top level of a module that the server also loads, because all requests would share it.
- A component that runs in the browser receives plain data that survives JSON, and imports only
  types from the modules of the server. A value import can pull a server library into every page.
- The page and the live answers must give the script the same data. A live answer must not use up
  a notice or a one-time link.
- While an admin points at a control or has a confirmation open, an update must not move or
  replace a control. Never update a diff that is shown with the buttons that approve it, and never
  reload a page with text fields.
- An action must work without the script.
- An action is a `POST` that answers with a redirect to the page that shows its result. The next
  page shows the result once, as a notice. An action never answers with a page of its own,
  because a reload would send the form again. A result that must not be stored in the browser, such as a one-time
  link, waits in the deployer's memory, and the browser gets only a random id for it.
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
- No test sees layout or runs the script. After a visual change or a change to the script, look at
  the rendered page at a desktop width and at a phone width. If you cannot, report the change as
  unverified.
