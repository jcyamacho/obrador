import { Check, Copy, KeyRound, Trash2, TriangleAlert } from "lucide-react";
import { type ReactNode, useRef, useState } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { AdminUser } from "@/lib/auth-admin";

/** What the admin is asked or shown about one user. */
export type UserDialogState =
  | { kind: "confirm-reset"; user: AdminUser }
  | { kind: "confirm-delete"; user: AdminUser }
  | { kind: "temporary-password"; user: AdminUser; password: string };

interface UserDialogProps {
  state: UserDialogState;
  open: boolean;
  error: string | null;
  busy: boolean;
  onConfirm: () => void;
  onClose: () => void;
  /** The dialog has left the screen, so what it showed can be dropped. */
  onClosed: () => void;
}

export function UserDialog({
  state,
  open,
  error,
  busy,
  onConfirm,
  onClose,
  onClosed,
}: UserDialogProps) {
  const canClose = !busy || state.kind === "temporary-password";

  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => !next && canClose && onClose()}
      onOpenChangeComplete={(next) => !next && onClosed()}
    >
      <AlertDialogContent>
        {state.kind === "confirm-reset" && (
          <Confirmation
            icon={<KeyRound />}
            title="Reset the password?"
            action={busy ? "Resetting…" : "Reset password"}
            error={error}
            busy={busy}
            onConfirm={onConfirm}
          >
            This will sign <Email user={state.user} /> out on all devices, and their current
            password will stop working. You'll get a temporary password to give them. They must
            change it when they sign in.
          </Confirmation>
        )}
        {state.kind === "confirm-delete" && (
          <Confirmation
            icon={<Trash2 />}
            destructive
            title="Delete this user?"
            action={busy ? "Deleting…" : "Delete user"}
            error={error}
            busy={busy}
            onConfirm={onConfirm}
          >
            This will delete <Email user={state.user} />
            's account, profile and photo. You can't undo this. Other images they uploaded will
            stay. If you only want to keep them out, block them instead.
          </Confirmation>
        )}
        {state.kind === "temporary-password" && (
          <TemporaryPassword user={state.user} password={state.password} />
        )}
      </AlertDialogContent>
    </AlertDialog>
  );
}

function Email({ user }: { user: AdminUser }) {
  return <strong className="font-medium break-all text-foreground">{user.email}</strong>;
}

interface ConfirmationProps {
  icon: ReactNode;
  title: string;
  action: string;
  destructive?: boolean;
  error: string | null;
  busy: boolean;
  onConfirm: () => void;
  children: ReactNode;
}

function Confirmation({
  icon,
  title,
  action,
  destructive = false,
  error,
  busy,
  onConfirm,
  children,
}: ConfirmationProps) {
  return (
    <>
      <AlertDialogHeader>
        <AlertDialogMedia
          className={destructive ? "bg-destructive/10 text-destructive" : undefined}
        >
          {icon}
        </AlertDialogMedia>
        <AlertDialogTitle>{title}</AlertDialogTitle>
        <AlertDialogDescription>{children}</AlertDialogDescription>
      </AlertDialogHeader>
      {error && (
        <Alert variant="destructive">
          <TriangleAlert />
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      <AlertDialogFooter>
        <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
        <AlertDialogAction
          variant={destructive ? "destructive" : "default"}
          disabled={busy}
          onClick={onConfirm}
        >
          {action}
        </AlertDialogAction>
      </AlertDialogFooter>
    </>
  );
}

/** Shows the password once: nothing keeps it after the dialog closes. */
function TemporaryPassword({ user, password }: { user: AdminUser; password: string }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(password);
      setCopied(true);
    } catch {
      // The browser allows the clipboard only on secure pages. The admin can copy the selection.
      inputRef.current?.select();
    }
  }

  return (
    <>
      <AlertDialogHeader>
        <AlertDialogMedia className="bg-emerald-50 text-emerald-700">
          <KeyRound />
        </AlertDialogMedia>
        <AlertDialogTitle>Temporary password</AlertDialogTitle>
        <AlertDialogDescription>
          Give it to <Email user={user} />, who must choose a new one after signing in. You cannot
          see it again.
        </AlertDialogDescription>
      </AlertDialogHeader>
      <div className="flex gap-2">
        <Input
          ref={inputRef}
          readOnly
          value={password}
          aria-label="Temporary password"
          autoComplete="off"
          className="font-mono"
          onFocus={(event) => event.currentTarget.select()}
        />
        <Button variant="outline" onClick={copy}>
          {copied ? <Check className="text-emerald-600" /> : <Copy />}
          {copied ? "Copied" : "Copy"}
        </Button>
      </div>
      <AlertDialogFooter>
        <AlertDialogCancel variant="default">Done</AlertDialogCancel>
      </AlertDialogFooter>
    </>
  );
}
