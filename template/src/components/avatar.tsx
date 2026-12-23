import { AvatarFallback, Avatar as AvatarRoot } from "@/components/ui/avatar";
import { imageUrl } from "@/lib/media";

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
      <AvatarFallback className="font-semibold" style={{ fontSize: Math.round(size * 0.38) }}>
        {initials(name)}
      </AvatarFallback>
      {imageId && (
        // A background and not an `<img>`: when the photo cannot be loaded, the browser draws
        // nothing over the initials, also before the page's JavaScript runs. An `<img>` shows the
        // icon of a broken image until then.
        <span
          className="absolute inset-0 rounded-full bg-cover bg-center"
          style={{ backgroundImage: `url("${imageUrl(imageId, size > 160 ? "md" : "sm")}")` }}
        />
      )}
    </AvatarRoot>
  );
}
