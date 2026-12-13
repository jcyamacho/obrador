---
name: tanstack-start
description: Current TanStack Start APIs as used in this app. Read before adding or changing a route, a server function, a server route (API endpoint), a loader, or route protection, because older tutorials and model memory describe APIs that no longer exist in the pinned version.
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
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

const renameSchema = z.object({ id: z.uuid(), name: z.string().trim().min(1).max(80) });

export const renameProject = createServerFn({ method: "POST" })
  .validator(renameSchema)
  .handler(async ({ data }) => {
    const { user } = await requireSession();
    // data is typed and validated. Filter every query by user.id.
  });
```

- Use `method: "GET"` to read and `method: "POST"` to change data.
- Give every function that takes input a Zod schema through `.validator()`. Keep the schema in
  `src/lib/`, in a file without database imports, so the form can use the same schema.
- Call it with one object: `renameProject({ data: { id, name } })`. A function without input
  takes no argument.
- Start every handler that touches user data with `requireSession()` or `requireRole(role)`.
  Anyone can call a server function directly, whatever the route guards say.
- Take the user id from the session, never from `data`. Let the Zod schema list only the
  fields a user may set: Zod drops every other key. The account page (`/account`,
  `src/server/account.ts`) shows the whole pattern.
- Return plain data (objects, arrays, strings, numbers, `Date`). Return only the columns the
  page needs.
- `throw notFound()` when a row does not exist or belongs to someone else.
- Database code and `env` belong inside handlers or in modules that only handlers import. A
  component or loader that imports the database directly breaks the browser build.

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
  The path string must match the file location. The dev server and `bun run check` regenerate
  `src/routeTree.gen.ts`; never edit that file.
- A directory or file that starts with `_` is a layout without a URL segment:
  `src/routes/_authed/projects/index.tsx` is served at `/projects`.
- Validate search parameters with a Zod schema: `validateSearch: z.object({ page: z.number().optional() })`,
  then read them with `Route.useSearch()`.
- Use `<Link to="/projects">` and `useNavigate()` for routes of this app. Use a plain `<a href>`
  for paths outside the router, such as the links to the agent and the panel on the admin page.
- Set the page title with the route's `head: () => ({ meta: [{ title: "Projects" }] })`.
- A loader that can only work in the browser (it needs browser cookies for another service, or
  browser APIs) needs `ssr: false` on its route.

## Route protection

Put a route under `src/routes/_authed/` when it needs a signed-in user and under
`src/routes/_admin/` when it needs the admin role. The layout route of each directory runs the
check in `beforeLoad` before any child loader, and passes the session down:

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
when the rule fails.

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
Zod, and check the caller's identity (a signature, or `requireSession()`) in the handler.

## Forms

Validate in the browser with the same Zod schema the server function uses and show the field
errors next to the fields. The server validates again, so treat a thrown error from the call as
a failed save and tell the user.
