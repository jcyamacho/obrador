import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { AuthHomeLink } from "@/components/auth-card";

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
      <section className="flex flex-col items-center gap-4 rounded-xl border border-dashed bg-muted/40 p-8 text-center">
        <div className="flex size-12 items-center justify-center rounded-full bg-muted text-muted-foreground">
          <Icon className="size-5" />
        </div>
        <h1 className="text-lg font-semibold">{title}</h1>
        <p className="text-sm text-muted-foreground">{children}</p>
        <div className="flex flex-wrap justify-center gap-2">{actions}</div>
      </section>
    </main>
  );
}
