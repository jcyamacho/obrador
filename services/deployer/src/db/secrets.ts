import { randomBytes } from "node:crypto";
import { z } from "zod";
import { readFileIfExists, writeFileAtomic } from "../files.ts";

export type Secrets = { authSecret: string };

const storedSchema = z.object({ authSecret: z.string().min(1).optional() });

export function generateSecret(): string {
  return randomBytes(32).toString("hex");
}

// Keeps a secret that already exists, so a restart never signs sessions with a new one.
export async function ensureSecrets(file: string): Promise<Secrets> {
  const text = await readFileIfExists(file);
  const stored = text === null ? {} : storedSchema.parse(JSON.parse(text));
  const secrets: Secrets = { authSecret: stored.authSecret ?? generateSecret() };

  await writeFileAtomic(file, `${JSON.stringify(secrets, null, 2)}\n`, { mode: 0o600 });
  return secrets;
}
