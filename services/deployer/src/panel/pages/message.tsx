import type { JSX } from "hono/jsx/jsx-runtime";

export function messagePage(title: string, message: string): JSX.Element {
  return (
    <>
      <h1>{title}</h1>
      <p class="lead">{message}</p>
    </>
  );
}
