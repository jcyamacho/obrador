import { Hono } from "hono";
import { type PageEnv, pageMiddleware } from "@/pages/layout.tsx";

/** For tests: the answer of a route that renders `page` behind `pageMiddleware`. */
export async function render(page: string | Promise<string>): Promise<Response> {
  const app = new Hono<PageEnv>();
  app.use(async (c, next) => {
    c.set("brand", "Obrador");
    await next();
  });
  app.get("/", pageMiddleware, (c) => c.render(page));
  return app.request("/");
}

/** For tests: the HTML of `page` outside its inline style and script, where user input can land. */
export async function markup(page: string | Promise<string>): Promise<string> {
  const response = await render(page);
  const html = await response.text();
  return html
    .replace(/<style[^>]*>[\s\S]*?<\/style>/, "")
    .replace(/<script[^>]*>[\s\S]*?<\/script>/, "");
}
