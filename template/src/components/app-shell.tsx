import { Link } from "@tanstack/react-router";
import { LogOut } from "lucide-react";
import { type ReactNode, useState } from "react";
import { Avatar } from "@/components/avatar";
import { BrandMark } from "@/components/brand-mark";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";
import { hasRole, type SessionUser } from "@/lib/session";

const navLinkClass =
  "flex h-full items-center border-b-2 border-transparent px-3 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground";
const activeNavLinkClass = "border-foreground font-semibold text-foreground";

interface AppShellProps {
  user: SessionUser;
  avatarImageId: string | null;
  children: ReactNode;
}

/** The frame of every signed-in page: navigation, the current user and sign-out. */
export function AppShell({ user, avatarImageId, children }: AppShellProps) {
  const isAdmin = hasRole(user, "admin");

  return (
    <div className="min-h-svh">
      <header className="sticky top-0 z-10 border-b bg-card">
        <div className="mx-auto flex h-14 max-w-5xl items-center gap-6 px-4 sm:px-6">
          <Link to="/" className="flex items-center gap-2.5 font-bold tracking-tight">
            <BrandMark className="size-5.5" />
            Obrador
          </Link>
          <nav className="flex h-full items-center">
            <Link
              to="/account"
              className={navLinkClass}
              activeProps={{ className: activeNavLinkClass }}
            >
              Account
            </Link>
            {isAdmin && (
              <Link
                to="/admin"
                className={navLinkClass}
                activeProps={{ className: activeNavLinkClass }}
              >
                Admin
              </Link>
            )}
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <Avatar name={user.name} imageId={avatarImageId} size={28} />
            <span className="hidden text-sm font-medium sm:inline">{user.name}</span>
            <SignOutButton />
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-4 py-10 sm:px-6">{children}</main>
    </div>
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
