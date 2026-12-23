import { createFileRoute, redirect, useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Lock, LockOpen, TriangleAlert, UserRoundSearch } from "lucide-react";
import { useState } from "react";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { AdminPageSkeleton } from "@/components/admin/admin-page-skeleton";
import { UserDialog, type UserDialogState } from "@/components/admin/user-dialog";
import { UserPager, UserSearch } from "@/components/admin/user-list-controls";
import { UserRow } from "@/components/admin/user-row";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { texts } from "@/i18n/texts";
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
import { deleteUserPhoto } from "@/lib/user-photo";
import { deleteUserData } from "@/server/admin";
import { getAuthSettings } from "@/server/auth-settings";
import { readUserPhoto } from "@/server/user-photo";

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
  pendingComponent: AdminPageSkeleton,
  head: () => ({ meta: [{ title: pageTitle(texts().admin.title) }] }),
  component: AdminPage,
});

function AdminPage() {
  const { userList, position, settings } = Route.useLoaderData();
  const { email = "" } = Route.useSearch();
  const navigate = Route.useNavigate();
  const { session } = Route.useRouteContext();
  const router = useRouter();
  const t = texts().admin;
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // The dialog keeps its content while it animates out, so whether it is open is separate.
  const [dialog, setDialog] = useState<UserDialogState | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const readPhoto = useServerFn(readUserPhoto);
  const removeData = useServerFn(deleteUserData);

  function search(next: string) {
    void navigate({
      search: next === "" ? {} : { email: next },
      // One step back leaves the search, however many times it was refined.
      replace: email !== "",
    });
  }

  /** Makes a change and reloads the page's data. Returns whether the change was made. */
  async function apply(change: () => Promise<void>): Promise<boolean> {
    setBusy(true);
    setError(null);

    try {
      await change();
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t.failed);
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
    setDialogOpen(true);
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
        deleteImages: () =>
          deleteUserPhoto({
            readPhoto: () => readPhoto({ data: { userId: user.id } }),
            deleteImage,
          }),
        deleteData: () => removeData({ data: { userId: user.id } }),
        deleteAccount: () => deleteAccount(user.id),
      }),
    );

    if (deleted) {
      setDialogOpen(false);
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
      <AdminPageHeader />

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
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle className="flex items-center gap-2">
            {t.users}
            <Badge variant="secondary" role="status" className="font-sans tabular-nums">
              {userList.total}
              <span className="sr-only">{` ${t.usersAfterCount(userList.total)}`}</span>
            </Badge>
          </CardTitle>
          <UserSearch email={email} onSearch={search} />
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {userList.total === 0 ? (
            <Empty className="border py-10">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <UserRoundSearch />
                </EmptyMedia>
                <EmptyTitle>{t.noUsersTitle}</EmptyTitle>
                <EmptyDescription>{t.noUsersBody(email)}</EmptyDescription>
              </EmptyHeader>
              <EmptyContent>
                <Button variant="outline" onClick={() => search("")}>
                  {t.clearSearch}
                </Button>
              </EmptyContent>
            </Empty>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{texts().common.name}</TableHead>
                  <TableHead className="hidden sm:table-cell">{texts().common.email}</TableHead>
                  <TableHead>{t.role}</TableHead>
                  <TableHead>
                    <span className="sr-only">{t.actions}</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {userList.users.map((user) => (
                  <UserRow
                    key={user.id}
                    user={user}
                    search={email}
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
          <UserPager email={email || undefined} position={position} total={userList.total} />
        </CardContent>
      </Card>

      {dialog && (
        <UserDialog
          state={dialog}
          open={dialogOpen}
          error={error}
          busy={busy}
          onConfirm={confirmDialog}
          onClose={() => setDialogOpen(false)}
          onClosed={() => setDialog(null)}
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
  const t = texts().admin;

  return (
    <Card className={enabled ? undefined : "bg-muted/50"}>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          {t.signup}
          {enabled ? (
            <Badge className="bg-success font-sans text-background">
              <LockOpen />
              {t.signupOpen}
            </Badge>
          ) : (
            <Badge variant="outline" className="font-sans">
              <Lock />
              {t.signupClosed}
            </Badge>
          )}
        </CardTitle>
        <CardDescription>{enabled ? t.signupOpenBody : t.signupClosedBody}</CardDescription>
        <CardAction>
          <Switch
            checked={enabled}
            onCheckedChange={onChange}
            disabled={disabled}
            aria-label={t.allowSignup}
          />
        </CardAction>
      </CardHeader>
    </Card>
  );
}
