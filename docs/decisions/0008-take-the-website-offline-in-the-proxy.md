---
status: accepted
date: 2026-12-24
decision-makers: Juan C. Yamacho H.
---

# Take the website offline in the proxy and keep its release running

## Context and Problem Statement

An administrator sometimes needs to close the website to visitors and to open it again later, for example because it shows something wrong or because it is not ready for the public.

An installation always tries to serve its website. The deployer starts the active release with the container, and a deploy or a rollback starts another release, checks its health and sends the traffic to it. A restore stops the release, replaces the database and starts the release again. When no release answers, the proxy sends visitors to a maintenance page.

How does an administrator close the website, so that it stays closed until an administrator opens it?

## Decision Drivers

* The website closes in seconds, also while a deploy or a restore runs.
* Nothing that the agent can do through its commands opens a website that an administrator closed.
* Deploys, rollbacks and restores keep working, so that a problem can be fixed while the website is closed.
* The website opens again without a risk that its release does not start.

## Considered Options

* Close the website in the proxy
* Stop the active release

## Decision Outcome

Chosen option: "Close the website in the proxy", because it closes the website at once and does not change how releases start, are checked and are replaced.

* While the website is offline, the proxy sends its pages and its images to the deployer, which answers with a page that says that the site is closed.
* The state is stored on the volume, where the agent cannot write. It continues after a deploy, a rollback, a restore and a restart.
* Only the panel changes the state. The agent's commands show it.
* The auth server keeps answering on the website's host.

### Consequences

* Good, because an administrator can close the website while a deploy or a restore runs, without waiting for it.
* Good, because a release published while the website is offline passes the same health check as any other, so a broken release is found before the website opens.
* Good, because the website opens again as fast as it closes: its release is already running.
* Bad, because the release keeps its memory while nobody can visit it.
* Bad, because the background tasks of the app continue and can change data.
* Bad, because a connection that was open before the change can continue until it closes.
* Bad, because a visitor can still create an account through the auth server's API when registration is open.

### Confirmation

* Automatic tests check that no route of an offline website leads to the release or to its images, that a new release does not open it, and that a release change at the same moment does not either.
* Automatic tests check that the state continues after a deploy and after a restart of the deployer.

## Pros and Cons of the Options

### Close the website in the proxy

* Good, because the proxy already sends visitors to a page of the deployer when no release answers.
* Good, because the change is one more input of the proxy's configuration.
* Bad, because the app does not stop.

### Stop the active release

* Good, because it frees the memory of the release.
* Good, because the app cannot change data while it is stopped.
* Bad, because a deploy, a rollback, a restore and the start of the container all start a release, so each of them needs a second behavior for a closed website.
* Bad, because the administrator must wait for a running deploy or restore, or interrupt it.
* Bad, because the release must start and become healthy again before the website opens, and it can fail.

## More Information

Revisit this decision if administrators need to free the memory of the website or to stop every change to its data.
