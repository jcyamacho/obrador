import { describe, expect, it, spyOn } from "bun:test";
import { texts } from "@/i18n/texts.ts";
import { problemOf } from "@/lib/form-request.ts";

describe("problemOf", () => {
  it("answers with what the request answered", async () => {
    expect(await problemOf(async () => null)).toBeNull();
    expect(await problemOf(async () => "Wrong password.")).toBe("Wrong password.");
  });

  it("turns a request without an answer into a message, so the form can be sent again", async () => {
    const logged = spyOn(console, "error").mockImplementation(() => undefined);

    const problem = await problemOf(async () => {
      throw new TypeError("Failed to fetch");
    });
    logged.mockRestore();

    expect(problem).toBe(texts().authError.noAnswer);
  });
});
