import { Picture } from "@/components/picture";
import { cn } from "@/lib/utils";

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

/** A user's photo in a circle, or their initials on a tinted ground while they have none. */
export function Avatar({ name, imageId, size, className }: AvatarProps) {
  const frame = cn("shrink-0 rounded-full border bg-accent object-cover", className);
  const box = { width: size, height: size };

  if (imageId) {
    return <Picture imageId={imageId} alt="" sizes={`${size}px`} style={box} className={frame} />;
  }

  return (
    <span
      aria-hidden="true"
      style={{ ...box, fontSize: Math.round(size * 0.38) }}
      className={cn(frame, "flex items-center justify-center font-semibold text-accent-foreground")}
    >
      {initials(name)}
    </span>
  );
}
