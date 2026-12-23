import { Link } from "@tanstack/react-router";
import { LogOut } from "lucide-react";
import { useState } from "react";
import { Avatar } from "@/components/avatar";
import { Button, buttonVariants } from "@/components/ui/button";
import { texts } from "@/i18n/texts";
import { authClient } from "@/lib/auth-client";
import { problemOf } from "@/lib/form-request";
import { hasRole, type Session } from "@/lib/session";
import { site } from "@/lib/site";
import { cn } from "@/lib/utils";

const navLinkClass = buttonVariants({ variant: "ghost", size: "sm" });
const activeNavLinkClass = "bg-muted text-foreground";

/**
 * The header of every page with the site's frame: the brand, the admin pages for admins, and the
 * visitor's account and sign-out, or the way to sign in.
 */
export function SiteHeader({ session }: { session: Session | null }) {
  const isAdmin = session !== null && hasRole(session.user, "admin");

  return (
    <header className="border-b [view-transition-name:site-header]">
      <div className="mx-auto flex h-14 max-w-page items-center gap-4 px-4 sm:px-6">
        <Link to="/" className="font-semibold">
          {site.name}
        </Link>
        {isAdmin && <AdminNav />}
        {session ? (
          <div className="ml-auto flex items-center gap-1">
            <AccountLink name={session.user.name} avatarImageId={session.avatarImageId} />
            <SignOutButton />
          </div>
        ) : (
          <Link
            to="/login"
            className={cn(buttonVariants({ variant: "outline", size: "sm" }), "ml-auto")}
          >
            {texts().common.signIn}
          </Link>
        )}
      </div>
    </header>
  );
}

function AdminNav() {
  const t = texts().header;

  return (
    <nav aria-label={t.adminPages} className="flex items-center">
      <Link
        to="/admin"
        activeOptions={{ exact: true, includeSearch: false }}
        className={navLinkClass}
        activeProps={{ className: activeNavLinkClass }}
      >
        {t.admin}
      </Link>
    </nav>
  );
}

interface AccountLinkProps {
  name: string;
  avatarImageId: string | null;
}

/** Only the avatar shows on small screens, so the label names the link for screen readers. */
function AccountLink({ name, avatarImageId }: AccountLinkProps) {
  return (
    <Link
      to="/account"
      aria-label={texts().header.yourAccount(name)}
      className={cn(navLinkClass, "gap-2 pl-1")}
      activeProps={{ className: activeNavLinkClass }}
    >
      <Avatar name={name} imageId={avatarImageId} size={20} />
      <span className="hidden max-w-40 truncate sm:inline">{name}</span>
    </Link>
  );
}

function SignOutButton() {
  const [pending, setPending] = useState(false);

  async function signOut() {
    setPending(true);
    const problem = await problemOf(async () => {
      const result = await authClient.signOut();
      return result.error ? "The sign-out failed." : null;
    });

    if (problem !== null) {
      setPending(false);
      return;
    }

    window.location.assign("/");
  }

  return (
    <Button variant="ghost" size="sm" onClick={signOut} disabled={pending}>
      <LogOut />
      {texts().header.signOut}
    </Button>
  );
}
