---
name: tanstack-start
description: Current TanStack Start APIs as used in this app. Read before adding or changing a page or route, a link to a page or to a section of one, search parameters, a loader, a server function, a form that calls one, a server route (API endpoint), or route protection, because older tutorials and model memory describe APIs that no longer exist in the pinned version.
---

# TanStack Start in this app

The versions in `package.json` are exact. The type checker knows them: when a call below does
not compile, read the types in `node_modules` instead of trying a variant from memory.

## APIs that no longer exist

Do not write any of these. Each has a current replacement in this file.

| Old | Current |
| --- | --- |
| `.inputValidator(...)`, `zodValidator(...)` | `.validator(schema)` with the Zod schema passed directly |
| `"use server"` directives | `createServerFn` |
| `createAPIFileRoute`, `createServerFileRoute`, files in `app/api/` | `server.handlers` on a normal file route |
| `app.config.ts`, Vinxi, an `app/` directory | `vite.config.ts` and `src/` |
| `createRouter` exported from `router.tsx` | `getRouter` |
| `getWebRequest()` | `getRequest()`, `getRequestHeaders()` from `@tanstack/react-start/server` |

## Server functions

A server function runs only on the server. The browser gets a stub that calls it over HTTP, so
the same import works in loaders, `beforeLoad`, components and other server functions.

```ts
// src/lib/projects.ts
import { z } from "zod";

export const renameSchema = z.object({ id: z.uuid(), name: z.string().trim().min(1).max(80) });
```

```ts
// src/server/projects.ts
import { createServerFn } from "@tanstack/react-start";
import { renameSchema } from "@/lib/projects";
import { requireSession } from "@/server/auth";

export const renameProject = createServerFn({ method: "POST" })
  .validator(renameSchema)
  .handler(async ({ data }) => {
    const { user } = await requireSession();
    // data is typed and validated. Filter every query by user.id.
  });
```

- Use `method: "GET"` to read and `method: "POST"` to change data.
- Give every function that takes input a Zod schema through `.validator()`. Keep the schema in
  `src/lib/`, so the form can use the same schema.
- Call it with one object: `renameProject({ data: { id, name } })`. A function without input
  takes no argument.
- Let the Zod schema list only the fields a user can set: Zod drops every other key.
- Return plain data (objects, arrays, strings, numbers, `Date`). Return only the columns the
  page needs.
- `throw notFound()`, imported from `@tanstack/react-router`, when a row does not exist or
  belongs to someone else.

## Calling server functions

In a loader, call the function directly. The loader runs on the server for the first page load
and in the browser for later navigations, and the call works in both.

```tsx
export const Route = createFileRoute("/_authed/projects/")({
  loader: () => listProjects(),
  component: ProjectsPage,
});

function ProjectsPage() {
  const projects = Route.useLoaderData();
}
```

In a component, wrap the function with `useServerFn`, which follows redirects that the server
throws. After a change, invalidate the router so loaders run again.

```tsx
const router = useRouter();
const rename = useServerFn(renameProject);

async function handleRename(input: RenameInput) {
  await rename({ data: input });
  await router.invalidate();
}
```

## Routes

- A route is a file in `src/routes/` that exports `Route = createFileRoute("<path>")({...})`.
  The path string must match the file location. The dev server, `bun run build` and
  `bun run check` regenerate `src/routeTree.gen.ts` from these files.
- A directory or file that starts with `_` is a layout without a URL segment:
  `src/routes/_authed/projects/index.tsx` is served at `/projects`.
- Validate search parameters with a Zod schema, and wrap each one in `searchParam` from
  `src/lib/search.ts`: `validateSearch: z.object({ page: searchParam(z.number()) })`. Then read them
  with `Route.useSearch()`. Without `searchParam`, a wrong value in the URL makes the whole page
  answer `500`.
- Use `<Link to="/projects">` and `useNavigate()` for routes of this app. Use a plain `<a href>`
  for addresses outside the router, such as links to the agent or the panel.
- Link to a section of a page with `<Link to="/" hash="prices">`, which scrolls to the element with
  that id smoothly. A plain `<a href="#prices">` jumps.
- A `pendingComponent` replaces the old page without an animation when a loader takes longer than
  a second. Give its outer element `fade-in-0 duration-300 motion-safe:animate-in`.
- Give every new page a title with the route's
  `head: () => ({ meta: [{ title: pageTitle(texts().projects.title) }] })`. `pageTitle` comes from
  `src/lib/site.ts` and adds the website's name. A page without a title shows only that name.
- A loader that can only work in the browser (it needs browser cookies for another service, or
  browser APIs) needs `ssr: false` on its route.

## Route protection

The layout routes `_authed` and `_admin` run their check in `beforeLoad` before any child
loader, and pass the session down:

```tsx
export const Route = createFileRoute("/_authed")({
  beforeLoad: async ({ location }) => {
    const session = await requireSession(location.href);
    return { session };
  },
});
```

Child routes read it with `Route.useRouteContext()`. To protect a new group of routes by
another rule, add a layout route with its own `beforeLoad` and `throw redirect({ to: "..." })`
when the rule fails. `redirect` comes from `@tanstack/react-router`.

The guard only decides what the browser shows. Check the same rule inside every server function
that serves these routes, because anyone can call a server function directly.

## Server routes (HTTP endpoints)

Use a server route when something other than this app's own UI calls the URL: a webhook, a
health check, a file download. For data that your own components need, use a server function.

```ts
// src/routes/api/webhooks/billing.ts
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/webhooks/billing")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const payload: unknown = await request.json();
        return Response.json({ received: true });
      },
    },
  },
});
```

A handler gets the standard `Request` and returns a standard `Response`. Validate the body with
Zod, and check the caller's identity (a signature, or the session) in the handler.
`requireSession()` answers a signed-out caller with a redirect to `/login`. When the caller is a
program rather than a browser, call `getSession()` from `src/server/auth.ts` instead and return a
401 response when it returns `null`. It also returns `null` when the auth server does not answer.

## Forms

Validate in the browser with the same Zod schema the server function uses and show the field
errors next to the fields. The server validates again, so treat a thrown error from the call as
a failed save and tell the user.

Give each `<form>` that sends personal data or changes data `method="post"`, also when it has an
`onSubmit`. A visitor can send the form before the page's JavaScript has loaded. Without the
attribute, the browser then puts every field in the URL, passwords included, where the browser's
history and the server's logs keep it.
