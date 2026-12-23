import type { Child } from "hono/jsx";
import type { JSX } from "hono/jsx/jsx-runtime";

// Every icon is drawn as an outline on the same grid. The stylesheet sets its size and its
// stroke, so the icons of a page match.
function Icon({ children }: { children: Child }): JSX.Element {
  return (
    <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
      {children}
    </svg>
  );
}

export function MenuIcon(): JSX.Element {
  return (
    <Icon>
      <path d="M4 6h16M4 12h16M4 18h16" />
    </Icon>
  );
}

export function OpenIcon(): JSX.Element {
  return (
    <Icon>
      <path d="M14 4h6v6M20 4l-9 9M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4" />
    </Icon>
  );
}

export function LinkIcon(): JSX.Element {
  return (
    <Icon>
      <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" />
      <path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />
    </Icon>
  );
}

export function StartIcon(): JSX.Element {
  return (
    <Icon>
      <path d="M7.5 4.5v15l11.5-7.5z" />
    </Icon>
  );
}

export function StopIcon(): JSX.Element {
  return (
    <Icon>
      <rect x="5" y="5" width="14" height="14" rx="2" />
    </Icon>
  );
}

export function CancelIcon(): JSX.Element {
  return (
    <Icon>
      <path d="M6 6l12 12M18 6L6 18" />
    </Icon>
  );
}

export function CheckIcon(): JSX.Element {
  return (
    <Icon>
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </Icon>
  );
}

export function AgentIcon(): JSX.Element {
  return (
    <Icon>
      <rect x="4" y="8" width="16" height="12" rx="2.5" />
      <path d="M12 8V4.5M9 13.5v1.5M15 13.5v1.5M1.5 13v3M22.5 13v3" />
    </Icon>
  );
}

export function PreviewIcon(): JSX.Element {
  return (
    <Icon>
      <path d="M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12z" />
      <circle cx="12" cy="12" r="2.8" />
    </Icon>
  );
}
