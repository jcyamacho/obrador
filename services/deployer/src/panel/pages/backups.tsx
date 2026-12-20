import type { JSX } from "hono/jsx/jsx-runtime";
import type { BackupInfo } from "@/db/backup.ts";
import { Time } from "@/panel/layout.tsx";

function size(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function BackupRow({ backup }: { backup: BackupInfo }): JSX.Element {
  return (
    <tr>
      <td>
        <code>{backup.name}</code>
      </td>
      <td>
        <Time iso={backup.modifiedAt} />
      </td>
      <td>{size(backup.bytes)}</td>
      <td>
        {backup.restorable ? (
          <form method="post" action="/_obrador/backups/restore">
            <input type="hidden" name="name" value={backup.name} />
            <label class="check">
              <input type="checkbox" name="confirm" value="yes" required /> Replace production data
              with this backup
            </label>
            <button class="danger">Restore</button>
          </form>
        ) : (
          "Not restorable from here"
        )}
      </td>
    </tr>
  );
}

export function backupsPage(backups: readonly BackupInfo[]): JSX.Element {
  return (
    <>
      <h1>Backups</h1>
      <p class="lead">
        A restore replaces the production database with the backup. Data written after the backup is
        lost. The release restarts.
      </p>
      <p class="lead">
        Backups hold the image records, not the image files. A deleted image can be recovered for 30
        days.
      </p>
      {backups.length === 0 ? (
        <p class="empty">
          No backup yet. One is taken before each deploy with migrations, and once a day.
        </p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Backup</th>
              <th>Taken</th>
              <th>Size</th>
              <th>Restore into production</th>
            </tr>
          </thead>
          <tbody>
            {backups.map((backup) => (
              <BackupRow backup={backup} />
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}
