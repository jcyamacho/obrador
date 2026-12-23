import type { JSX } from "hono/jsx/jsx-runtime";
import type { BackedUpDatabase } from "@/db/backup.ts";
import type { BackupFailure } from "@/db/daily-backups.ts";

const CONTENT: Record<BackedUpDatabase, string> = {
  app_prod: "the website's data",
  auth: "the sign-in accounts",
  media_prod: "the image records",
};

type BackupFailuresProps = { failures: readonly BackupFailure[] };

export function BackupFailures({ failures }: BackupFailuresProps): JSX.Element | null {
  if (failures.length === 0) return null;
  return (
    <div class="notice error" role="alert">
      <p>Today's backup is missing for a part of your site. Obrador tries again every hour.</p>
      <ul>
        {failures.map(({ database, message }) => (
          <li>
            No backup of {CONTENT[database]}: {message}
          </li>
        ))}
      </ul>
    </div>
  );
}
