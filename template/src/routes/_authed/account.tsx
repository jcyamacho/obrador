import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { KeyRound, Lock } from "lucide-react";
import type { ReactNode } from "react";
import { AvatarEditor } from "@/components/account/avatar-editor";
import { DetailsForm } from "@/components/account/details-form";
import { NameForm } from "@/components/account/name-form";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import type { ProfileDetailsInput } from "@/lib/account";
import { getProfileDetails, updateAvatar, updateProfileDetails } from "@/server/account";

export const Route = createFileRoute("/_authed/account")({
  loader: () => getProfileDetails(),
  component: AccountPage,
});

function AccountPage() {
  const details = Route.useLoaderData();
  const { session } = Route.useRouteContext();
  const router = useRouter();
  const saveDetails = useServerFn(updateProfileDetails);
  const saveAvatar = useServerFn(updateAvatar);

  // After a change the route loads again, so the page shows what the servers hold.
  async function handleDetails(input: ProfileDetailsInput) {
    await saveDetails({ data: input });
    await router.invalidate();
  }

  async function handleAvatar(imageId: string | null) {
    const replaced = await saveAvatar({ data: { imageId } });
    await router.invalidate();

    return replaced;
  }

  return (
    <div className="flex flex-col gap-10">
      <header className="flex flex-col gap-1.5">
        <h1 className="text-3xl font-semibold tracking-tight">Your account</h1>
        <p className="text-muted-foreground">Only you can see and change what is on this page.</p>
      </header>

      <div className="flex flex-col divide-y divide-border">
        <AccountSection
          title="Sign-in"
          description="The name people see, and the email you sign in with."
        >
          <NameForm name={session.user.name} onSaved={() => router.invalidate()} />
          <div className="flex flex-col gap-2">
            <span className="text-sm font-medium">Email</span>
            <p className="flex items-center gap-2 rounded-md border border-dashed bg-muted px-3 py-2 text-sm">
              <Lock className="size-4 text-muted-foreground" aria-hidden="true" />
              {session.user.email}
            </p>
            <p className="text-sm text-muted-foreground">
              This installation cannot verify a new address, so the email stays as it is.
            </p>
          </div>
        </AccountSection>

        <AccountSection title="Photo" description="Shown next to your name across the site.">
          <AvatarEditor
            name={session.user.name}
            imageId={session.avatarImageId}
            onSave={handleAvatar}
          />
        </AccountSection>

        <AccountSection title="About you" description="Details this site keeps with your account.">
          <DetailsForm details={details} onSubmit={handleDetails} />
        </AccountSection>

        <AccountSection title="Password" description="Choose a new one; you come back here after.">
          <div>
            <Link
              to="/change-password"
              search={{ redirect: "/account" }}
              className={buttonVariants({ variant: "outline" })}
            >
              <KeyRound />
              Change password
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
