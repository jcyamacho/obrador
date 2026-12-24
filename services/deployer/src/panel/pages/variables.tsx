import type { Child } from "hono/jsx";
import type { JSX } from "hono/jsx/jsx-runtime";
import { type AppEnv, SYSTEM_NAMES, type Variables } from "@/app-env.ts";
import type { EnvListing } from "@/deployer.ts";
import { PostForm } from "./post-form.tsx";

type SystemRowsProps = { names: readonly string[]; values: Variables | null; user: Variables };

function SystemRows({ names, values, user }: SystemRowsProps): JSX.Element {
  return (
    <>
      {names
        .filter((name) => SYSTEM_NAMES.includes(name) && !(name in user))
        .map((name) => (
          <tr>
            <td>
              <code>{name}</code>
            </td>
            <td>{values === null ? "set by Obrador" : <code>{values[name] ?? ""}</code>}</td>
            <td></td>
          </tr>
        ))}
    </>
  );
}

type UserRowsProps = { kind: "prod" | "dev"; variables: Variables };

function UserRows({ kind, variables }: UserRowsProps): JSX.Element {
  return (
    <>
      {Object.keys(variables)
        .sort()
        .map((name) => (
          <tr>
            <td>
              <code>{name}</code>
            </td>
            {/* Production values are write-only here: they are never sent back to a browser. */}
            <td>{kind === "prod" ? "hidden" : <code>{variables[name] ?? ""}</code>}</td>
            <td>
              <PostForm action="/_obrador/env/delete" fields={{ env: kind, name }}>
                <button class="danger">Delete</button>
              </PostForm>
            </td>
          </tr>
        ))}
    </>
  );
}

type VariablesCardProps = { kind: "prod" | "dev"; children: Child };

// The children are the rows of the table.
function VariablesCard({ kind, children }: VariablesCardProps): JSX.Element {
  const title = kind === "prod" ? "Production" : "Development";
  const lead =
    kind === "prod"
      ? "Used by the live release. The agent sees the names, never the values."
      : "Used by the preview and by builds. The agent can read these values.";

  return (
    <section class="card">
      <h2>{title}</h2>
      <p class="lead">{lead}</p>
      <table>
        <thead>
          <tr>
            <th>Name</th>
            <th>Value</th>
            <th></th>
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
      <form method="post" action="/_obrador/env/set">
        <input type="hidden" name="env" value={kind} />
        <label for={`name-${kind}`}>Name</label>
        <input
          id={`name-${kind}`}
          type="text"
          name="name"
          required
          pattern="[A-Za-z_][A-Za-z0-9_]*"
          autocomplete="off"
          spellcheck={false}
        />
        <label for={`value-${kind}`}>Value</label>
        <textarea
          id={`value-${kind}`}
          name="value"
          rows={2}
          autocomplete="off"
          spellcheck={false}
        ></textarea>
        <div class="actions">
          <button class="primary">Save {title.toLowerCase()} variable</button>
        </div>
      </form>
    </section>
  );
}

export function variablesPage(listing: EnvListing, user: AppEnv, hasActive: boolean): JSX.Element {
  return (
    <>
      <h1>App variables</h1>
      <div class="grid">
        <VariablesCard kind="prod">
          <SystemRows names={listing.prod.names} values={null} user={user.prod} />
          <UserRows kind="prod" variables={user.prod} />
        </VariablesCard>
        <VariablesCard kind="dev">
          <SystemRows
            names={Object.keys(listing.dev.variables)}
            values={listing.dev.variables}
            user={user.dev}
          />
          <UserRows kind="dev" variables={user.dev} />
        </VariablesCard>
      </div>
      {hasActive ? (
        <section class="card">
          <p class="lead">A production change reaches the live release when it starts again.</p>
          <PostForm action="/_obrador/release/restart">
            <button>Restart the active release</button>
          </PostForm>
        </section>
      ) : null}
    </>
  );
}
