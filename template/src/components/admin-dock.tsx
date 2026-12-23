import { useLocation } from "@tanstack/react-router";
import { Eye, GripVertical, type LucideIcon, SlidersHorizontal, Sparkles } from "lucide-react";
import { type KeyboardEvent, type PointerEvent, useRef, useSyncExternalStore } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { isPreview } from "@/lib/build-version";
import {
  defaultDockPosition,
  type DockPosition,
  dockPositionAfterKey,
  dockPositionAt,
  parseDockPosition,
} from "@/lib/dock-position";
import { cn } from "@/lib/utils";
import type { AdminLinks } from "@/server/admin";

const storageKey = "obrador:admin-dock";

let position: DockPosition | null = null;
const positionListeners = new Set<() => void>();

function subscribeToPosition(listener: () => void) {
  positionListeners.add(listener);
  return () => positionListeners.delete(listener);
}

// Storage can be unavailable (private mode, blocked cookies). Then the dock keeps its place only
// until the page is loaded again.
function readStoredPosition(): string | null {
  try {
    return window.localStorage.getItem(storageKey);
  } catch {
    return null;
  }
}

function storePosition() {
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(position));
  } catch {
    // Nothing to do: the position stays in memory.
  }
}

function currentPosition(): DockPosition {
  position ??= parseDockPosition(readStoredPosition());
  return position;
}

function moveTo(next: DockPosition) {
  position = next;
  for (const listener of positionListeners) {
    listener();
  }
}

/**
 * The admin's way to the agent, the preview and the panel from every page. It floats over the page
 * and is not part of the site's design, so a new header or layout does not affect it. An admin can
 * drag it out of the way, and the browser remembers where.
 *
 * Mounted once in the root route. The preview shows it only on an address with `?dock`, because
 * there it would look like a part of the design under review.
 */
export function AdminDock({ links }: { links: AdminLinks | null }) {
  const requested = useLocation({
    select: ({ searchStr }) => new URLSearchParams(searchStr).has("dock"),
  });

  return links === null || (isPreview && !requested) ? null : <Dock links={links} />;
}

function Dock({ links }: { links: AdminLinks }) {
  const { x, y } = useSyncExternalStore(
    subscribeToPosition,
    currentPosition,
    () => defaultDockPosition,
  );
  const page = useLocation({ select: ({ pathname, searchStr }) => `${pathname}${searchStr}` });
  const areaRef = useRef<HTMLDivElement>(null);
  const dockRef = useRef<HTMLElement>(null);
  // Where the pointer holds the dock, from the dock's top left corner. `null` while nobody drags.
  const gripRef = useRef<{ x: number; y: number } | null>(null);

  function handlePointerDown(event: PointerEvent<HTMLButtonElement>) {
    if (event.button !== 0 || !dockRef.current) {
      return;
    }

    const dock = dockRef.current.getBoundingClientRect();
    gripRef.current = { x: event.clientX - dock.left, y: event.clientY - dock.top };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function handlePointerMove(event: PointerEvent<HTMLButtonElement>) {
    const grip = gripRef.current;

    if (!grip || !dockRef.current || !areaRef.current) {
      return;
    }

    const area = areaRef.current.getBoundingClientRect();
    const dock = dockRef.current.getBoundingClientRect();
    const corner = {
      x: event.clientX - grip.x - area.left,
      y: event.clientY - grip.y - area.top,
    };
    moveTo(dockPositionAt(corner, dock, area));
  }

  // Runs when the pointer is released and also when the browser cancels the drag.
  function handleDragEnd() {
    gripRef.current = null;
    storePosition();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    const next = dockPositionAfterKey(currentPosition(), event.key);

    if (next) {
      event.preventDefault();
      moveTo(next);
      storePosition();
    }
  }

  return (
    <div ref={areaRef} className="pointer-events-none fixed inset-3 z-40 print:hidden">
      <nav
        ref={dockRef}
        aria-label="Website administration"
        className="pointer-events-auto absolute flex w-fit items-center rounded-full border bg-popover p-1 text-popover-foreground shadow-lg [view-transition-name:admin-dock]"
        style={{
          left: `${x * 100}%`,
          top: `${y * 100}%`,
          transform: `translate(${x * -100}%, ${y * -100}%)`,
        }}
      >
        <Button
          variant="ghost"
          size="icon"
          aria-label="Move these buttons: drag, or press the arrow keys"
          className="w-6 cursor-grab touch-none rounded-full text-muted-foreground active:cursor-grabbing"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onLostPointerCapture={handleDragEnd}
          onKeyDown={handleKeyDown}
        >
          <GripVertical />
        </Button>
        <TooltipProvider>
          <DockLink href={links.agent} label="Edit with the agent" icon={Sparkles} />
          {links.preview !== null && (
            <DockLink
              href={`${links.preview}${page}`}
              label="See this page in the preview"
              icon={Eye}
            />
          )}
          <DockLink href={links.panel} label="Open the panel" icon={SlidersHorizontal} />
        </TooltipProvider>
      </nav>
    </div>
  );
}

interface DockLinkProps {
  href: string;
  label: string;
  icon: LucideIcon;
}

function DockLink({ href, label, icon: Icon }: DockLinkProps) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <a
            href={href}
            target="_blank"
            rel="noopener"
            aria-label={label}
            className={cn(buttonVariants({ variant: "ghost", size: "icon" }), "rounded-full")}
          />
        }
      >
        <Icon />
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}
