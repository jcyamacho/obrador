import { createFileRoute, useRouter } from "@tanstack/react-router";
import { ExternalLink, Lock, LockOpen, ShieldCheck, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { type AdminUser, listUsers, setSignupEnabled, setUserRole } from "@/lib/auth-admin";
import { hasRole, type Role } from "@/lib/session";
import { getInstallationLinks } from "@/server/admin";
import { getAuthSettings } from "@/server/auth-settings";

export const Route = createFileRoute("/_admin/admin/")({
  // The user list comes from the auth server through the browser's session cookie, so this
  // loader has to run in the browser.
  ssr: false,
  loader: async () => {
    const [userList, settings, links] = await Promise.all([
      listUsers(),
      getAuthSettings(),
      getInstallationLinks(),
    ]);

    return { userList, settings, links };
  },
  pendingComponent: () => <p className="text-muted-foreground">Loading users…</p>,
  component: AdminPage,
});

function AdminPage() {
  const { userList, settings, links } = Route.useLoaderData();
  const { session } = Route.useRouteContext();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function apply(change: () => Promise<void>) {
    setBusy(true);
    setError(null);

    try {
      await change();
      await router.invalidate();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The change could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold">Admin</h1>
          <p className="text-muted-foreground">Manage who can use the app.</p>
        </div>
        <nav aria-label="Installation" className="flex flex-wrap gap-2">
          <a href={links.agentUrl} className={buttonVariants()}>
            Open agent
            <ExternalLink />
          </a>
          <a href={links.panelUrl} className={buttonVariants({ variant: "outline" })}>
            Open panel
            <ExternalLink />
          </a>
          {links.previewUrl && (
            <a href={links.previewUrl} className={buttonVariants({ variant: "outline" })}>
              Open preview
              <ExternalLink />
            </a>
          )}
        </nav>
      </header>

      {error && (
        <Alert variant="destructive">
          <TriangleAlert />
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      <SignupCard
        enabled={settings.signupEnabled}
        disabled={busy}
        onChange={(enabled) => apply(() => setSignupEnabled(enabled))}
      />

      <Card>
        <CardHeader>
          <CardTitle>Users</CardTitle>
          <CardDescription>
            {userList.users.length === userList.total
              ? `${userList.total} in total`
              : `Showing the newest ${userList.users.length} of ${userList.total}`}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Email</TableHead>
                <TableHead>Role</TableHead>
                <TableHead className="text-right">Change role</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {userList.users.map((user) => (
                <UserRow
                  key={user.id}
                  user={user}
                  isSelf={user.id === session.user.id}
                  disabled={busy}
                  onRoleChange={(role) => apply(() => setUserRole(user.id, role))}
                />
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}

interface SignupCardProps {
  enabled: boolean;
  disabled: boolean;
  onChange: (enabled: boolean) => void;
}

function SignupCard({ enabled, disabled, onChange }: SignupCardProps) {
  return (
    <Card className={enabled ? undefined : "bg-muted/50"}>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          Sign-up
          {enabled ? (
            <Badge className="bg-emerald-600 text-white">
              <LockOpen />
              Open
            </Badge>
          ) : (
            <Badge variant="outline">
              <Lock />
              Closed
            </Badge>
          )}
        </CardTitle>
        <CardDescription>
          {enabled
            ? "Anyone can create an account."
            : "Nobody can create an account. Existing users can still sign in."}
        </CardDescription>
        <CardAction>
          <Switch
            checked={enabled}
            onCheckedChange={onChange}
            disabled={disabled}
            aria-label="Allow sign-up"
          />
        </CardAction>
      </CardHeader>
    </Card>
  );
}

interface UserRowProps {
  user: AdminUser;
  isSelf: boolean;
  disabled: boolean;
  onRoleChange: (role: Role) => void;
}

function UserRow({ user, isSelf, disabled, onRoleChange }: UserRowProps) {
  const isAdmin = hasRole(user, "admin");

  return (
    <TableRow>
      <TableCell className="font-medium">
        {user.name}
        {isSelf && <span className="ml-2 text-xs font-normal text-muted-foreground">You</span>}
      </TableCell>
      <TableCell>{user.email}</TableCell>
      <TableCell>
        {isAdmin ? (
          <Badge>
            <ShieldCheck />
            Admin
          </Badge>
        ) : (
          <Badge variant="outline">User</Badge>
        )}
      </TableCell>
      <TableCell className="text-right">
        {/* Admins cannot remove their own role, so one admin always remains. */}
        <Button
          variant="outline"
          size="sm"
          disabled={disabled || isSelf}
          onClick={() => onRoleChange(isAdmin ? "user" : "admin")}
        >
          {isAdmin ? "Make user" : "Make admin"}
        </Button>
      </TableCell>
    </TableRow>
  );
}
