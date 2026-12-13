import { z } from "zod";

// Server-side variables. Every variable the server reads is declared here, so a deploy fails
// before the build when production lacks one. For that check the deploy loads this file on its
// own (`bun -e "await import('./src/env.ts')"`), so it may import only `zod`.
const schema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]),
  DATABASE_URL: z
    .string()
    .regex(/^file:.+/, "must be a file: URL such as file:/data/db/dev/app.db"),
  AUTH_INTERNAL_URL: z.url(),
  APP_HOST: z.string().min(1),
  AGENT_HOST: z.string().min(1),
  // Set only when the installation has a preview.
  PREVIEW_HOST: z.string().min(1).optional(),
});

const parsed = schema.safeParse(process.env);

if (!parsed.success) {
  const problems = parsed.error.issues.map(
    (issue) => `  ${issue.path.join(".")}: ${issue.message}`,
  );
  throw new Error(`Invalid environment variables:\n${problems.join("\n")}`);
}

export const env = parsed.data;
