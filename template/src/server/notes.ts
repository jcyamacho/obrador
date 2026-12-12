import { notFound } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { and, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { notes } from "@/db/schema";
import { requireSession } from "@/lib/auth";
import { noteIdSchema, noteInputSchema, notePinSchema, noteUpdateSchema } from "@/lib/notes";

// Every query filters by owner, so a user can only read or change their own notes.
function ownedNote(noteId: string, ownerId: string) {
  return and(eq(notes.id, noteId), eq(notes.ownerId, ownerId));
}

export const listNotes = createServerFn({ method: "GET" }).handler(async () => {
  const { user } = await requireSession();

  return db
    .select({
      id: notes.id,
      title: notes.title,
      body: notes.body,
      pinned: notes.pinned,
      updatedAt: notes.updatedAt,
    })
    .from(notes)
    .where(eq(notes.ownerId, user.id))
    .orderBy(desc(notes.pinned), desc(notes.updatedAt));
});

export const createNote = createServerFn({ method: "POST" })
  .validator(noteInputSchema)
  .handler(async ({ data }) => {
    const { user } = await requireSession();

    await db.insert(notes).values({ ...data, ownerId: user.id });
  });

export const updateNote = createServerFn({ method: "POST" })
  .validator(noteUpdateSchema)
  .handler(async ({ data }) => {
    const { user } = await requireSession();
    const { id, ...changes } = data;

    const updated = await db
      .update(notes)
      .set({ ...changes, updatedAt: new Date() })
      .where(ownedNote(id, user.id))
      .returning({ id: notes.id });

    if (updated.length === 0) {
      throw notFound();
    }
  });

// Pinning does not touch `updatedAt`: that column records when the text last changed.
export const setNotePinned = createServerFn({ method: "POST" })
  .validator(notePinSchema)
  .handler(async ({ data }) => {
    const { user } = await requireSession();

    const updated = await db
      .update(notes)
      .set({ pinned: data.pinned })
      .where(ownedNote(data.id, user.id))
      .returning({ id: notes.id });

    if (updated.length === 0) {
      throw notFound();
    }
  });

export const deleteNote = createServerFn({ method: "POST" })
  .validator(noteIdSchema)
  .handler(async ({ data }) => {
    const { user } = await requireSession();

    const deleted = await db
      .delete(notes)
      .where(ownedNote(data.id, user.id))
      .returning({ id: notes.id });

    if (deleted.length === 0) {
      throw notFound();
    }
  });
