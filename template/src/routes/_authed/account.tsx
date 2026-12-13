import { createFileRoute, useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { KeyRound } from "lucide-react";
import { DetailsForm } from "@/components/account/details-form";
import { NameForm } from "@/components/account/name-form";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { ProfileDetailsInput } from "@/lib/account";
import { changePasswordPath } from "@/lib/redirect";
import { getProfileDetails, updateProfileDetails } from "@/server/account";

export const Route = createFileRoute("/_authed/account")({
  loader: () => getProfileDetails(),
  component: AccountPage,
});

function AccountPage() {
  const details = Route.useLoaderData();
  const { session } = Route.useRouteContext();
  const router = useRouter();
  const saveDetails = useServerFn(updateProfileDetails);

  // After a change the route loads again, so the page shows what the servers hold.
  async function handleDetails(input: ProfileDetailsInput) {
    await saveDetails({ data: input });
    await router.invalidate();
  }

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">Account</h1>
        <p className="text-muted-foreground">Only you can see and change what is on this page.</p>
      </header>

      <Card>
        <CardHeader>
          <CardTitle>Sign-in identity</CardTitle>
          <CardDescription>Your name and email, as the sign-in service holds them.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <NameForm name={session.user.name} onSaved={() => router.invalidate()} />
          <div className="flex flex-col gap-2">
            <Label htmlFor="account-email">Email</Label>
            <Input id="account-email" value={session.user.email} readOnly disabled />
            <p className="text-sm text-muted-foreground">
              The email cannot be changed here. Changing it needs a verification step that the
              sign-in service of this installation does not offer.
            </p>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>About you</CardTitle>
          <CardDescription>Details this site keeps with your account.</CardDescription>
        </CardHeader>
        <CardContent>
          <DetailsForm details={details} onSubmit={handleDetails} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Password</CardTitle>
          <CardDescription>
            You change it on the sign-in service and come back here.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <a
            href={changePasswordPath("/account")}
            className={buttonVariants({ variant: "outline" })}
          >
            <KeyRound />
            Change password
          </a>
        </CardContent>
      </Card>
    </div>
  );
}
