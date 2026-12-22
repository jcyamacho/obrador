import { afterEach, describe, expect, it, mock, spyOn } from "bun:test";
import { healthResponse } from "@/lib/health.ts";

describe("healthResponse", () => {
  afterEach(() => {
    mock.restore();
  });

  it("answers 200 when the database check succeeds", async () => {
    const response = await healthResponse(async () => [{ "?column?": 1 }]);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "ok" });
  });

  it("answers 503 when the database check fails", async () => {
    spyOn(console, "error").mockImplementation(() => {});

    const response = await healthResponse(async () => {
      throw new Error("connection refused");
    });

    expect(response.status).toBe(503);
  });

  it("answers 503 when the database does not answer in time", async () => {
    spyOn(console, "error").mockImplementation(() => {});
    const neverAnswers = () => new Promise<never>(() => {});

    const response = await healthResponse(neverAnswers, 10);

    expect(response.status).toBe(503);
  });
});
