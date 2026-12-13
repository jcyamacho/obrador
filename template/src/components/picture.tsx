import type { ComponentProps } from "react";
import { imageSrcSet, imageUrl } from "@/lib/media";

interface PictureProps extends Omit<ComponentProps<"img">, "src" | "srcSet" | "sizes" | "alt"> {
  /** The id the media service gave the image. */
  imageId: string;
  /** What the image shows, or an empty string when it only decorates. */
  alt: string;
  /**
   * How wide the image is on the page, in the syntax of the `sizes` attribute: "96px" for a
   * fixed size, "(min-width: 768px) 50vw, 100vw" for one that follows the layout. The browser
   * uses it to pick the smallest file that still looks sharp.
   */
  sizes: string;
}

/** An image from the media service, served in the size that fits where it is shown. */
export function Picture({ imageId, alt, sizes, ...props }: PictureProps) {
  return (
    <img
      src={imageUrl(imageId, "md")}
      srcSet={imageSrcSet(imageId)}
      sizes={sizes}
      alt={alt}
      loading="lazy"
      decoding="async"
      {...props}
    />
  );
}
