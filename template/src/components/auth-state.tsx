import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { AuthHomeLink } from "@/components/auth-card";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";

interface AuthStateProps {
  icon: LucideIcon;
  title: string;
  children: ReactNode;
  /** Links or buttons that lead out of the state. */
  actions: ReactNode;
}

/**
 * A page of the sign-in area that has no form to show: a feature that is off, or a link that no
 * longer works. The dashed frame and the icon set it apart from a form at a glance.
 */
export function AuthState({ icon: Icon, title, children, actions }: AuthStateProps) {
  return (
    <main className="mx-auto flex min-h-svh max-w-sm flex-col justify-center gap-6 px-6 py-16">
      <AuthHomeLink />
      <Empty className="flex-none border bg-muted/40 p-8">
        <EmptyHeader>
          <EmptyMedia variant="icon" className="size-12 rounded-full text-muted-foreground">
            <Icon className="size-5" />
          </EmptyMedia>
          <EmptyTitle className="text-lg font-semibold">
            <h1>{title}</h1>
          </EmptyTitle>
          <EmptyDescription>{children}</EmptyDescription>
        </EmptyHeader>
        <EmptyContent className="flex-row flex-wrap justify-center">{actions}</EmptyContent>
      </Empty>
    </main>
  );
}
