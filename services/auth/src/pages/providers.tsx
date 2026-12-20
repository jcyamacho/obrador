import type { Provider } from "@/accounts/better-auth.ts";

const PROVIDER_LABELS: Record<Provider, string> = {
  github: "GitHub",
  google: "Google",
};

/** Buttons for the configured social providers, or nothing when there are none. */
export function ProviderButtons(props: { providers: readonly Provider[] }) {
  if (props.providers.length === 0) {
    return null;
  }
  return (
    <>
      <div class="divider">or</div>
      {props.providers.map((provider) => (
        <button class="provider" type="button" data-provider={provider}>
          Continue with {PROVIDER_LABELS[provider]}
        </button>
      ))}
    </>
  );
}
