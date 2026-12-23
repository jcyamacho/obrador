import { expect, it } from "bun:test";
import { authErrorMessage } from "@/lib/auth-error.ts";

const fallback = "fallback";

it("tells a wrong password apart from a session that ended, which has the same status", () => {
  const wrongPassword = authErrorMessage(
    { code: "INVALID_EMAIL_OR_PASSWORD", status: 401 },
    fallback,
  );
  const noSession = authErrorMessage({ code: "UNAUTHORIZED", status: 401 }, fallback);

  expect(new Set([wrongPassword, noSession, fallback]).size).toBe(3);
});

it("explains a refusal for too many attempts, which has no code", () => {
  expect(authErrorMessage({ status: 429 }, fallback)).not.toBe(fallback);
});

it("never shows the English text of a refusal that it does not know", () => {
  const refusal = { code: "NEW_CODE", status: 400, message: "Text of the server" };

  expect(authErrorMessage(refusal, fallback)).toBe(fallback);
});
