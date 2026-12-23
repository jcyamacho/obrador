---
name: shadcn-components
description: How to find, add and use UI components in this app, which uses the Base UI variant of shadcn/ui and Tailwind CSS v4. Read before creating any component, including a custom one, before adding a shadcn/ui component, before composing UI from the components in src/components/ui, before changing colors, design tokens or dark mode, and when a component prop such as asChild does not compile.
---

# shadcn/ui components

## Before you write a component

Look for a component that does the job, in this order, and stop at the first one that fits:

1. `src/components/`: the app's own components.
2. `src/components/ui/`: the shadcn/ui components that are already installed.
3. The shadcn registry. Search it by a word for what the component does, and try other names
   for the same thing before you decide that it is not there:

   ```sh
   bun --bun shadcn search @shadcn -q dialog -t ui
   ```

   If the registry has the component, install it as the next section describes.

Write your own component only when none of these fits, and put it in `src/components/`. Build it
from the components in `src/components/ui/`, and install the ones it needs. A component that
differs only in its style is not a reason to write a new one: pass `className` instead.

## Adding a component

```sh
yes n | bun --bun shadcn add dialog
bun fmt
git status --short
```

- Keep `yes n |` in front. The CLI also adds the components that the new one needs, and asks before it
  overwrites one that exists. Without an answer it stops, writes nothing and still exits with code 0.
- Never answer yes to that question, and never pass `--overwrite`. Some files in
  `src/components/ui/` carry changes of this project, which the registry's version would remove.
- Check in the output of `git status` that the new component is there and that no component that
  already existed has changed.
- Always use the CLI. It reads `components.json` and writes the variant that matches this
  project. Code copied from documentation or from memory is usually the Radix variant and does
  not compile here.
- The CLI version is pinned in `package.json`, so use `bun --bun shadcn`, not `bunx shadcn@latest`.
- The CLI downloads each component from the shadcn registry. If `search` or `add` fails, for example
  because the registry cannot be reached, do not run another CLI version, even when its error message
  suggests one, and do not write the component yourself. Tell the user the command and its
  error, and continue only with work that does not need the component.
- Run `bun fmt` afterwards: the CLI can touch `src/styles/app.css`, which the format check covers.
- Commit every file that the command added or changed, as `git status` shows them. Besides the
  component, that can be a hook in `src/hooks/`, `package.json`, `bun.lock` or `src/styles/app.css`.
- A new component can hold English text of its own, often only for screen readers, such as `Close` in
  `dialog.tsx`. Look for it in the generated file, also in attributes such as `aria-label`. Add each
  text to the dictionaries in `src/i18n/`, and read it in the component with `texts()`.
- To see how a component is used, run `bun --bun shadcn docs <name>`.

Do not restyle the generated files in `src/components/ui/` for one screen: pass `className` from the place where you use the component, or
build your own component around them in `src/components/`. Change a generated file only when
the change should apply to every use.

## These components use Base UI, not Radix

Most examples online are written for Radix. The differences that matter:

- There is no `asChild` prop. To render a component as another element, pass the element to the
  `render` prop:

  ```tsx
  <DialogTrigger render={<Button variant="outline" />}>Open</DialogTrigger>
  ```

- A `Button` rendered as something that is not a `<button>` also needs `nativeButton={false}`.
- Do not use `Button` for a link, because screen readers would announce the link as a button. For a
  link that looks like a button, give the link the button classes:

  ```tsx
  <Link to="/projects" className={buttonVariants({ variant: "outline" })}>Projects</Link>
  ```

- State is exposed as `data-checked`, `data-open`, `data-disabled` and similar attributes, not
  as `data-state="checked"`. Style states with `data-checked:` and `data-open:` variants.
- Event props follow Base UI: `onCheckedChange(checked)`, `onOpenChange(open)`,
  `onValueChange(value)`.

- A dialog, menu or tooltip animates when it opens and when it closes. The closing animation needs
  the component to stay mounted, so do not write `{open && <Dialog open>}`. Keep it mounted and
  change its `open` prop. When the content depends on data that you clear on close, clear it in
  `onOpenChangeComplete`, which runs after the animation.

When unsure about a prop, read the generated file in `src/components/ui/` and the Base UI page
for the component in `node_modules/@base-ui/react/docs/react/components/<name>.md`. Here `<name>` is
the last part of the `@base-ui/react/...` import in the generated file, such as `menu` for
`dropdown-menu`. The pages are long: search for `## API reference` to find the props. They match the
installed version and need no network. `bun run check` catches a wrong prop.

## Styling

- `src/styles/app.css` holds the shadcn theme as `shadcn init` wrote it, with the neutral base color
  of the `base-nova` style, plus the colors `success` and `warning`. Give the website its own look by changing the values of those
  variables, and add new design tokens there with `@theme`, not in a JavaScript config.
- Use the semantic color tokens (`bg-background`, `text-foreground`, `text-muted-foreground`,
  `bg-primary`, `text-destructive`, `border-border`) so that every color follows the theme.
- Use `success` for what succeeded or is on, `destructive` for what failed, and `warning` for what
  needs attention. `warning` is too light for small text on a light background: use it for borders,
  icons and tinted backgrounds such as `bg-warning/10`, with `text-foreground` on top. `Alert` has a
  variant for each of the three. Use a fixed palette color only when the color itself carries a
  meaning that no token covers, and give it a value for dark mode.
- The theme has dark values under `.dark`, but nothing sets that class, so the website is light.
  To add dark mode, set `dark` on `<html>` and add a way to switch it.
- Merge class names with `cn` from `@/lib/utils`.
- Icons come from `lucide-react`.

## States must be visible

Give each state of a screen its own visual treatment, so that it can be told apart before any
text is read: an empty list, a loading view, an error, a disabled or closed feature, a
destructive action. Change shape, color, size or position, and not only the wording.
