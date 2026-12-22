import { Picture } from "@/components/picture";
import { AvatarFallback, AvatarImage, Avatar as AvatarRoot } from "@/components/ui/avatar";

interface AvatarProps {
  name: string;
  imageId: string | null;
  /** Width and height in pixels. */
  size: number;
  className?: string;
}

function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const letters = [words[0], words.length > 1 ? words.at(-1) : undefined].map((word) => word?.[0]);

  return letters.join("").toUpperCase() || "?";
}

/**
 * A user's photo in a circle, or their initials while they have none and when it cannot be
 * loaded. It is decorative, so show the name next to it or in the label of what contains it.
 */
export function Avatar({ name, imageId, size, className }: AvatarProps) {
  return (
    <AvatarRoot aria-hidden="true" style={{ width: size, height: size }} className={className}>
      {imageId && (
        // `keepMounted` puts the photo in the server's HTML. It then covers the initials, which
        // stay until it has loaded.
        <AvatarImage
          key={imageId}
          keepMounted
          render={<Picture imageId={imageId} alt="" sizes={`${size}px`} />}
          className="absolute inset-0 data-error:hidden"
        />
      )}
      <AvatarFallback className="font-semibold" style={{ fontSize: Math.round(size * 0.38) }}>
        {initials(name)}
      </AvatarFallback>
    </AvatarRoot>
  );
}
