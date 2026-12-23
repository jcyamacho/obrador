---
status: accepted
date: 2026-12-23
decision-makers: Juan C. Yamacho H.
---

# Open the preview with a pass that is separate from the website's session

## Context and Problem Statement

Only an administrator can open the live preview, because it runs code that nobody has reviewed. The proxy asks the auth server before each request to the preview host, and the auth server looks for the session of an administrator.

The website in the preview uses the same auth server, and both checks read the same session cookie. So the session that opens the preview is also the session of the person who uses the website there. An administrator who signs out in the preview, or signs in as another user, can no longer open it. When one sign-in covers all hosts, the sign-out also applies to the website, the agent and the panel. An administrator can therefore see the preview only as an administrator, and cannot review what a visitor or a normal user sees.

How does an administrator open the preview without deciding who is signed in to the website there?

## Decision Drivers

* An administrator can use the previewed website signed out and as any user.
* Only an administrator can open the preview, and the access ends when the administrator signs out or is blocked.
* The website in the preview uses the real sign-in, registration and image upload.
* Websites that already exist keep working, because an image update does not change them.
* It works with one sign-in for all hosts and with one sign-in for each host.

## Considered Options

* Separate preview pass and website session
* Public preview
* Shared password in the proxy
* Impersonation of a user by the administrator
* Simulated user in the website's code

## Decision Outcome

Chosen option: "Separate preview pass and website session", because it is the only option that keeps the preview closed to everyone except administrators and lets the website there run with the real sign-in in every state.

* The proxy opens the preview host only to a browser that has a preview pass, which is a signed cookie of that host.
* A browser without a pass goes to the agent host, where the person proves to be an administrator. The agent host sends the browser back with a code that works once and for one minute. The preview host trades the code for the pass.
* The pass names the administrator's session on the agent host. The auth server checks that session and its role on every request, so the pass stops working when the session ends. The pass opens only the preview.
* The website's session on the preview host uses a cookie with its own name, which no other host receives.

### Consequences

* Good, because an administrator arrives at the preview as a visitor and can register, sign in as any user and sign out without losing access.
* Good, because signing out in the preview does not sign the administrator out of the other hosts.
* Good, because existing websites need no change: the auth server already chooses the cookie by the host of the request.
* Good, because one flow covers both sign-in configurations.
* Bad, because an administrator who wants to see an administrator's pages in the preview must sign in there once more.
* Bad, because the preview depends on the agent host to give the pass.
* Bad, because the previewed code can read the pass. The pass lets its holder open the preview, but not act as the administrator.
* Neutral, because the preview and the website still share their accounts. To see the preview as another user, a person needs a real account for testing.

### Confirmation

Automated tests of the auth server with a real database cover these cases:

* An administrator gets a pass and arrives signed out.
* Signing in as another user and signing out keeps the access.
* The administrator's own session cookie does not open the preview, and the pass does not open the agent host.
* The pass stops working when the administrator signs out or loses the role.
* A code works once, and only an administrator gets one.

## Pros and Cons of the Options

### Separate preview pass and website session

* Good, because access to the preview and identity on the website no longer affect each other.
* Good, because the access follows the administrator's session, with no other secret to manage.
* Bad, because the auth server gains a flow between two hosts and a second cookie to maintain.

### Public preview

* Good, because it needs no code.
* Bad, because anyone could use code that nobody has reviewed, and read the source files that a dev server serves.

### Shared password in the proxy

The proxy asks for a user name and a password with HTTP basic authentication, which does not use cookies.

* Good, because the proxy already supports it, and the website's session is free.
* Bad, because the installation gets one more secret, which people share.
* Bad, because the access does not end when an administrator is blocked.

### Impersonation of a user by the administrator

The auth server replaces the administrator's session with a session of the chosen user.

* Good, because the administrator does not need the user's password.
* Bad, because the replaced session is the one that opens the preview, so the preview refuses the administrator.
* Bad, because it does not show the signed-out state.

### Simulated user in the website's code

The website's development code pretends that a chosen user is signed in.

* Good, because the auth server and the proxy do not change.
* Bad, because the pages for signing in and the media service still see the administrator.
* Bad, because existing websites do not get it, and the agent can remove it.

## More Information

[ADR-0002](0002-give-the-website-its-own-sign-in-pages-over-the-auth-api.md) explains why the website has its own sign-in pages.

Revisit this decision if the preview gets accounts of its own, separate from the accounts of the website. The preview would still need a pass, but the website's session there would no longer come from the shared accounts.
