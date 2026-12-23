import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  isTimeoutError,
  verifyDeepHealth,
  verifyPageMarker,
  verifyPublicHealth,
  withTimeoutRetry,
} from "./verify-production-release.mjs";

const release = "a".repeat(40);

test("production builds stop when Prisma migrations fail", () => {
  const migrationScript = readFileSync(
    new URL("./migrate-on-production-only.mjs", import.meta.url),
    "utf8",
  );

  assert.match(
    migrationScript,
    /if \(result\.status !== 0\) \{[\s\S]*?process\.exit\(1\);\s*\}/,
  );
});

test("public health requires a reachable provider and concurrency-safe pool", () => {
  const healthy = {
    status: "ok",
    release,
    database: "reachable",
    schema: { campaignQueue: true },
    databasePool: { pooled: true, connectionLimit: 5 },
    odds: { configured: true, reachable: true },
  };
  assert.doesNotThrow(() => verifyPublicHealth(healthy, release));
  assert.throws(
    () =>
      verifyPublicHealth(
        {
          ...healthy,
          databasePool: { pooled: true, connectionLimit: 1 },
        },
        release,
      ),
    /Fluid Compute safe/,
  );
  assert.throws(
    () =>
      verifyPublicHealth(
        { ...healthy, schema: { campaignQueue: false } },
        release,
      ),
    /campaign queue schema is not ready/,
  );
});

test("deep health rejects a 200-shaped payload with failed data checks", () => {
  const healthy = {
    status: "ok",
    release,
    checks: { databaseSchema: true, picksData: true },
    counts: {
      publicCappers: 1,
      publicPicks: 1,
      publicPackages: 1,
      selectableOddsBoardEvents: 1,
    },
    legacy: { errors: [] },
  };
  assert.doesNotThrow(() => verifyDeepHealth(healthy, release));
  assert.throws(
    () =>
      verifyDeepHealth(
        { ...healthy, checks: { ...healthy.checks, picksData: false } },
        release,
      ),
    /picksData/,
  );
  assert.throws(
    () =>
      verifyDeepHealth(
        {
          ...healthy,
          counts: { ...healthy.counts, selectableOddsBoardEvents: 0 },
        },
        release,
      ),
    /no selectable Today\/Tomorrow events/,
  );
});

test("page verification rejects silent HTTP 200 fallback content", () => {
  assert.doesNotThrow(() =>
    verifyPageMarker(
      '<main data-scl-verification="picks" data-data-status="ok" data-pick-count="24">',
      "picks",
      "data-pick-count",
    ),
  );
  assert.throws(
    () =>
      verifyPageMarker(
        '<main data-scl-verification="picks" data-data-status="degraded" data-pick-count="0">',
        "picks",
        "data-pick-count",
      ),
    /degraded/,
  );
  assert.doesNotThrow(() =>
    verifyPageMarker(
      '<section data-scl-verification="home-honors" data-data-status="ok" data-honor-count="0">',
      "home-honors",
      "data-honor-count",
      { allowEmpty: true },
    ),
  );
  assert.throws(
    () =>
      verifyPageMarker(
        '<section data-scl-verification="home-honors" data-data-status="ok" data-honor-count="0">',
        "home-honors",
        "data-honor-count",
      ),
    /empty data set/,
  );
});

test("a request that never answered is retried; one that answered wrongly is not", async () => {
  // Both shapes a timed-out fetch arrives as.
  const timeoutError = Object.assign(new Error("signal timed out"), {
    name: "TimeoutError",
  });
  const abortedError = Object.assign(
    new Error("The operation was aborted due to timeout"),
    { name: "AbortError" },
  );
  assert.equal(isTimeoutError(timeoutError), true);
  assert.equal(isTimeoutError(abortedError), true);
  // A cancelled request is not a timeout, and neither is a real answer.
  assert.equal(
    isTimeoutError(
      Object.assign(new Error("cancelled"), { name: "AbortError" }),
    ),
    false,
  );
  assert.equal(isTimeoutError(new Error("/picks returned HTTP 500")), false);

  let calls = 0;
  const recovered = await withTimeoutRetry(
    async () => {
      calls += 1;
      if (calls < 3) throw abortedError;
      return "body";
    },
    { attempts: 3, delayMs: 0 },
  );
  assert.equal(recovered, "body");
  assert.equal(calls, 3);

  // A degraded page is evidence: it fails on the first answer, unretried.
  let httpCalls = 0;
  await assert.rejects(
    withTimeoutRetry(
      async () => {
        httpCalls += 1;
        throw new Error("/packages returned HTTP 500");
      },
      { attempts: 3, delayMs: 0 },
    ),
    /HTTP 500/,
  );
  assert.equal(httpCalls, 1);

  // A route that never recovers still fails the release.
  let exhausted = 0;
  await assert.rejects(
    withTimeoutRetry(
      async () => {
        exhausted += 1;
        throw timeoutError;
      },
      { attempts: 3, delayMs: 0 },
    ),
    /signal timed out/,
  );
  assert.equal(exhausted, 3);
});
