---
status: accepted
date: 2026-12-24
decision-makers: Juan C. Yamacho H.
---

# Keep the panel current with components that also run in the browser

## Context and Problem Statement

An administrator uses the panel to follow an installation and to act on it: to approve a release, to go back to an earlier one, or to stop the agent. The server renders every page, and each action is a form.

The panel must also work as a tool that stays open. An administrator expects it to show without a reload that a release waits for approval or that the agent stopped, and to copy a value such as a password with one click. Without a script, a page can only reload itself as a whole or show a part in a frame that reloads. No page can write to the clipboard.

The panel is also the place from which an administrator recovers from the agent's mistakes. It shows text that the agent wrote, such as diffs and logs, and it shares its origin with the agent's interface, which runs as the agent.

How does the panel show its current state and offer controls such as a copy button, without making it easier for the agent's text to act as the administrator?

## Decision Drivers

* A change of state appears without a reload, and does not disturb what the administrator is doing.
* Text that the agent wrote cannot run as code in the panel.
* The code is easy to understand and to extend, with few dependencies and build steps to maintain.
* The panel works when the website, the agent and the preview do not.

## Considered Options

* No script
* A script that replaces parts of the page
* Components in the browser with Hono
* React

## Decision Outcome

Chosen option: "Components in the browser with Hono", because the same components render a page on the server and keep it current in the browser, without a new dependency.

* The server renders every page. The page also carries, as data, the state that it was rendered with, and the script renders the parts that can change from that data.
* The script asks for the state every few seconds and keeps it in a signal. The components that read the signal update themselves. Hono's documentation recommends signals for new code, and its hooks get no new features.
* The content security policy names the script by its hash, so the browser runs that script and no other. The policy does not allow the panel's origin as a source of scripts, because the agent's interface has the same origin.
* The script asks again for each update instead of keeping a connection open. The proxy checks the administrator's session on each request, so a person who loses access stops receiving data at the next request.
* While the administrator points at a control or has a confirmation open, only the parts without controls change. The diff of a release that waits for approval never changes while it is shown.
* Actions remain forms that work without the script.

### Consequences

* Good, because an administrator sees a release that waits for approval on every page of the panel, and in the title of its tab.
* Good, because each part of a page has one implementation, which serves both the server and the browser.
* Good, because a new control with state of its own is one more component.
* Bad, because the policy no longer forbids every script. A mistake in the script itself can now affect the panel.
* Bad, because every page carries the script, which takes about 14 kB, compressed with gzip.
* Bad, because Hono does not reuse what the server rendered. The browser creates the parts that can change again when the page loads.
* Bad, because signals are experimental in Hono 5, so an update of Hono can change how they behave in a component.
* Bad, because an update can arrive a few seconds late, and an open panel sends requests all the time.
* Bad, because the server's tests do not render the components in a browser. A change to them, or an update of Hono, must be checked in a browser.
* Neutral, because the script is built when the panel starts, so the panel still has no separate build step.

### Confirmation

* An automatic test compares the hash in the policy with the script that each page carries.
* Automatic tests check that a page carries the same state that a later request returns, that such a request does not use up a message or a link that is shown only once, and which parts change while the controls are in use.
* A change to the script is checked in a browser at a desktop width and at a phone width.

## Pros and Cons of the Options

### No script

* Good, because the policy can forbid every script, so text that the agent wrote cannot run even if the panel fails to escape it.
* Bad, because a part that updates by itself must be a document in a frame, and the frame cannot follow the height of its content.
* Bad, because a page that reloads closes open menus and confirmations.
* Bad, because a copy button is not possible.

### A script that replaces parts of the page

The script asks the server for the rendered page and replaces each marked part that differs.

* Good, because the script is small: about 1 kB, compressed with gzip.
* Good, because it depends on no library in the browser.
* Bad, because the project must maintain the code that compares and replaces the parts, and the marks that connect it to the pages.
* Bad, because replacing a part loses what the administrator did in it, such as an open confirmation.
* Bad, because a control with state of its own, such as a copy button, changes the page by hand.

### Components in the browser with Hono

Hono, which already renders the pages, can also run components in the browser.

* Good, because it needs no new dependency, and the pages keep their components.
* Good, because an update changes only what differs, so the rest of the page keeps its state.
* Bad, because the state of a page must also travel as data.
* Bad, because the code that runs in the browser must not import what only the server needs.

### React

* Good, because it is well known and has many ready components.
* Good, because it can reuse what the server rendered.
* Bad, because it adds a dependency and a second way to write components, or the pages must move to it.
* Bad, because a minimal component takes about 66 kB, compressed with gzip.
* Bad, because it needs the same change of the policy, so it is not safer than the other scripts.

## More Information

* [Hono: Client Components](https://hono.dev/docs/guides/jsx-dom)
* [Hono: Signals](https://hono.dev/docs/guides/jsx-signal)
* [The discussion about the future of Hono's hooks](https://github.com/honojs/hono/issues/5706)

Revisit this decision if Hono removes signals or changes them so much that the components must be rewritten.
