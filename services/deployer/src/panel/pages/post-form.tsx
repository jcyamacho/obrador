import type { Child } from "hono/jsx";
import type { JSX } from "hono/jsx/jsx-runtime";

type PostFormProps = { action: string; fields?: Record<string, string>; children: Child };

// A button that sends one POST. The children are the button.
export function PostForm({ action, fields = {}, children }: PostFormProps): JSX.Element {
  return (
    <form class="inline" method="post" action={action}>
      {Object.entries(fields).map(([name, value]) => (
        <input type="hidden" name={name} value={value} />
      ))}
      {children}
    </form>
  );
}
