import { z } from "zod";

/** Maximum width of each WebP variant. Smaller images are never upscaled. */
export const VARIANT_WIDTHS = { sm: 320, md: 800, lg: 1600 } as const;

export type ResizedVariant = keyof typeof VARIANT_WIDTHS;
export type Variant = "original" | ResizedVariant;

export const RESIZED_VARIANTS = Object.keys(VARIANT_WIDTHS) as ResizedVariant[];
export const VARIANTS: readonly Variant[] = ["original", ...RESIZED_VARIANTS];

export const variantSchema = z.enum(VARIANTS);
