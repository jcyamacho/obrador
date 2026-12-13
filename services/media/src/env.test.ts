import assert from "node:assert/strict";
import { test } from "bun:test";
import { EnvError, parseEnv } from "./env.ts";
import { DEFAULT_LIMITS, MB } from "./limits.ts";

test("only APP_HOST is required; the rest has the appliance defaults", () => {
  assert.deepEqual(parseEnv({ APP_HOST: "App.Example.com:8080" }), {
    appHost: "app.example.com",
    previewHost: undefined,
    mediaDir: "/data/media",
    port: 4400,
    limits: DEFAULT_LIMITS,
  });
  assert.deepEqual(
    parseEnv({
      APP_HOST: "app.localhost",
      PREVIEW_HOST: "preview.localhost",
      MEDIA_DIR: "/tmp/media",
      MEDIA_PORT: "4401",
      MEDIA_MAX_FILE_MB: "50",
      MEDIA_USER_QUOTA_MB: "500",
      MEDIA_ADMIN_QUOTA_MB: "102400",
    }),
    {
      appHost: "app.localhost",
      previewHost: "preview.localhost",
      mediaDir: "/tmp/media",
      port: 4401,
      limits: { maxFileBytes: 50 * MB, userQuotaBytes: 500 * MB, adminQuotaBytes: 102400 * MB },
    },
  );
});

test("the error names every invalid or missing variable, and an empty one counts as missing", () => {
  const error = (() => {
    try {
      parseEnv({ APP_HOST: "", PREVIEW_HOST: "bad host", MEDIA_DIR: "media", MEDIA_PORT: "99999" });
    } catch (caught) {
      return caught;
    }
  })();
  assert.ok(error instanceof EnvError);
  assert.match(error.message, /APP_HOST: is required/);
  assert.match(error.message, /PREVIEW_HOST: must be a host name/);
  assert.match(error.message, /MEDIA_DIR: must be an absolute path/);
  assert.match(error.message, /MEDIA_PORT: must be a port number/);
});

test("limits are whole megabytes, and a file cannot exceed 1024 MB", () => {
  const error = (() => {
    try {
      parseEnv({
        APP_HOST: "app.localhost",
        MEDIA_MAX_FILE_MB: "2048",
        MEDIA_USER_QUOTA_MB: "1.5",
        MEDIA_ADMIN_QUOTA_MB: "0",
      });
    } catch (caught) {
      return caught;
    }
  })();
  assert.ok(error instanceof EnvError);
  assert.match(
    error.message,
    /MEDIA_MAX_FILE_MB: must be a whole number of megabytes from 1 to 1024/,
  );
  assert.match(error.message, /MEDIA_USER_QUOTA_MB: must be a whole number of megabytes/);
  assert.match(error.message, /MEDIA_ADMIN_QUOTA_MB: must be a whole number of megabytes/);
});

test("the preview host cannot be the app host", () => {
  assert.throws(
    () => parseEnv({ APP_HOST: "app.localhost", PREVIEW_HOST: "app.localhost:5173" }),
    /PREVIEW_HOST: must differ from APP_HOST/,
  );
});
