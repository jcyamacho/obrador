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
import { texts } from "@/i18n/texts";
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
  const t = texts().userDialog;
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
            title={t.resetTitle}
            action={busy ? t.resetting : t.reset}
            error={error}
            busy={busy}
            onConfirm={onConfirm}
          >
            {t.resetBody(<Email user={state.user} />)}
          </Confirmation>
        )}
        {state.kind === "confirm-delete" && (
          <Confirmation
            icon={<Trash2 />}
            destructive
            title={t.deleteTitle}
            action={busy ? t.deleting : t.delete}
            error={error}
            busy={busy}
            onConfirm={onConfirm}
          >
            {t.deleteBody(<Email user={state.user} />)}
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
  return <strong className="font-medium wrap-anywhere text-foreground">{user.email}</strong>;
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
        <AlertDialogCancel disabled={busy}>{texts().userDialog.cancel}</AlertDialogCancel>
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
  const t = texts().userDialog;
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
        <AlertDialogMedia className="bg-success/10 text-success">
          <KeyRound />
        </AlertDialogMedia>
        <AlertDialogTitle>{t.temporaryPassword}</AlertDialogTitle>
        <AlertDialogDescription>
          {t.temporaryPasswordBody(<Email user={user} />)}
        </AlertDialogDescription>
      </AlertDialogHeader>
      <div className="flex gap-2">
        <Input
          ref={inputRef}
          readOnly
          value={password}
          aria-label={t.temporaryPassword}
          autoComplete="off"
          className="font-mono"
          onFocus={(event) => event.currentTarget.select()}
        />
        <Button variant="outline" onClick={copy}>
          {copied ? <Check className="text-success" /> : <Copy />}
          {copied ? t.copied : t.copy}
        </Button>
      </div>
      <AlertDialogFooter>
        <AlertDialogCancel variant="default">{t.done}</AlertDialogCancel>
      </AlertDialogFooter>
    </>
  );
}
