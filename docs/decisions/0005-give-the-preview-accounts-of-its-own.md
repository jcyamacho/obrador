---
status: accepted
date: 2026-12-23
decision-makers: Juan C. Yamacho H.
---

# Give the preview its own accounts in a separate database

## Context and Problem Statement

The coding agent checks its work in the live preview. To check a page for signed-in users, it needs an account, and to check the website's administration pages, it needs an account of an administrator.

The preview and the website share their accounts. An administrator's account also opens the agent and the panel, where a person approves releases, so the agent must never have one. The agent can use a normal account only if a person creates it and hands it over. As a result, pages for signed-in users can be published although nobody has seen them in the preview.

The shared accounts also give the preview power over the website. An administrator who signs in to the website in the preview works on real users there, through code that nobody has reviewed. That code can copy the session and use it on the other hosts.

How can the agent use the previewed website as a normal user and as an administrator, without any power over the website, the agent's host or the panel?

## Decision Drivers

* An account of the preview gives no access to the agent's host, the panel, the website's accounts or the website's images.
* The agent gets the accounts, and can reset them, without help from a person.
* From outside the installation, only an administrator can reach the preview and its accounts.
* The preview uses the real sign-in, registration, user administration and image upload.
* Websites that already exist keep working, because an image update does not change them.
* An installation stays one small container.

## Considered Options

* Separate accounts in the same auth server
* Separate auth server for the preview
* Test accounts among the website's accounts
* Simulated user in the website's code
* Shared accounts with a test user that a person creates

## Decision Outcome

Chosen option: "Separate accounts in the same auth server", because the preview's accounts then do not exist for the rest of the installation, and this costs neither another process nor a change that existing websites must make.

* The auth server keeps the preview's users, sessions and settings in a second database, which the agent cannot open. The host of each request decides which database serves it. This holds for every operation: sign-in, session lookup, user administration, temporary passwords and the registration switch.
* The preview has its own signing secret. Neither side accepts a cookie or an email link that was signed for the other.
* The website's accounts accept no request that comes from a page of the preview, and the preview's accounts accept none from the other hosts.
* Every installation with a preview has two test accounts, a normal user and an administrator. Their passwords are random and different in each installation.
* From outside the installation, every address of the preview's host requires the preview pass, including sign-in, user administration and images. The only exception is the address that gives the pass. The agent works inside the installation, where it reaches the preview without a pass.
* The agent reads the test accounts, and resets all accounts of the preview, with the command that it already uses to act on the installation. An administrator sees the same accounts in the panel.
* Registration in the preview has its own switch, which starts closed. The test administrator can open it.
* The way to get the preview pass does not change. It still depends on an administrator's session on the agent's host, which comes from the website's accounts.

### Consequences

* Good, because the agent can check every page for signed-in users, including the administration pages, before it publishes them.
* Good, because a mistake in the preview's user administration cannot block, delete or promote a real user.
* Good, because administrators no longer type their real password in the preview, and the preview's code no longer sees the list of real users.
* Good, because nobody on the internet can try passwords against the test accounts, or register in the preview.
* Good, because sign-in, registration, user administration and images work in the preview of existing websites without a change: those requests already tell the auth server that they belong to the preview.
* Bad, because an existing website reads whether registration is open without naming its host. Until its agent adds the host to that request, its pages in the preview show the setting of the website, although the auth server applies the preview's.
* Bad, because the accounts of the website no longer work in the preview. A person who wants to sign in there must use a test account or register.
* Bad, because the preview's images and the links in its emails open only in the browser of an administrator.
* Bad, because rows in the development database that belong to a real account stay linked to its id. The agent must move them to a test account, or create the data again.
* Bad, because the separation depends on the auth server choosing the right database for every operation. A new operation that ignores the host would act on the website's accounts.
* Neutral, because the two test accounts are the only ones that a reset creates. Other accounts of the preview are lost, and backups do not include them.
* Neutral, because an agent that acts against an administrator still has other ways to do it. The website's own code runs in the administrator's browser, and with one sign-in for all hosts, the browser also sends the administrator's session to the preview.

### Confirmation

Automated tests of the auth server with two real databases will cover these cases:

* The session of the test administrator, also under the cookie name of the other hosts, does not open the agent's host or the panel, and is not a session on the website's host.
* User administration, temporary passwords and the registration switch on the preview's host change nothing in the website's accounts.
* A request from a page of the preview cannot use an administrator's session on the website's host.
* An account of the website cannot sign in to the preview, and the preview pass still works.
* A reset restores both test accounts after the test administrator deleted, blocked or demoted them.

A test of the media service will check that the test administrator cannot list, upload or delete images of the website.

A test of the running appliance will check that a request from outside without the pass cannot reach the preview's sign-in, user administration or images. It includes requests that name the preview's host only in a forwarded header.

## Pros and Cons of the Options

### Separate accounts in the same auth server

* Good, because no rule has to tell test accounts from real ones: a lookup in one database cannot find the accounts of the other.
* Good, because the auth server already treats the preview's host as a case of its own.
* Good, because a second database in the same process needs almost no memory.
* Bad, because an error in the auth server can affect both sets of accounts.

### Separate auth server for the preview

A second process of the auth server serves only the preview.

* Good, because the process for the preview does not open the website's accounts at all.
* Bad, because it adds about 75 MB of memory, also while nobody uses the preview.
* Bad, because existing websites and the media service know only one address of the auth server, so something must still choose by host.

### Test accounts among the website's accounts

The shared database marks some accounts as valid only on the preview's host.

* Good, because the installation keeps one database, and people keep using their own account in the preview.
* Bad, because a test administrator could administer the real users, unless every operation of the authentication library filters them. An upgrade of the library can add an operation without that filter.
* Bad, because the test accounts appear in the website's list of users and in its backups.

### Simulated user in the website's code

The website's development code pretends that a chosen user is signed in.

* Good, because the auth server and the proxy do not change.
* Bad, because user administration and image upload still need a real session, so those pages do not work.
* Bad, because existing websites do not get it, and a mistake could publish code that skips the sign-in.

### Shared accounts with a test user that a person creates

* Good, because it needs no work in the appliance.
* Bad, because nobody can safely give the agent an administrator's account, so it cannot check the administration pages.
* Bad, because each installation depends on a person to create the account and give the password to the agent.

## More Information

This decision builds on [ADR-0004](0004-open-the-preview-with-a-pass-that-is-not-the-website-session.md), which separates the access to the preview from the session of the website there. That decision stays valid. Only its note that the preview and the website share their accounts would no longer apply.

The memory figures come from a measurement on macOS with Bun 1.5.0. The process with the auth server's code and one database used about 75 MB, and a second database did not increase it measurably.

Revisit this decision if the agent and the website move to separate containers, because a separate auth server for the preview would then be a natural part of that split. Revisit it also if people need their own account in the preview.
