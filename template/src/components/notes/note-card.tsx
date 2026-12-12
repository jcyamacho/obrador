import { Pencil, Pin, PinOff, Trash2 } from "lucide-react";
import { useState } from "react";
import { NoteForm } from "@/components/notes/note-form";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { NoteInput } from "@/lib/notes";

// A fixed locale and time zone, so the server and the browser render the same text.
const dateFormat = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeZone: "UTC" });

interface Note {
  id: string;
  title: string;
  body: string;
  pinned: boolean;
  updatedAt: Date;
}

interface NoteCardProps {
  note: Note;
  onSave: (input: NoteInput) => Promise<void>;
  onPin: (pinned: boolean) => Promise<void>;
  onDelete: () => Promise<void>;
}

export function NoteCard({ note, onSave, onPin, onDelete }: NoteCardProps) {
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  async function handleSave(input: NoteInput) {
    await onSave(input);
    setEditing(false);
  }

  async function run(action: () => Promise<void>, failureMessage: string) {
    setBusy(true);
    setFailure(null);

    try {
      await action();
    } catch {
      setFailure(failureMessage);
    } finally {
      setBusy(false);
    }
  }

  if (editing) {
    return (
      <Card className="ring-2 ring-ring">
        <CardHeader>
          <CardTitle>Edit note</CardTitle>
        </CardHeader>
        <CardContent>
          <NoteForm
            initial={note}
            submitLabel="Save changes"
            onSubmit={handleSave}
            onCancel={() => setEditing(false)}
          />
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className={note.pinned ? "bg-muted/50 ring-foreground/25" : undefined}>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          {note.pinned && <Pin className="size-4 shrink-0 fill-current" aria-label="Pinned" />}
          {note.title}
        </CardTitle>
        <CardAction className="flex gap-1">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={note.pinned ? `Unpin ${note.title}` : `Pin ${note.title}`}
            onClick={() => run(() => onPin(!note.pinned), "The note could not be changed.")}
            disabled={busy}
          >
            {note.pinned ? <PinOff /> : <Pin />}
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`Edit ${note.title}`}
            onClick={() => setEditing(true)}
            disabled={busy}
          >
            <Pencil />
          </Button>
          <Button
            variant="destructive"
            size="icon-sm"
            aria-label={`Delete ${note.title}`}
            onClick={() => run(onDelete, "The note could not be deleted.")}
            disabled={busy}
          >
            <Trash2 />
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {note.body && <p className="text-sm whitespace-pre-wrap">{note.body}</p>}
        <time dateTime={note.updatedAt.toISOString()} className="text-xs text-muted-foreground">
          Updated {dateFormat.format(note.updatedAt)}
        </time>
        {failure && (
          <p role="alert" className="text-sm text-destructive">
            {failure} Try again.
          </p>
        )}
      </CardContent>
    </Card>
  );
}
