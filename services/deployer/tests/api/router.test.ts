import assert from "node:assert/strict";
import { test } from "bun:test";
import { callerOf, createSocketHandler } from "@/api/router.ts";
import { fakeOperations, PROD_SECRET, SHA_A, TEST_ACCOUNTS } from "../helpers.ts";

function request(method: string, path: string, body?: string): Request {
  return new Request(`http://localhost${path}`, {
    method,
    headers: {
      "x-obrador-caller": "agent",
      // The CLI declares every body as JSON.
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { body }),
  });
}

test("only the contract's routes exist on the socket", async () => {
  const handler = createSocketHandler(fakeOperations());
  const missing: Array<[string, string]> = [
    ["GET", "/"],
    ["GET", "/v1/deploy"],
    ["POST", "/v1/status"],
    ["POST", "/v1/env"],
    ["POST", "/v1/db/restore"],
    ["POST", "/v1/approve"],
    ["GET", "/v1/secrets"],
    ["DELETE", "/v1/rollback"],
    ["POST", "/v1/preview/accounts"],
    ["GET", "/v1/preview/accounts/reset"],
    ["POST", "/v1/rollback/"],
    ["GET", "/_obrador/"],
    ["POST", "/_obrador/deploy-mode"],
    ["POST", "/v1/deploy-mode"],
    ["POST", "/v1/mode"],
    ["PUT", "/v1/status"],
    ["POST", "/v1/deploy/mode"],
  ];

  for (const [method, path] of missing) {
    const response = await handler(request(method, path));
    assert.equal(response.status, 404, `${method} ${path}`);
  }
});

test("deploy streams one JSON event per line", async () => {
  const operations = fakeOperations();
  const handler = createSocketHandler(operations);

  const response = await handler(request("POST", "/v1/deploy"));
  const text = await response.text();

  const events = text
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  assert.deepEqual(
    events.map((event) => event.type),
    ["step", "done"],
  );
  assert.deepEqual(operations.calls[0], { name: "deploy", args: ["agent"] });
});

test("env lists production names without values and development with values", async () => {
  const handler = createSocketHandler(fakeOperations({ devVariables: { API_URL: "http://dev" } }));

  const response = await handler(request("GET", "/v1/env"));
  const text = await response.text();

  assert.deepEqual(JSON.parse(text), {
    prod: { names: ["DATABASE_URL", "STRIPE_KEY"] },
    dev: { variables: { API_URL: "http://dev" } },
  });
  assert.equal(text.includes(PROD_SECRET), false);
});

test("the agent reads and resets the test accounts of the preview", async () => {
  const operations = fakeOperations();
  const handler = createSocketHandler(operations);

  const read = await handler(request("GET", "/v1/preview/accounts"));
  assert.deepEqual(await read.json(), { ok: true, accounts: TEST_ACCOUNTS });
  assert.deepEqual(operations.calls, []);

  const reset = await handler(request("POST", "/v1/preview/accounts/reset"));
  assert.deepEqual(await reset.json(), { ok: true, accounts: TEST_ACCOUNTS });
  assert.deepEqual(operations.calls, [{ name: "resetTestAccounts", args: ["agent"] }]);
});

test("rollback accepts a valid release id or none, and nothing else", async () => {
  const operations = fakeOperations();
  const handler = createSocketHandler(operations);

  const bad = await handler(
    request("POST", "/v1/rollback", JSON.stringify({ release: "../seed" })),
  );
  const notJson = await handler(request("POST", "/v1/rollback", "release=seed"));
  const good = await handler(request("POST", "/v1/rollback", JSON.stringify({ release: SHA_A })));
  const notDeclared = await handler(
    new Request("http://localhost/v1/rollback", {
      method: "POST",
      headers: { "x-obrador-caller": "agent", "content-type": "text/plain" },
      body: JSON.stringify({ release: SHA_A }),
    }),
  );
  const previous = await handler(request("POST", "/v1/rollback", "{}"));

  assert.equal(bad.status, 400);
  assert.equal(notJson.status, 400);
  assert.equal(notDeclared.status, 400);
  assert.equal(good.status, 200);
  assert.equal(previous.status, 200);
  assert.deepEqual(
    operations.calls.map((call) => call.args),
    [
      [SHA_A, "agent"],
      [undefined, "agent"],
    ],
  );
});

test("logs validates kind, release and tail before reading anything", async () => {
  const operations = fakeOperations();
  const handler = createSocketHandler(operations);

  const badRelease = await handler(request("GET", "/v1/logs?kind=release&release=../../secrets"));
  const badKind = await handler(request("GET", "/v1/logs?kind=secrets"));
  const badTail = await handler(request("GET", "/v1/logs?kind=deploy&tail=999999"));
  const good = await handler(request("GET", `/v1/logs?kind=deploy&release=${SHA_A}&tail=10`));

  assert.deepEqual([badRelease.status, badKind.status, badTail.status], [400, 400, 400]);
  assert.equal(good.status, 200);
  assert.deepEqual(operations.calls, [
    { name: "logs", args: [{ kind: "deploy", release: SHA_A, tail: 10 }] },
  ]);
});

test("the caller header is logged only when it looks like a Unix user name", () => {
  const withHeader = (value: string) =>
    callerOf(new Request("http://localhost/", { headers: { "x-obrador-caller": value } }));

  assert.equal(withHeader("agent"), "agent");
  assert.equal(withHeader("agent\u001b[31m forged log line"), "unknown");
  assert.equal(callerOf(new Request("http://localhost/")), "unknown");
});

test("no socket call changes the deploy mode", async () => {
  const operations = fakeOperations();
  const handler = createSocketHandler(operations);
  const body = JSON.stringify({ mode: "auto", deployMode: "auto", confirm: "yes" });

  for (const path of ["/v1/deploy", "/v1/rollback", "/v1/preview/restart", "/v1/db/reset-dev"]) {
    const response = await handler(request("POST", `${path}?mode=auto`, body));
    await response.text();
  }

  const changed = operations.calls.filter((call) => call.name === "setDeployMode");
  assert.deepEqual(changed, []);
});

test("an operation that fails becomes a 500 in the shape of every failure", async () => {
  const operations = fakeOperations();
  operations.status = async () => {
    throw new Error("the disk is gone");
  };
  const handler = createSocketHandler(operations);

  const response = await handler(request("GET", "/v1/status"));

  assert.equal(response.status, 500);
  assert.deepEqual(await response.json(), { ok: false, message: "Internal error." });
});
