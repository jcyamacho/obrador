---
name: shadcn-components
description: How to add and use shadcn/ui components in this app, which uses the Base UI variant and Tailwind CSS v4. Read before adding a UI component, before composing UI from the components in src/components/ui, and when a component prop such as asChild does not compile.
---

# shadcn/ui components

## Adding a component

```sh
bun --bun shadcn add dialog
bun fmt
```

- Always use the CLI. It reads `components.json` and writes the variant that matches this
  project. Code copied from documentation or from memory is usually the Radix variant and does
  not compile here.
- The CLI version is pinned in `package.json`, so use `bun --bun shadcn`, not `bunx shadcn@latest`.
- Run `bun fmt` afterwards: the CLI can touch `src/styles/app.css`, which the format check covers.
- Commit the new files in `src/components/ui/` and any change to `package.json`,
  `bun.lock` and `src/styles/app.css`.
- To see what exists, run `bun --bun shadcn search @shadcn`. To see how a component is used,
  run `bun --bun shadcn docs <name>`.

Files in `src/components/ui/` are generated, and the linter and the formatter skip them. Do not
restyle them for one screen: pass `className` from the place where you use the component, or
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
  For a link that looks like a button, the simplest form is the link with the button classes:

  ```tsx
  <Link to="/projects" className={buttonVariants({ variant: "outline" })}>Projects</Link>
  ```

- State is exposed as `data-checked`, `data-open`, `data-disabled` and similar attributes, not
  as `data-state="checked"`. Style states with `data-checked:` and `data-open:` variants.
- Event props follow Base UI: `onCheckedChange(checked)`, `onOpenChange(open)`,
  `onValueChange(value)`.

When unsure about a prop, read the generated file in `src/components/ui/` and the types of
`@base-ui/react`. `bun run check` catches a wrong prop.

## Styling

- Tailwind CSS v4 is configured in `src/styles/app.css`. There is no `tailwind.config` file. Add
  design tokens there with `@theme`, not in a JavaScript config.
- Use the semantic color tokens (`bg-background`, `text-foreground`, `text-muted-foreground`,
  `bg-primary`, `text-destructive`, `border-border`) so that light and dark themes both work.
  Use a fixed palette color only when the color itself carries the meaning.
- Merge class names with `cn` from `@/lib/utils`.
- Icons come from `lucide-react`.

## States must be visible

Give each state of a screen its own visual treatment, so that it can be told apart before any
text is read: an empty list, a loading view, an error, a disabled or closed feature, a
destructive action. Change shape, color, size or position, and not only the wording.
