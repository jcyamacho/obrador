import { z } from "zod";

export const SEED_RELEASE_ID = "seed";

const COMMIT_SHA = /^[0-9a-f]{40}$/;

export function isCommitSha(value: unknown): value is string {
  return typeof value === "string" && COMMIT_SHA.test(value);
}

// Release ids end up in paths and command arguments, so nothing else may pass.
export function isReleaseId(value: unknown): value is string {
  return value === SEED_RELEASE_ID || isCommitSha(value);
}

// The same rule for a release id that arrives in a request.
const RELEASE_ID_RULE = "A release id is 'seed' or a full 40-character commit SHA.";
export const releaseIdSchema = z
  .string({ error: RELEASE_ID_RULE })
  .refine(isReleaseId, { error: RELEASE_ID_RULE });

export class InvalidReleaseIdError extends Error {
  constructor() {
    super("A release id is the literal 'seed' or a full 40-character commit SHA.");
    this.name = "InvalidReleaseIdError";
  }
}

export function parseReleaseId(value: unknown): string {
  if (!isReleaseId(value)) throw new InvalidReleaseIdError();
  return value;
}

export function shortId(id: string): string {
  return isCommitSha(id) ? id.slice(0, 10) : id;
}
