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

export function BackIcon(): JSX.Element {
  return (
    <Icon>
      <path d="M20 12H4M10.5 5.5L4 12l6.5 6.5" />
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

export function DownloadIcon(): JSX.Element {
  return (
    <Icon>
      <path d="M12 4v11M7 10.5l5 5 5-5M4 20h16" />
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

export function CopyIcon(): JSX.Element {
  return (
    <Icon>
      <rect x="9" y="9" width="11" height="11" rx="2" />
      <path d="M15 5.500V5a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h.5" />
    </Icon>
  );
}

export function WebsiteIcon(): JSX.Element {
  return (
    <Icon>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z" />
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

export function UserIcon(): JSX.Element {
  return (
    <Icon>
      <circle cx="12" cy="8" r="3.8" />
      <path d="M4.5 20c.8-4 3.7-6 7.5-6s6.7 2 7.5 6" />
    </Icon>
  );
}

export function AdminIcon(): JSX.Element {
  return (
    <Icon>
      <path d="M12 3l7.5 2.800v5.700c0 4.5-3 7.7-7.5 9.5-4.5-1.8-7.5-5-7.5-9.500V5.800z" />
      <path d="M8.8 12l2.3 2.3 4.2-4.5" />
    </Icon>
  );
}

export function KeyIcon(): JSX.Element {
  return (
    <Icon>
      <circle cx="8" cy="15.5" r="4" />
      <path d="M11 12.500l8-8M16 7.500l2.5 2.5" />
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
