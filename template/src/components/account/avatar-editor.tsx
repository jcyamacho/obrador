import { ImageUp, LoaderCircle, Trash2, TriangleAlert } from "lucide-react";
import { type ChangeEvent, useEffect, useRef, useState } from "react";
import { Avatar } from "@/components/avatar";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { saveImageChange } from "@/lib/image-change";
import {
  acceptedImageTypes,
  deleteImage,
  fetchMaxFileBytes,
  formatMegabytes,
  uploadImage,
} from "@/lib/media";

type Status =
  | { kind: "idle" }
  | { kind: "working"; label: string }
  | { kind: "saved"; label: string }
  | { kind: "problem"; message: string };

interface AvatarEditorProps {
  name: string;
  imageId: string | null;
  /** Stores the new id, or null to remove the photo, and answers with the id it replaced. */
  onSave: (imageId: string | null) => Promise<{ previousImageId: string | null }>;
  /** Reads the id the server holds now. */
  readStored: () => Promise<string | null>;
  /** Loads the page's data again after a change. */
  onSaved: () => Promise<void>;
}

/**
 * Uploads, replaces and removes the user's photo. The browser sends the file to the media
 * service, and only the id it answers with goes to the app.
 */
export function AvatarEditor({ name, imageId, onSave, readStored, onSaved }: AvatarEditorProps) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const [maxFileBytes, setMaxFileBytes] = useState<number | null>(null);
  const working = status.kind === "working";

  useEffect(() => {
    let current = true;

    fetchMaxFileBytes().then((bytes) => {
      if (current) {
        setMaxFileBytes(bytes);
      }
    });

    return () => {
      current = false;
    };
  }, []);

  async function save(nextImageId: string | null, savedLabel: string) {
    const { saved, unusedImageId } = await saveImageChange({
      previousImageId: imageId,
      nextImageId,
      save: () => onSave(nextImageId),
      readStored,
    });

    // The page shows the new photo before the old one is deleted.
    if (saved) {
      await onSaved();
    }

    if (unusedImageId) {
      await deleteImage(unusedImageId);
    }

    setStatus(
      saved
        ? { kind: "saved", label: savedLabel }
        : { kind: "problem", message: "The photo was not saved. Try again." },
    );
  }

  async function handleFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";

    if (!file) {
      return;
    }

    setStatus({ kind: "working", label: "Uploading…" });
    const upload = await uploadImage(file);

    if (!upload.ok) {
      setStatus({ kind: "problem", message: upload.problem.message });
      return;
    }

    await save(upload.imageId, "Photo saved.");
  }

  async function handleRemove() {
    setStatus({ kind: "working", label: "Removing…" });
    await save(null, "Photo removed.");
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-5">
        <Avatar name={name} imageId={imageId} size={96} />
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={working}
              onClick={() => fileInput.current?.click()}
            >
              <ImageUp />
              {imageId ? "Change photo" : "Upload photo"}
            </Button>
            {imageId && (
              <Button type="button" variant="ghost" disabled={working} onClick={handleRemove}>
                <Trash2 />
                Remove
              </Button>
            )}
          </div>
          <p className="text-sm text-muted-foreground">
            JPEG, PNG, WebP, GIF or AVIF
            {maxFileBytes === null ? "." : `, up to ${formatMegabytes(maxFileBytes)}.`}
          </p>
        </div>
        <input
          ref={fileInput}
          type="file"
          accept={acceptedImageTypes}
          className="sr-only"
          tabIndex={-1}
          aria-label="Photo file"
          onChange={handleFile}
        />
      </div>

      {status.kind === "problem" && (
        <Alert variant="destructive">
          <TriangleAlert />
          <AlertDescription>{status.message}</AlertDescription>
        </Alert>
      )}
      <p role="status" className="min-h-5 text-sm">
        {status.kind === "working" && (
          <span className="flex items-center gap-2 text-muted-foreground fade-in-0 duration-200 motion-safe:animate-in">
            <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
            {status.label}
          </span>
        )}
        {status.kind === "saved" && (
          <span className="text-emerald-700 fade-in-0 duration-200 motion-safe:animate-in">
            {status.label}
          </span>
        )}
      </p>
    </div>
  );
}
