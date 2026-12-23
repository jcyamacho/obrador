---
name: update-from-template
description: How to bring improvements and fixes from a newer Obrador template into this website without losing the website's own work. Read when the user asks what is new in Obrador, says that they updated the Obrador image, or asks to update the website from the template or from the Obrador repository.
---

# Bring in changes from a newer Obrador template

This website started as a copy of the Obrador template. An update of the Obrador image replaces
the services around the website, but it does not change the website's code. The image also
contains the template of its version, in `/opt/obrador/template`. With this skill you find what
that template has and the website lacks, add what the user chooses, and record what was reviewed.

If you are reading this file inside the website's repository, read
`/opt/obrador/template/.agents/skills/update-from-template/SKILL.md` instead when it exists. It
belongs to the installed image, so it can be newer.

Take template code only from `/opt/obrador/template`. The Obrador repository on GitHub can be
ahead of the installed image, and its code can need services that this installation does not have.

## 1. See what changed in the template

Start on `main` with everything committed. If the working tree has changes that you did not make,
ask the user what to do with them.

```sh
sh /opt/obrador/template/.agents/skills/update-from-template/take-template.sh
```

The script commits the installed template to the branch `obrador-template`, and lists the files
that changed in the template since the last review. The first time, it lists the changes since the
website was made. It does not touch `main` or the working tree, and you can run it again. Never
work on that branch yourself.

- If it says that every change was reviewed, tell the user and stop.
- If it exits with code 2, the repository did not start from the template. Follow "When there is
  no common start" below.

Read all the changes, and the record of the last review, which names what the user left for later:

```sh
git diff main...obrador-template
git log -1 --format=%B --grep="^chore: record the review of the Obrador template" main
```

## 2. Compare with the website

Group the changes into improvements, such as "sign-in forms recover when the connection fails".
For each one, look for it in the website's code as it is today, and decide:

- **Already there.** The website does the same, perhaps with other names, other files or another
  design. An agent can have added it by hand before the first review, so also read the commits
  that mention Obrador or the template: `git log --oneline -i --grep=obrador --grep=template`.
- **Partly there.** The website has an earlier or incomplete form of it. Name what is missing.
- **Missing.** The website has the part that it improves, or would gain a new feature.
- **Does not apply.** The website removed or replaced that part, and the replacement does not have
  the same problem.

Decide from the behavior of the code. A file with the same name can lack the fix, and a file with
another name can have it.

## 3. Let the user choose

Show the user the whole list, including what you consider already there, so that they can correct
you. Describe each improvement as something the website would gain or fix, not as files. For those
that are missing or partly there, say what the user would notice, what it could break, and whether
you recommend it. Put them in this order:

1. Fixes for security and data loss, and changes that the appliance needs, such as those in the
   health check, the scripts of `package.json`, the Bun version, the auth client or the image
   helper. Recommend these.
2. New features, and fixes in pages that the website uses.
3. Changes in appearance and text. The website has its own design, so recommend one only when it
   fits.

Wait for the answer before you change anything. If the user already left the choice to you, follow
your recommendation and report the whole list at the end. If the user wants nothing, go to step 5.

## 4. Add what the user chose

Never merge `obrador-template` in the usual way, and do not copy the whole template over the
website. Either one brings in what the user did not choose, and adds again what the website already
has under other names.

Add one improvement at a time, with its tests, as a change that belongs to this website:

- A file that the website does not have, or never changed, can come from the template as it is.
  The website never changed it when `git diff obrador-template...main -- <path>` prints nothing.

  ```sh
  git restore --source=obrador-template -- <path>
  ```

- In every other file, read what the template changed with
  `git diff main...obrador-template -- <path>`, and write that change into the website's code.
  Keep the website's design, texts, names and structure.
- **Schema.** Add to `src/db/schema.ts` only the new tables and columns that the improvement needs.
  Keep every one that the website has, also those that the template removed: they can hold the
  live site's data. Then follow the `drizzle-migrations` skill to generate the website's own
  migration. Never take a file of `drizzle/` from the template: its numbers clash with the
  website's, and a deploy skips a migration that is older than the last one that ran. If a
  migration of the template changes rows, write the same change as a data migration.
- **Dependencies.** Set the template's versions in `package.json` for the packages that the
  improvement needs, keep the website's own packages, and run `bun install`. Never take `bun.lock`
  from the template. When the template has another Bun version, always recommend its
  `packageManager` and `@types/bun`, because they match the Bun of the image.
- **`AGENTS.md` and the skills.** Bring in the rules that describe what you added. Keep the
  website's own rules, and add no rule for something that the website does not have.

Then check the result:

1. Run `bun run db:migrate` if there is a new migration, then `bun fmt`, `bun run check` and
   `bun run build`.
2. If dependencies or `vite.config.ts` changed, run `obrador preview restart`.
3. Look at the changed pages in the preview, and at the website's most important pages.
4. Commit to `main`. Several commits are fine.

## 5. Record the review

Do this last, when the chosen changes are committed, and also when the user chose nothing:

```sh
git merge -s ours obrador-template \
  -m "chore: record the review of the Obrador template" \
  -m "Added: <the improvements you added>" \
  -m "Already there: <those the website had>" \
  -m "Declined: <those the user does not want, and why>" \
  -m "Later: <those the user wants to decide another time>"
```

This merge changes no file. It tells git that the template was reviewed up to here, so the next
time the script lists only newer changes. `-s ours` is what keeps the files as they are: never
leave it out. Offer what is under "Later" again in the next review, and copy it into the next
record if it is still open.

Tell the user what you added, what you left out, and that it is ready to review in the preview. As
with every change, publish only when the user asks.

## When there is no common start

If the script exits with code 2, git cannot tell what changed in the template. Compare the two
directly, and follow steps 2 to 4 with the files in `/opt/obrador/template`. Leave out step 5:

```sh
git diff --no-index --stat src /opt/obrador/template/src
```

Tell the user that the next update will need the same comparison.
