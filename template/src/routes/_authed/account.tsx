import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { KeyRound, Lock } from "lucide-react";
import type { ReactNode } from "react";
import { AvatarEditor } from "@/components/account/avatar-editor";
import { NameForm } from "@/components/account/name-form";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { texts } from "@/i18n/texts";
import { pageTitle } from "@/lib/site";
import { updateAvatar } from "@/server/account";
import { requireSession } from "@/server/auth";

export const Route = createFileRoute("/_authed/account")({
  head: () => ({ meta: [{ title: pageTitle(texts().account.title) }] }),
  component: AccountPage,
});

function AccountPage() {
  const { session } = Route.useRouteContext();
  const router = useRouter();
  const saveAvatar = useServerFn(updateAvatar);
  const t = texts().account;

  async function readStoredAvatar() {
    const current = await requireSession();
    return current.avatarImageId;
  }

  return (
    <div className="flex flex-col gap-10">
      <header className="flex flex-col gap-1.5">
        <h1 className="text-3xl font-semibold tracking-tight">{t.title}</h1>
        <p className="text-muted-foreground">{t.description}</p>
      </header>

      <div className="flex flex-col divide-y divide-border">
        <AccountSection title={t.signInTitle} description={t.signInDescription}>
          <NameForm name={session.user.name} onSaved={() => router.invalidate()} />
          <div className="flex flex-col gap-2">
            <span className="text-sm font-medium">{texts().common.email}</span>
            <p className="flex items-center gap-2 rounded-md border border-dashed bg-muted px-3 py-2 text-sm">
              <Lock className="size-4 text-muted-foreground" aria-hidden="true" />
              {session.user.email}
            </p>
            <p className="text-sm text-muted-foreground">{t.emailIsFixed}</p>
          </div>
        </AccountSection>

        <AccountSection title={t.photoTitle} description={t.photoDescription}>
          <AvatarEditor
            name={session.user.name}
            imageId={session.avatarImageId}
            onSave={(imageId) => saveAvatar({ data: { imageId } })}
            readStored={readStoredAvatar}
            onSaved={() => router.invalidate()}
          />
        </AccountSection>

        <AccountSection title={t.passwordTitle} description={t.passwordDescription}>
          <div>
            <Link
              to="/change-password"
              search={{ redirect: "/account" }}
              className={buttonVariants({ variant: "outline" })}
            >
              <KeyRound />
              {t.changePassword}
            </Link>
          </div>
        </AccountSection>
      </div>
    </div>
  );
}

interface AccountSectionProps {
  title: string;
  description: string;
  children: ReactNode;
}

/** A settings row: what the section is on the left, its controls on a card on the right. */
function AccountSection({ title, description, children }: AccountSectionProps) {
  return (
    <section className="grid gap-4 py-8 first:pt-0 last:pb-0 md:grid-cols-[minmax(0,15rem)_minmax(0,1fr)] md:gap-10">
      <div className="flex flex-col gap-1">
        <h2 className="font-semibold">{title}</h2>
        <p className="text-sm text-muted-foreground">{description}</p>
      </div>
      <Card>
        <CardContent className="flex flex-col gap-6">{children}</CardContent>
      </Card>
    </section>
  );
}
