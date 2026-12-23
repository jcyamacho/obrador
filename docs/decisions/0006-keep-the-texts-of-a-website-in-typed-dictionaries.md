---
status: accepted
date: 2026-12-23
decision-makers: Juan C. Yamacho H.
---

# Make a website translatable by keeping its texts in typed dictionaries of its own

## Context and Problem Statement

Every installation starts from the same website, which is written in English. It has a home page and pages to sign in, to manage an account and to administer users. The agent then turns it into the product of the installation's owner. That product can need another language, or several languages at the same time.

The agent makes the translation, and later it adds texts to a website that already has several languages. A text that is missing in one language is easy to overlook, because the page still works in the others. The agent depends on the automatic check of the website to find such mistakes.

Most websites have one language. They must not become slower or harder to change because others have several.

Where does a website keep its texts, so that the agent can translate it and add languages without leaving a text out?

## Decision Drivers

* The automatic check of the website fails when a language lacks a text.
* The agent can add or change a text in few steps, without a tool that must run first.
* The amount of JavaScript that a visitor downloads.
* What a website with one language pays for the possibility of more.
* Support for plurals, dates, numbers and texts with links in them.
* The dependencies and the code to maintain.

## Considered Options

* Texts in the pages
* Typed dictionaries of its own
* use-intl
* Paraglide JS

## Decision Outcome

Chosen option: "Typed dictionaries of its own", because the type check finds a missing text without a library or a step that generates code, and it adds the least JavaScript of the options that support several languages.

* A website has one dictionary for each language: a TypeScript object with every text, grouped by the page or the feature that shows it. The first dictionary defines the type, and every other dictionary must have that type.
* A text that holds a value is a function. A text with a link or other element in it takes that element as a parameter, so that each language can put it in its own place.
* Pages, form validation and error messages read their texts in the same way.
* The starting website has one language. A website adds others only when its owner asks for them.

### Consequences

* Good, because the check of the website fails when a language lacks a text, or when a page uses a text that does not exist.
* Good, because all the texts of a website are in one place, so the agent can translate them without searching through the pages.
* Good, because adding a language later does not require a change to every page that shows a text.
* Bad, because the check cannot see a text that is present but was left in the original language. Somebody must compare the dictionaries.
* Bad, because a visitor downloads the texts of every language of the website, not only those of the language that the page shows.
* Bad, because plurals, dates and numbers have no message format. The website must write those rules with the `Intl` functions of the platform.
* Bad, because translators who work with common formats, such as JSON, cannot use the dictionaries directly.
* Neutral, because a dictionary does not cover content that is stored in the database, or the emails and pages of the auth server.

### Confirmation

Checked on 23 and 24 December 2026:

* After the texts of the starting website moved to a dictionary, 12 addresses showed the same text as before, signed out and signed in. The JavaScript of the website grew from 252,960 to 254,578 bytes, compressed with gzip.
* The type check failed after one text was removed from the dictionary.
* In a copy of the starting website with part of the texts in Spanish, the page, its links and the message for a wrong password followed the language of the address.

## Pros and Cons of the Options

The figures for the last three options come from prototypes that put the sign-in page, some error messages and the page for an unknown address in English and Spanish. The same website without translations had 252,966 bytes of JavaScript, compressed with gzip. Each of the three prototypes answered 200 simultaneous requests in the right language.

### Texts in the pages

Each page contains its own texts, in the only language of the website.

* Good, because there is nothing to learn or to maintain, and a text is next to the element that shows it.
* Bad, because to translate the website, the agent must find every text in every page, and no check finds the ones that it missed.
* Bad, because a second language requires a change to every page that shows a text.

### Typed dictionaries of its own

* Good, because the type check fails when a language lacks a text.
* Good, because it adds 775 bytes to the prototype, and no dependency.
* Good, because the texts are TypeScript, which the agent already writes in the rest of the website.
* Bad, because the project must document the conventions itself, and has no public documentation to rely on.
* Bad, because plurals, dates and numbers need code in the website.

### use-intl

The library that next-intl is built on, version 4.16.2, with the messages in TypeScript.

* Good, because it includes plurals, dates, currencies and texts with links in them.
* Good, because it has extensive public documentation.
* Good, because the type check fails when a language lacks a text.
* Bad, because it adds 11,865 bytes to the prototype. Preparing the messages at build time reduces that to 3,110 bytes, but outside Next.js it needs a build plugin that the project would have to write.
* Bad, because its React hook does not work outside components, so page titles, form validation and error messages need a second way to read a text.
* Neutral, because it does not handle an address for each language, so that code is needed as with the dictionaries.

### Paraglide JS

A compiler that turns message files into functions, version 3.5.1.

* Good, because it adds 1,601 bytes to the prototype.
* Good, because it handles an address for each language, and its messages are in JSON.
* Bad, because the check does not fail when a language lacks a text.
* Bad, because it must generate code before the type check and the tests can run, and its default output did not work with the test runner.
* Bad, because it added 208 MB of installed packages, measured on macOS.

## More Information

Revisit this decision if many websites need several languages with complex plurals or formats, if translators must work on the texts with their own tools, or if the texts of all the languages become a significant part of what a visitor downloads.
