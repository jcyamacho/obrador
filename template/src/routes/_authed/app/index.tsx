import { createFileRoute, useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { NotebookPen } from "lucide-react";
import { NoteCard } from "@/components/notes/note-card";
import { NoteForm } from "@/components/notes/note-form";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { NoteInput } from "@/lib/notes";
import { createNote, deleteNote, listNotes, setNotePinned, updateNote } from "@/server/notes";

export const Route = createFileRoute("/_authed/app/")({
  loader: () => listNotes(),
  component: NotesPage,
});

function NotesPage() {
  const notes = Route.useLoaderData();
  const router = useRouter();
  const create = useServerFn(createNote);
  const update = useServerFn(updateNote);
  const pin = useServerFn(setNotePinned);
  const remove = useServerFn(deleteNote);

  // After each change the loader runs again, so the list always shows what the database holds.
  async function handleCreate(input: NoteInput) {
    await create({ data: input });
    await router.invalidate();
  }

  async function handleUpdate(id: string, input: NoteInput) {
    await update({ data: { id, ...input } });
    await router.invalidate();
  }

  async function handlePin(id: string, pinned: boolean) {
    await pin({ data: { id, pinned } });
    await router.invalidate();
  }

  async function handleDelete(id: string) {
    await remove({ data: { id } });
    await router.invalidate();
  }

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">Notes</h1>
        <p className="text-muted-foreground">Only you can see the notes you write here.</p>
      </header>

      <Card>
        <CardHeader>
          <CardTitle>New note</CardTitle>
        </CardHeader>
        <CardContent>
          <NoteForm submitLabel="Add note" onSubmit={handleCreate} />
        </CardContent>
      </Card>

      {notes.length === 0 ? (
        <section className="flex flex-col items-center gap-2 rounded-xl border border-dashed p-10 text-center">
          <NotebookPen className="size-6 text-muted-foreground" />
          <p className="font-medium">No notes yet</p>
          <p className="text-sm text-muted-foreground">
            Write your first note with the form above.
          </p>
        </section>
      ) : (
        <ul className="flex flex-col gap-4">
          {notes.map((note) => (
            <li key={note.id}>
              <NoteCard
                note={note}
                onSave={(input) => handleUpdate(note.id, input)}
                onPin={(pinned) => handlePin(note.id, pinned)}
                onDelete={() => handleDelete(note.id)}
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
