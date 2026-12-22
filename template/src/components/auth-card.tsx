import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { site } from "@/lib/site";

interface AuthCardProps {
  title: string;
  description: string;
  children: ReactNode;
}

/** The way back to the home page from the pages of the sign-in area. */
export function AuthHomeLink() {
  return (
    <Link to="/" className="text-sm font-medium text-muted-foreground hover:text-foreground">
      {site.name}
    </Link>
  );
}

/** The shared frame of the sign-in and sign-up pages. */
export function AuthCard({ title, description, children }: AuthCardProps) {
  return (
    <main className="mx-auto flex min-h-svh max-w-sm flex-col justify-center gap-6 px-6 py-16">
      <AuthHomeLink />
      <Card>
        <CardHeader>
          <CardTitle>{title}</CardTitle>
          <CardDescription>{description}</CardDescription>
        </CardHeader>
        <CardContent>{children}</CardContent>
      </Card>
    </main>
  );
}
