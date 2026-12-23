import { afterAll, afterEach, expect, spyOn, test } from "bun:test";
import { resetPassword } from "@/lib/auth-admin.ts";
import { authErrorMessage } from "@/lib/auth-error.ts";

const fetchSpy = spyOn(globalThis, "fetch");

afterEach(() => {
  fetchSpy.mockReset();
});

afterAll(() => {
  fetchSpy.mockRestore();
});

test("a password reset of a user who no longer exists says so", async () => {
  fetchSpy.mockResolvedValue(
    Response.json({ message: "This user does not exist." }, { status: 404 }),
  );

  const unknownUser = authErrorMessage({ code: "USER_NOT_FOUND" }, "fallback");
  await expect(resetPassword("user-1")).rejects.toThrow(unknownUser);
});

test("a password reset that fails for an unknown reason gives the status", async () => {
  fetchSpy.mockResolvedValue(new Response("Bad gateway", { status: 502 }));

  await expect(resetPassword("user-1")).rejects.toThrow("502");
});
