import { describe, expect, it } from "bun:test";
import { forwardedOrigin, stableServiceProxy } from "../../scripts/dev-proxy.ts";

describe("stableServiceProxy", () => {
  it("adds no proxy without a preview host", () => {
    expect(stableServiceProxy(undefined)).toEqual({});
  });

  it("sends /_auth and /_media to the services as requests for the preview host", () => {
    const proxy = stableServiceProxy("preview.example.com");

    expect(Object.keys(proxy)).toEqual(["/_auth", "/_media"]);
    expect(proxy["/_auth"]).toMatchObject({
      target: "http://127.0.0.1:4100",
      headers: { "x-forwarded-host": "preview.example.com", "x-forwarded-proto": "http" },
    });
    expect(proxy["/_media"]).toMatchObject({
      target: "http://127.0.0.1:4400",
      headers: { "x-forwarded-host": "preview.example.com", "x-forwarded-proto": "http" },
    });
  });
});

describe("forwardedOrigin", () => {
  const preview = "preview.example.com";

  it("presents a request from the dev server's own page as coming from the preview", () => {
    expect(forwardedOrigin("http://localhost:5173", "localhost:5173", preview)).toBe(
      "http://preview.example.com",
    );
  });

  it("leaves the origin of a foreign page as it is, so the services refuse its writes", () => {
    expect(forwardedOrigin("https://evil.example", "localhost:5173", preview)).toBe(
      "https://evil.example",
    );
    expect(forwardedOrigin("https://app.example.com", "localhost:5173", preview)).toBe(
      "https://app.example.com",
    );
  });

  it("adds no origin to a request that has none", () => {
    expect(forwardedOrigin(undefined, "localhost:5173", preview)).toBeUndefined();
  });
});
