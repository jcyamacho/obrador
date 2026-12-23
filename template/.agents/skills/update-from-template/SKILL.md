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

Run `obrador status`, because you need the preview to check the result:

- If the preview is stopped, start it with `obrador preview restart`.
- If the preview is off, this installation has none. Tell the user that nobody can see the changes
  before they are published. Leave out the checks below that need the preview, and name them under
  "Not checked" in step 5.

Run every command of this skill from the root of the website's repository:

```sh
sh /opt/obrador/template/.agents/skills/update-from-template/scripts/take-template.sh
```

If the image does not have that file, run the website's own copy instead:
`sh .agents/skills/update-from-template/scripts/take-template.sh`.

The script commits the installed template to the branch `obrador-template`, and lists the files
that changed in the template since the last review. The first time, it lists the changes since the
website was made. It does not touch `main` or the working tree, and you can run it again. Never
work on that branch yourself.

- If it says that every change was reviewed, tell the user. Then read the record of the last review
  with the command below. If it names improvements under "Later" that the website still lacks, offer
  them, and add those that the user chooses as step 5 describes for them. Otherwise, stop.
- If it exits with code 3, the repository did not start from the template. Follow "When there is
  no common start" below.
- If it fails in any other way, show its message to the user and stop.

Otherwise, it puts each file in one of three groups:

- **Compare by hand.** The website and the template both changed it, or it needs care for another
  reason, such as the schema, the website's name or a file that the template removed. An earlier
  update that someone made by hand also counts as a change of the website.
- **The website does not have it or never changed it.** It can come from the template whole, if the
  user chooses the improvement that it belongs to.
- **Already the same in the website.** Nothing to do.

Then read what still differs, only in the files that the template changed. A line with `-` is what
the website has, and a line with `+` is what the template has:

```sh
git diff --no-renames main obrador-template -- $(git diff --name-only --no-renames main...obrador-template)
```

Many of the `-` lines are the website's own work. To see only what the template changed in one file,
use three dots: `git diff main...obrador-template -- <path>`. To see whether the website changed a
file itself or got it from an earlier update, read `git log --oneline main -- <path>`.

Read also the record of the last review, which names what the user left for later:

```sh
git log -1 --format=%B --grep="^chore: record the review of the Obrador template" main
```

Then read the commit messages of the template, before you group the changes. They say what a website
gains, why, and what must be added together. One commit can bring several improvements, and one file
can hold parts of several.

The script prints the address of the commits that belong to the installed image, when it knows it:

- If it also names the commit where the last review ended, read from the newest commit back to that
  one.
- If it does not, read only the commits of the files that still differ. Add the path of a file to
  the address to list them.
- If it prints no address, or you cannot open it, look for the reasons in the comments and the
  tests.

To see the files and the lines of one commit, add `.patch` to its address.

If the website has rules for its design, such as a `DESIGN.md` or a section of its `AGENTS.md`, read
them before you compare. They decide which changes in appearance and motion fit.

## 2. Compare with the website

Group the changes into improvements, such as "sign-in forms recover when the connection fails".
Start from the commit messages, and join the changes that correct or complete one another. For each
improvement, look for it in the website's code as it is today, and decide:

- **Already there.** The website does the same, perhaps with other names, other files or another
  design. An agent can have added it by hand before the first review, so also read the commits
  that mention Obrador or the template: `git log --oneline -i --grep=obrador --grep=template`.
- **Partly there.** The website has an earlier or incomplete form of it. Name what is missing.
- **Missing.** The website has the part that it improves, or would gain a new feature.
- **Better in the website.** The website solves it in a better way than the template. Keep the
  website's version, and tell the user what is better, so that they can report it to Obrador.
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
   helper. Recommend these. In the first review, also recommend this skill and the section of
   `AGENTS.md` about it.
2. New features, and fixes in pages that the website uses.
3. Changes in appearance and text. The website has its own design, so recommend one only when it
   fits.
4. General updates of packages, as one item of their own. A package that an improvement needs
   belongs to that improvement.

Say which improvements need another one, so that the user chooses them together. For example, a new
version of a package can need a new setting in `vite.config.ts`.

With the list, settle two more things:

- **Security fixes first.** If the website lacks one, offer to add and publish it before the rest. A
  deploy publishes all of `main`, so finish and commit that fix before you start another change.
- **Pages that need a session.** Say which states each change must be checked in: signed out, as a
  normal user or as an admin. `obrador preview accounts` gives you a user and an admin that exist only
  in the preview, so check those pages yourself. Never ask for an account or a password of the live
  site. If the command says that its action is unknown or that the auth server does not answer, ask
  the user to check those pages in the preview.

Wait for the answer before you change anything. If the user already left the choice to you, follow
your recommendation and report the whole list at the end. If the user wants nothing, go to step 5.

## 4. Add what the user chose

Never merge `obrador-template` in the usual way, and do not copy the whole template over the
website. Either one brings in what the user did not choose, and adds again what the website already
has under other names.

The appliance has no Python. When a script helps you edit several files, write it in TypeScript
and run it with `bun`.

Add one improvement at a time, with its tests, as a change that belongs to this website. Check it and
commit it before you start the next one, so that each can be undone alone:

- Take a file whole only when its direct diff, `git diff main obrador-template -- <path>`, has
  nothing but the change that you want. Check this also for the files in the script's second group,
  because one file can hold parts of several improvements:

  ```sh
  git restore --source=obrador-template -- <path>
  ```

  Then read the file as part of this website. Replace the name and the texts of the template. Check
  that its colors work in every theme of the website, that its motion follows the website's rules,
  and that every file it imports exists here.
- **Texts.** The template keeps its texts in `src/i18n/en.tsx`. When the website has `src/i18n/` too,
  add the new texts to each of its dictionaries, in its language. When it does not, write the
  website's own text where the template calls `texts()`, unless the user chose to add `src/i18n/`.
- In every other file, read what the template changed with
  `git diff main...obrador-template -- <path>`, and write that change into the website's code.
  Keep the website's design, texts, names and structure. Bring the behavior, not every helper: leave
  out one that solves a problem the website does not have.
- When you combine a file with `git merge-file`, read the whole result, also when it reports no
  conflict. If the website already had an earlier form of the change, both versions can end up in
  the file.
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
  website's own rules, and add no rule for something that the website does not have. Change the
  names of files, components and colors to those of the website.

For a security fix, try the attack that it closes before you change the code, to see that it works.

Check each improvement:

1. Run `bun run db:migrate` if there is a new migration, then `bun fmt` and `bun run check`, one
   after another. The check also builds the website, in `tests/build-id.test.ts`. If the website
   does not have that test, run `bun run build` after the check. Never run two builds at the same
   time, because they can fail.
2. If dependencies or `vite.config.ts` changed, run `obrador preview restart`.
3. Look at the changed pages in the preview, in the states that you agreed with the user, and at the
   website's most important pages. The admin dock shows in the preview only on an address with
   `?dock`, signed in as an admin.
4. For a security fix, try the same attack again. It must fail now.
5. Commit to `main`, with one commit for each improvement.

When `vite.config.ts`, `vite` or `nitro` changed, also request a page as the appliance's proxy does.
It must answer `200`:

```sh
curl -s -o /dev/null -w '%{http_code}\n' -H 'Host: preview.example.com' \
  -H 'X-Forwarded-For: 203.0.113.7' http://localhost:5173/
```

If an improvement changes what a page shows without a connection, or when a photo cannot be loaded,
read [how to cause those failures](references/causing-failures.md) before you check it.

## 5. Record the review

Do this last, when the chosen changes are committed and checked, and also when the user chose
nothing. First check everything that can be tried in the preview. Under "Not checked", name whatever
nobody has tried yet, and why, such as a page that needs an outside service:

```sh
git merge -s ours obrador-template \
  -m "chore: record the review of the Obrador template" \
  -m "Added: <the improvements you added>" \
  -m "Already there: <those the website had>" \
  -m "Better in the website: <those the website solves in a better way>" \
  -m "Declined: <those the user does not want, and why>" \
  -m "Later: <those the user wants to decide another time>" \
  -m "Not checked: <what nobody has tried yet, and why>"
```

This merge changes no file. It tells git that the template was reviewed up to here, so the next
time the script lists only newer changes. `-s ours` is what keeps the files as they are: never
leave it out.

In the next review, look in the code for each improvement under "Later" before you offer it again:
it can have been added since. Copy it into the next record only if it is still open.

When the user asks for one of them after the review, add it as step 4 describes, with one
difference. The template counts as reviewed now, so `git diff main...obrador-template` shows nothing.
Read what the template changed since the website was made instead:

```sh
git diff $(git rev-list --max-parents=0 main) obrador-template -- <path>
```

Then write the record again, with the improvement under "Added" and without it under "Later". Only
this commit is new, so it needs no merge:

```sh
git commit --allow-empty -m "chore: record the review of the Obrador template" -m "Added: <...>"
```

Copy every other line of the last record into it, because the next review reads only the newest one.

Tell the user what you added, what you left out and what nobody has checked. If the installation has a
preview, say that the changes are ready to review there. As with every change, publish only when the user asks. After a deploy, check
the live website at its public address.

## When there is no common start

If the script exits with code 3, git cannot tell what changed in the template. Compare the two
directly, and follow steps 2 to 4 with the files in `/opt/obrador/template`. Leave out step 5:

```sh
for name in $(ls -A /opt/obrador/template); do
  case "$name" in bun.lock | drizzle | node_modules) continue ;; esac
  git diff --no-index --stat "$name" "/opt/obrador/template/$name"
done
```

When git says that it could not access a path, the website does not have that file or folder.

Tell the user that the next update will need the same comparison.
