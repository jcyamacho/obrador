import { type SubmitEvent, useId, useState } from "react";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  bioMaxLength,
  type ProfileDetails,
  type ProfileDetailsInput,
  profileDetailsSchema,
} from "@/lib/account";

type FieldErrors = Partial<Record<keyof ProfileDetailsInput, string[]>>;
type Outcome = "idle" | "saved" | "failed";

interface DetailsFormProps {
  details: ProfileDetails;
  onSubmit: (input: ProfileDetailsInput) => Promise<void>;
}

/**
 * Edits the profile fields the app owns. It validates in the browser to show field errors, then
 * hands the text to `onSubmit`. The server validates the same text again.
 */
export function DetailsForm({ details, onSubmit }: DetailsFormProps) {
  const bioId = useId();
  const phoneId = useId();
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [outcome, setOutcome] = useState<Outcome>("idle");
  const [pending, setPending] = useState(false);

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const input = { bio: String(form.get("bio")), phone: String(form.get("phone")) };
    const parsed = profileDetailsSchema.safeParse(input);

    if (!parsed.success) {
      setFieldErrors(z.flattenError(parsed.error).fieldErrors);
      setOutcome("idle");
      return;
    }

    setFieldErrors({});
    setPending(true);

    try {
      await onSubmit(input);
      setOutcome("saved");
    } catch {
      setOutcome("failed");
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
      <div className="flex flex-col gap-2">
        <Label htmlFor={bioId}>Bio</Label>
        <Textarea
          id={bioId}
          name="bio"
          rows={4}
          defaultValue={details.bio ?? ""}
          aria-invalid={fieldErrors.bio ? true : undefined}
          aria-describedby={`${bioId}-hint`}
        />
        <p id={`${bioId}-hint`} className="text-sm text-muted-foreground">
          {fieldErrors.bio ? (
            <span className="text-destructive">{fieldErrors.bio[0]}</span>
          ) : (
            `Optional. Up to ${bioMaxLength} characters.`
          )}
        </p>
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor={phoneId}>Phone</Label>
        <Input
          id={phoneId}
          name="phone"
          type="tel"
          autoComplete="tel"
          defaultValue={details.phone ?? ""}
          aria-invalid={fieldErrors.phone ? true : undefined}
          aria-describedby={`${phoneId}-hint`}
        />
        <p id={`${phoneId}-hint`} className="text-sm text-muted-foreground">
          {fieldErrors.phone ? (
            <span className="text-destructive">{fieldErrors.phone[0]}</span>
          ) : (
            "Optional."
          )}
        </p>
      </div>
      <div className="flex items-center gap-3">
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : "Save details"}
        </Button>
        <p role="status" className="text-sm">
          {outcome === "saved" && <span className="text-emerald-700">Details saved.</span>}
          {outcome === "failed" && (
            <span className="text-destructive">The details were not saved. Try again.</span>
          )}
        </p>
      </div>
    </form>
  );
}
