export type Provider = "github" | "google";

const PROVIDER_LABELS: Record<Provider, string> = {
  github: "GitHub",
  google: "Google",
};

/** Buttons for the configured social providers, or nothing when there are none. */
export function providerButtons(providers: readonly Provider[]): string {
  if (providers.length === 0) {
    return "";
  }
  const buttons = providers.map(
    (provider) =>
      `<button class="provider" type="button" data-provider="${provider}">Continue with ${PROVIDER_LABELS[provider]}</button>`,
  );
  return `<div class="divider">or</div>\n    ${buttons.join("\n    ")}`;
}
