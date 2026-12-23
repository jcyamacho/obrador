import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { type AppDatabase, openDatabase } from "@/db/client.ts";
import { applyMigrations } from "@/db/migrations.ts";
import { deleteProfile, readAvatar, saveAvatar, syncProfile } from "@/db/profiles.ts";
import { profiles } from "@/db/schema.ts";

const directory = mkdtempSync(join(tmpdir(), "obrador-app-profiles-"));
let db: AppDatabase;

beforeAll(async () => {
  db = openDatabase(`file:${join(directory, "app.db")}`);
  applyMigrations(db, "./drizzle");
  await db.insert(profiles).values([
    { id: "ada", name: "Ada", email: "ada@example.com" },
    { id: "bo", name: "Bo", email: "bo@example.com" },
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

describe("deleteProfile", () => {
  it("deletes only that user's row", async () => {
    await db.insert(profiles).values({
      id: "fay",
      name: "Fay",
      email: "fay@example.com",
      avatarImageId: "image-fay-0000000000",
    });

    expect(await readAvatar(db, "fay")).toBe("image-fay-0000000000");
    await deleteProfile(db, "fay");
    expect(await row("fay")).toBeUndefined();
    expect(await row("bo")).toBeDefined();
  });

  it("accepts a user without a row, so that a deletion can be repeated", async () => {
    expect(await readAvatar(db, "nobody")).toBeNull();
    await deleteProfile(db, "nobody");
  });
});

describe("syncProfile", () => {
  it("creates the row of a user the app has not seen", async () => {
    const identity = { id: "cy", name: "Cy", email: "cy@example.com" };

    expect(await syncProfile(db, identity)).toBeNull();
    expect(await row("cy")).toMatchObject(identity);
  });

  it("refreshes the name and the email and keeps the avatar", async () => {
    await db.insert(profiles).values({
      id: "di",
      name: "Di",
      email: "di@example.com",
      avatarImageId: "image-di-00000000000",
    });

    const renamed = { id: "di", name: "Diana", email: "diana@example.com" };

    expect(await syncProfile(db, renamed)).toBe("image-di-00000000000");
    expect(await row("di")).toMatchObject({
      ...renamed,
      avatarImageId: "image-di-00000000000",
    });
  });

  it("does not write when nothing changed", async () => {
    const identity = { id: "ed", name: "Ed", email: "ed@example.com" };
    const updatedAt = new Date(0);
    await db.insert(profiles).values({ ...identity, updatedAt });

    await syncProfile(db, identity);

    expect(await row("ed")).toMatchObject({ updatedAt });
  });
});
