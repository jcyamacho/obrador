import { createFileRoute, redirect, useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Lock, LockOpen, SearchX, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { UserDialog, type UserDialogState } from "@/components/admin/user-dialog";
import { UserPager, UserSearch } from "@/components/admin/user-list-controls";
import { UserRow } from "@/components/admin/user-row";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  type AdminUser,
  blockUser,
  deleteAccount,
  listUsers,
  resetPassword,
  setSignupEnabled,
  setUserRole,
  unblockUser,
} from "@/lib/auth-admin";
import { deleteImage } from "@/lib/media";
import { pageTitle } from "@/lib/site";
import { deleteUser } from "@/lib/user-deletion";
import { userListPage, userListSearchSchema } from "@/lib/user-list";
import { deleteUserData } from "@/server/admin";
import { getAuthSettings } from "@/server/auth-settings";

export const Route = createFileRoute("/_admin/admin/")({
  // The user list comes from the auth server through the browser's session cookie, so this
  // loader has to run in the browser.
  ssr: false,
  validateSearch: userListSearchSchema,
  loaderDeps: ({ search }) => search,
  loader: async ({ deps }) => {
    const [userList, settings] = await Promise.all([listUsers(deps), getAuthSettings()]);
    const requested = deps.page ?? 1;
    const position = userListPage(requested, userList.total);

    if (position.page !== requested) {
      throw redirect({ to: "/admin", search: { ...deps, page: position.page }, replace: true });
    }

    return { userList, position, settings };
  },
  pendingComponent: () => <p className="text-muted-foreground">Loading users…</p>,
  head: () => ({ meta: [{ title: pageTitle("Admin") }] }),
  component: AdminPage,
});

function AdminPage() {
  const { userList, position, settings } = Route.useLoaderData();
  const { email } = Route.useSearch();
  const navigate = Route.useNavigate();
  const { session } = Route.useRouteContext();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState<UserDialogState | null>(null);
  const removeData = useServerFn(deleteUserData);

  /** Makes a change and reloads the page's data. Returns whether the change was made. */
  async function apply(change: () => Promise<void>): Promise<boolean> {
    setBusy(true);
    setError(null);

    try {
      await change();
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The change could not be saved.");
      return false;
    } finally {
      // Also after a failure: a deletion that stops halfway leaves the user blocked.
      await router.invalidate();
      setBusy(false);
    }
  }

  function openDialog(next: UserDialogState) {
    setError(null);
    setDialog(next);
  }

  function showTemporaryPassword(user: AdminUser) {
    return apply(async () => {
      const password = await resetPassword(user.id);
      setDialog({ kind: "temporary-password", user, password });
    });
  }

  async function removeUser(user: AdminUser) {
    const deleted = await apply(() =>
      deleteUser({
        block: () => blockUser(user.id),
        deleteData: () => removeData({ data: { userId: user.id } }),
        deleteImage,
        deleteAccount: () => deleteAccount(user.id),
      }),
    );

    if (deleted) {
      setDialog(null);
    }
  }

  function confirmDialog() {
    if (dialog?.kind === "confirm-reset") {
      void showTemporaryPassword(dialog.user);
    }

    if (dialog?.kind === "confirm-delete") {
      void removeUser(dialog.user);
    }
  }

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">Admin</h1>
        <p className="text-muted-foreground">Manage who can use the app.</p>
      </header>

      {error && !dialog && (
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
            {userList.total === 0
              ? "None found"
              : `${position.first}–${position.last} of ${userList.total}, newest first`}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <UserSearch
            email={email ?? ""}
            onSearch={(next) => navigate({ search: next === "" ? {} : { email: next } })}
          />
          {userList.total === 0 ? (
            <Empty>
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <SearchX />
                </EmptyMedia>
                <EmptyTitle>
                  {email ? `No user has “${email}” in their email` : "There are no users"}
                </EmptyTitle>
              </EmptyHeader>
            </Empty>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Email</TableHead>
                  <TableHead>Role</TableHead>
                  <TableHead>
                    <span className="sr-only">Actions</span>
                  </TableHead>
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
                    onBlockedChange={(blocked) =>
                      apply(() => (blocked ? blockUser(user.id) : unblockUser(user.id)))
                    }
                    onResetPassword={() => openDialog({ kind: "confirm-reset", user })}
                    onDelete={() => openDialog({ kind: "confirm-delete", user })}
                  />
                ))}
              </TableBody>
            </Table>
          )}
          <UserPager email={email} page={position.page} pageCount={position.pageCount} />
        </CardContent>
      </Card>

      {dialog && (
        <UserDialog
          state={dialog}
          error={error}
          busy={busy}
          onConfirm={confirmDialog}
          onClose={() => setDialog(null)}
        />
      )}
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
