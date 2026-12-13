import { randomBytes } from "node:crypto";
import { VARIANT_WIDTHS } from "./limits.ts";

const ID_BYTES = 16;

/** 128 random bits in base64url without padding: 22 characters. */
const ID_PATTERN = /^[A-Za-z0-9_-]{22}$/;

export type ResizedVariant = keyof typeof VARIANT_WIDTHS;
export type Variant = "original" | ResizedVariant;

export const RESIZED_VARIANTS = Object.keys(VARIANT_WIDTHS) as ResizedVariant[];
export const VARIANTS: readonly Variant[] = ["original", ...RESIZED_VARIANTS];

export function newImageId(): string {
  return randomBytes(ID_BYTES).toString("base64url");
}

/** True for a string that can be an image id; only such a string may reach a path. */
export function isImageId(value: string): boolean {
  return ID_PATTERN.test(value);
}

export function parseVariant(value: string): Variant | null {
  return VARIANTS.find((variant) => variant === value) ?? null;
}
