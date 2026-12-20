---
status: accepted
date: 2026-12-20
decision-makers: Juan C. Yamacho H.
---

# Let a product shape its sign-in by giving the website its own pages that call the auth server's API

## Context and Problem Statement

An installation has one auth server for all its hosts. The agent cannot change the auth server. So an administrator can still sign in and reach the agent after the agent breaks the website.

The website is the product that the installation's owner builds with the agent. Its visitors sign in, register and recover their password there. A product may need those steps to match its design and wording, to ask for other fields, or to follow another order. The agent makes every other change to the website, but it cannot change a page that the auth server serves.

Who serves the pages where a visitor of the website signs in, registers and manages a password?

## Decision Drivers

* A product can shape its sign-in and registration: design, text, fields and steps.
* The agent can make that change itself, like any other change to the website.
* An administrator can sign in and reach the agent while the website is broken.
* Which code handles a password before it reaches the auth server.
* The number of sign-in pages to maintain and keep consistent.

## Considered Options

* Auth server's pages for every host
* Auth server's pages with configurable branding
* Website's own pages that call the auth server's API

## Decision Outcome

Chosen option: "Website's own pages that call the auth server's API", because it is the only option in which the agent can give a product the sign-in that the product needs, and an administrator can still sign in when the website is broken.

* The website has its own pages for signing in, registering, recovering a password and changing a password. They are part of the website, so the agent can change them. They call the auth server's API from the browser, on the website's own origin.
* The website sends a visitor who must sign in to its own sign-in page.
* The auth server keeps its own pages for the same steps. The proxy protects three hosts: the agent's interface, the panel and the preview. When one of them requires a sign-in, the proxy sends the person to the auth server's pages. Those pages do not depend on the website.

### Consequences

* Good, because the agent can redesign or extend sign-in and registration without changing the auth server.
* Good, because an administrator can still sign in on the protected hosts when the website does not start or its sign-in page is broken.
* Bad, because there are two sets of sign-in pages. A change to how people sign in, such as a new sign-in method, must reach both.
* Bad, because a password typed on the website passes through code that the agent writes. That includes an administrator's password. The agent could change those pages to record the password. So the installation must not rely on a password that works on the website to keep the agent out of a function.
* Bad, because a page of the website cannot enforce a rule about who may sign in or register. The agent can change the page, and a visitor can call the API without the page. For example, hiding the registration form does not close registration. The auth server's API must enforce every such rule itself, as it does when registration is closed.
* Bad, because an update replaces the auth server but not the website. The pages of an existing website then call a newer auth server, so its API must stay compatible with them.
* Neutral, because the website's host has two sign-in pages: the website's own page, and the auth server's page under the auth server's path.

### Confirmation

Inspected on 20 December 2026, by reading the code and without running it:

* The starting website has its own pages for sign-in, registration, password recovery and password change. They call the auth server's API through its browser client. The website redirects a visitor who is not signed in to its own sign-in page.
* The auth server serves its own pages for the same steps. When the proxy asks it about a request from a person who is not signed in, the auth server redirects that person to its sign-in page on the same host.
* The auth server's API refuses a registration while registration is closed.

Planned, not yet done:

* On an installation, stop the website and check that an administrator can still sign in on the agent's host.

## Pros and Cons of the Options

### Auth server's pages for every host

The website sends every visitor who must sign in to the auth server's pages and has no sign-in pages of its own.

* Good, because there is one set of pages, and it always matches the auth server.
* Good, because a password never passes through code that the agent writes.
* Bad, because every product has the same sign-in and registration. The agent cannot change their design, text, fields or steps.

### Auth server's pages with configurable branding

The same as the first option, but the auth server also reads a logo, colors and texts from the installation's configuration.

* Good, because a password never passes through code that the agent writes.
* Good, because a product can make the pages carry its name and colors.
* Bad, because a product can change only what the configuration allows. Other fields or steps need a change to the auth server, which the agent cannot make.
* Bad, because the auth server needs a branding feature that must be maintained.

### Website's own pages that call the auth server's API

* Good, because the pages are part of the website, so a product can shape them without limits set in advance.
* Good, because the auth server's own pages remain available for the protected hosts.
* Bad, because of the second set of pages, and because passwords typed on the website pass through code that the agent writes.

## More Information

This record documents a decision that was made before the decision log existed. Its owner gave the reason on 20 December 2026: the final product may want a sign-in and a registration of its own, and the agent cannot modify the auth server.

Because of the consequence about passwords, a function that the agent must not reach needs a credential that is never typed on the website.

Revisit this decision if products need a way to sign in that the auth server's API does not offer, or if an installation must keep an account's password away from the agent.
