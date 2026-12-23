import { afterAll, afterEach, expect, spyOn, test } from "bun:test";
import { resetPassword } from "@/lib/auth-admin.ts";

const fetchSpy = spyOn(globalThis, "fetch");

afterEach(() => {
  fetchSpy.mockReset();
});

afterAll(() => {
  fetchSpy.mockRestore();
});

test("a refused password reset gives the auth server's reason", async () => {
  fetchSpy.mockResolvedValue(
    Response.json({ message: "This user does not exist." }, { status: 404 }),
  );

  await expect(resetPassword("user-1")).rejects.toThrow("This user does not exist.");
});

test("a refused password reset without a reason gives the status", async () => {
  fetchSpy.mockResolvedValue(new Response("Bad gateway", { status: 502 }));

  await expect(resetPassword("user-1")).rejects.toThrow("The auth server answered 502");
});
