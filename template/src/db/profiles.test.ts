import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { profileDetailsSchema } from "../lib/account.ts";
import { type AppDatabase, openDatabase } from "./client.ts";
import { applyMigrations } from "./migrations.ts";
import { findProfileDetails, saveAvatar, saveProfileDetails } from "./profiles.ts";
import { profiles } from "./schema.ts";

const directory = mkdtempSync(join(tmpdir(), "obrador-app-profiles-"));
let db: AppDatabase;

beforeAll(async () => {
  db = openDatabase(`file:${join(directory, "app.db")}`);
  applyMigrations(db, "./drizzle");
  await db.insert(profiles).values([
    { id: "ada", name: "Ada", email: "ada@example.com" },
    {
      id: "bo",
      name: "Bo",
      email: "bo@example.com",
      bio: "Bo's own bio",
      phone: "+34 600 000 000",
    },
  ]);
});

afterAll(() => {
  db.$client.close();
  rmSync(directory, { recursive: true, force: true });
});

async function row(id: string) {
  const [found] = await db.select().from(profiles).where(eq(profiles.id, id));
  return found;
}

describe("saveProfileDetails", () => {
  it("changes the caller's row and leaves every other row alone", async () => {
    const saved = await saveProfileDetails(db, "ada", { bio: "Mathematician", phone: null });

    expect(saved).toBe(true);
    expect(await findProfileDetails(db, "ada")).toEqual({ bio: "Mathematician", phone: null });
    expect(await findProfileDetails(db, "bo")).toEqual({
      bio: "Bo's own bio",
      phone: "+34 600 000 000",
    });
  });

  it("ignores an id and any other extra field in the request input", async () => {
    const hostile = {
      id: "bo",
      name: "Renamed",
      email: "taken@example.com",
      bio: "Written by Ada",
      phone: "",
    };

    const details = profileDetailsSchema.parse(hostile);
    await saveProfileDetails(db, "ada", details);

    expect(details).toEqual({ bio: "Written by Ada", phone: null });
    expect(await row("ada")).toMatchObject({ name: "Ada", email: "ada@example.com" });
    expect(await row("bo")).toMatchObject({ name: "Bo", bio: "Bo's own bio" });
  });

  it("reports a user without a profile row", async () => {
    expect(await saveProfileDetails(db, "nobody", { bio: null, phone: null })).toBe(false);
  });
});

describe("saveAvatar", () => {
  it("sets the caller's avatar, reports the one it replaced and leaves other rows alone", async () => {
    const first = await saveAvatar(db, "ada", "image-one-0000000000");
    const second = await saveAvatar(db, "ada", "image-two-0000000000");
    const cleared = await saveAvatar(db, "ada", null);

    expect(first).toEqual({ previousImageId: null });
    expect(second).toEqual({ previousImageId: "image-one-0000000000" });
    expect(cleared).toEqual({ previousImageId: "image-two-0000000000" });
    expect(await row("ada")).toMatchObject({ avatarImageId: null });
    expect(await row("bo")).toMatchObject({ avatarImageId: null });
  });

  it("reports a user without a profile row", async () => {
    expect(await saveAvatar(db, "nobody", "image-one-0000000000")).toBeUndefined();
  });
});
