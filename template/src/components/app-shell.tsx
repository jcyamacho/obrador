import { Link } from "@tanstack/react-router";
import { LogOut } from "lucide-react";
import { type ReactNode, useState } from "react";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";
import { hasRole, type SessionUser } from "@/lib/session";

const navLinkClass =
  "rounded-md px-3 py-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground";
const activeNavLinkClass = "bg-muted font-medium text-foreground";

interface AppShellProps {
  user: SessionUser;
  children: ReactNode;
}

/** The frame of every signed-in page: navigation, the current user and sign-out. */
export function AppShell({ user, children }: AppShellProps) {
  const isAdmin = hasRole(user, "admin");

  return (
    <div className="min-h-svh">
      <header className="border-b">
        <div className="mx-auto flex h-14 max-w-4xl items-center gap-4 px-4">
          <Link to="/" className="font-semibold">
            Obrador
          </Link>
          <nav className="flex items-center gap-1">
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
            <span className="hidden text-sm text-muted-foreground sm:inline">{user.name}</span>
            <SignOutButton />
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-4xl px-4 py-8">{children}</main>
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
