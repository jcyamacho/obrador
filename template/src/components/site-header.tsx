import { Link } from "@tanstack/react-router";
import { LogOut } from "lucide-react";
import { useState } from "react";
import { Avatar } from "@/components/avatar";
import { BrandMark } from "@/components/brand-mark";
import { Button, buttonVariants } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";
import { hasRole, type Session } from "@/lib/session";
import { cn } from "@/lib/utils";

const navLinkClass =
  "flex h-full items-center border-b-2 border-transparent px-3 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground";
const activeNavLinkClass = "border-foreground font-semibold text-foreground";

/**
 * The header of every page with the site's frame: the brand, the admin pages for admins, and the
 * visitor's account and sign-out, or the way to sign in.
 */
export function SiteHeader({ session }: { session: Session | null }) {
  const isAdmin = session !== null && hasRole(session.user, "admin");

  return (
    <header className="sticky top-0 z-10 border-b bg-card">
      <div className="mx-auto flex h-14 max-w-5xl items-center gap-6 px-4 sm:px-6">
        <Link to="/" className="flex items-center gap-2.5 font-bold tracking-tight">
          <BrandMark className="size-5.5" />
          Obrador
        </Link>
        {isAdmin && <AdminNav />}
        {session ? (
          <div className="ml-auto flex h-full items-center gap-1">
            <AccountLink name={session.user.name} avatarImageId={session.avatarImageId} />
            <SignOutButton />
          </div>
        ) : (
          <div className="ml-auto flex items-center gap-2">
            <Link to="/login" className={buttonVariants({ variant: "ghost", size: "sm" })}>
              Sign in
            </Link>
            <Link to="/signup" className={buttonVariants({ variant: "outline", size: "sm" })}>
              Create an account
            </Link>
          </div>
        )}
      </div>
    </header>
  );
}

function AdminNav() {
  return (
    <nav aria-label="Admin pages" className="flex h-full items-center">
      <Link
        to="/admin"
        activeOptions={{ exact: true }}
        className={navLinkClass}
        activeProps={{ className: activeNavLinkClass }}
      >
        Admin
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
      aria-label={`Your account: ${name}`}
      className={cn(navLinkClass, "gap-2")}
      activeProps={{ className: activeNavLinkClass }}
    >
      <Avatar name={name} imageId={avatarImageId} size={28} />
      <span className="hidden max-w-40 truncate sm:inline">{name}</span>
    </Link>
  );
}

function SignOutButton() {
  const [pending, setPending] = useState(false);

  async function signOut() {
    setPending(true);
    const result = await authClient.signOut();

    if (result.error) {
      setPending(false);
      return;
    }

    window.location.assign("/");
  }

  return (
    <Button variant="ghost" size="sm" onClick={signOut} disabled={pending}>
      <LogOut />
      Sign out
    </Button>
  );
}
