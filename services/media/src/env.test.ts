import assert from "node:assert/strict";
import { test } from "bun:test";
import { EnvError, parseEnv } from "./env.ts";

test("only APP_HOST is required; the rest has the appliance defaults", () => {
  assert.deepEqual(parseEnv({ APP_HOST: "App.Example.com:8080" }), {
    appHost: "app.example.com",
    previewHost: undefined,
    mediaDir: "/data/media",
    port: 4400,
  });
  assert.deepEqual(
    parseEnv({
      APP_HOST: "app.localhost",
      PREVIEW_HOST: "preview.localhost",
      MEDIA_DIR: "/tmp/media",
      MEDIA_PORT: "4401",
    }),
    {
      appHost: "app.localhost",
      previewHost: "preview.localhost",
      mediaDir: "/tmp/media",
      port: 4401,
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

test("the preview host cannot be the app host", () => {
  assert.throws(
    () => parseEnv({ APP_HOST: "app.localhost", PREVIEW_HOST: "app.localhost:5173" }),
    /PREVIEW_HOST: must differ from APP_HOST/,
  );
});
