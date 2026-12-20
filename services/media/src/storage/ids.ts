import { randomBytes } from "node:crypto";
import { z } from "zod";

const ID_BYTES = 16;

/** 128 random bits in base64url without padding: 22 characters. */
const ID_PATTERN = /^[A-Za-z0-9_-]{22}$/;

export function newImageId(): string {
  return randomBytes(ID_BYTES).toString("base64url");
}

/** True for a string that can be an image id; only such a string may reach a path. */
export function isImageId(value: string): boolean {
  return ID_PATTERN.test(value);
}

export const imageIdSchema = z.string().regex(ID_PATTERN);
