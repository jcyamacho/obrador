import { describe, expect, it } from "bun:test";
import { hasRole, parseSession, sessionLookupHeaders, toProfile } from "./session.ts";

const authServerAnswer = {
  session: { id: "s1", token: "secret-session-token", userId: "u1" },
  user: {
    id: "u1",
    email: "ada@example.com",
    name: "Ada",
    role: "admin",
    mustChangePassword: true,
    emailVerified: true,
  },
};

describe("parseSession", () => {
  it("returns null when nobody is signed in", () => {
    expect(parseSession(null)).toBeNull();
  });

  it("keeps the user fields the app uses and drops the session token", () => {
    const session = parseSession(authServerAnswer);

    expect(session).toEqual({
      user: {
        id: "u1",
        email: "ada@example.com",
        name: "Ada",
        role: "admin",
        mustChangePassword: true,
      },
    });
    expect(JSON.stringify(session)).not.toContain("secret-session-token");
  });

  it("treats a user without a role as a regular user with no pending password change", () => {
    const session = parseSession({ user: { id: "u2", email: "bo@example.com", name: "Bo" } });

    expect(session?.user.role).toBe("user");
    expect(session?.user.mustChangePassword).toBe(false);
  });

  it("rejects an answer without a user id", () => {
    expect(() => parseSession({ user: { email: "x@example.com", name: "X" } })).toThrow();
  });
});

describe("hasRole", () => {
  it("matches a single role", () => {
    expect(hasRole({ role: "admin" }, "admin")).toBe(true);
    expect(hasRole({ role: "user" }, "admin")).toBe(false);
  });

  it("matches one role in a comma-separated list", () => {
    expect(hasRole({ role: "user, admin" }, "admin")).toBe(true);
  });

  it("does not match a role that only contains the name", () => {
    expect(hasRole({ role: "superadmin" }, "admin")).toBe(false);
  });
});

describe("toProfile", () => {
  it("maps the session user to a profiles row", () => {
    const session = parseSession(authServerAnswer);

    expect(session && toProfile(session.user)).toEqual({
      id: "u1",
      name: "Ada",
      email: "ada@example.com",
    });
  });
});

describe("sessionLookupHeaders", () => {
  it("forwards the cookie and the public host, and nothing else", () => {
    const incoming = new Headers({
      cookie: "session=abc",
      "x-forwarded-host": "app.example.com",
      "x-forwarded-proto": "https",
      authorization: "Bearer other",
      host: "127.0.0.1:5001",
    });

    const headers = sessionLookupHeaders(incoming);

    expect(Object.fromEntries(headers)).toEqual({
      cookie: "session=abc",
      "x-forwarded-host": "app.example.com",
      "x-forwarded-proto": "https",
    });
  });

  it("sends no cookie header when the request has none", () => {
    const headers = sessionLookupHeaders(new Headers());

    expect(headers.has("cookie")).toBe(false);
  });
});
