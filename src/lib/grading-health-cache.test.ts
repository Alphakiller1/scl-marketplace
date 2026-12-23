import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

/**
 * Guards the fix for `/picks` serving in ~2.3s while every sibling public
 * route served in under 0.4s.
 *
 * The page renders dynamically (it reads `searchParams`), so its
 * `revalidate = 60` never applied and it ships `no-store`. Two of its three
 * reads had no cache of their own, so every visitor paid for all of them in
 * sequence — `getGradingHealth` alone was six round trips to read one boolean.
 * The database was never the problem: the heaviest statement behind the page
 * executes in under 2ms.
 *
 * These assertions read source on purpose. The caching lives in Next's
 * `unstable_cache`, which a unit test cannot exercise, so what is pinned here
 * is the *wiring* — the part a well-meaning refactor would quietly undo.
 *
 * This file is named to match CI's `src/lib/grading*.test.ts` glob. CI does not
 * run the full `npm test`, so a guard outside those globs would never gate a PR.
 */

const health = readFileSync("src/lib/grading-health.ts", "utf8");
const plays = readFileSync("src/lib/queries/plays.ts", "utf8");
const picksPage = readFileSync("src/app/(marketing)/picks/page.tsx", "utf8");
const healthDeep = readFileSync("src/app/api/health/deep/route.ts", "utf8");

test("the public grading-health boolean is cached, not recomputed per request", () => {
  assert.match(health, /cachedQuery\(/);
  assert.match(health, /\["grading-health-public-v1"\]/);
  assert.match(health, /revalidate: 60/);
  // Tagged `leaderboard` so the grade cron's existing
  // revalidateTag("leaderboard") refreshes it the moment a grade changes.
  assert.match(health, /tags: \["leaderboard", "grading-health"\]/);
  assert.match(health, /getCachedGradingHealth\(\)/);
});

test("getGradingHealthReport stays uncached for admin diagnostics and the cron", () => {
  // The report must keep reading live state. Only the public boolean is cached,
  // so the cache wrapper has to sit below the report, never around it.
  const reportDecl = /export async function getGradingHealthReport\(/;
  assert.match(health, reportDecl);
  const beforeReport = health.slice(0, health.search(reportDecl));
  assert.doesNotMatch(
    beforeReport,
    /cachedQuery\(\s*getGradingHealthReport/,
    "the report itself must not be wrapped in a cache",
  );
});

test("a failed health read is not cached", () => {
  // The try/catch belongs OUTSIDE the cache: a loader that throws caches
  // nothing, so a transient outage degrades one request instead of pinning
  // "GRADING DELAYED" onto every public receipt for the next minute.
  const publicFn = health.slice(
    health.search(/export async function getGradingHealth\(/),
  );
  assert.match(publicFn, /try \{\s*return await getCachedGradingHealth\(\)/);
});

test("the picks page reads the cached feed, and the health probe does not", () => {
  assert.match(picksPage, /getCachedPublicRecentPickRows\(24, filters, now\)/);
  assert.doesNotMatch(
    picksPage,
    /\bgetPublicRecentPickRows\b/,
    "the page must not fall back to the uncached read",
  );
  // A cached liveness check reports healthy straight through an outage.
  assert.match(healthDeep, /getPublicRecentPickRows\(1\)/);
  assert.doesNotMatch(healthDeep, /getCachedPublicRecentPickRows/);
});

test("the feed cache buckets `now`, or its key churns and caches nothing", () => {
  // Passing the raw clock mints a fresh key per request. The bucket has to
  // match the 60s revalidate, or the cache is decorative.
  assert.match(plays, /Math\.floor\(now\.getTime\(\) \/ 60_000\) \* 60_000/);
  assert.match(plays, /JSON\.stringify\(\{ take, filters, nowMs \}\)/);
  assert.match(plays, /\["public-recent-pick-rows-v1"\]/);
  assert.match(plays, /tags: \["leaderboard", "public-picks"\]/);
});

test("a degraded feed read is not cached either", () => {
  assert.match(
    plays,
    /if \(result\.failed\) throw new Error\("public picks feed unavailable"\)/,
  );
});

test("machine callers invalidate commerce in the background, people immediately", () => {
  const commerce = readFileSync("src/lib/revalidate-commerce.ts", "utf8");
  const whopCron = readFileSync("src/app/api/cron/whop-sync/route.ts", "utf8");
  const whopHook = readFileSync("src/app/api/webhooks/whop/route.ts", "utf8");
  const storeAction = readFileSync("src/lib/actions/store.action.ts", "utf8");

  // Both paths must stay available: "max" marks the shared `leaderboard` tag
  // stale, `{ expire: 0 }` forces the next request to block on a full rebuild.
  assert.match(commerce, /revalidateTag\("leaderboard", "max"\)/);
  assert.match(commerce, /revalidateTag\("leaderboard", \{ expire: 0 \}\)/);

  // The five-minute cron and the webhook must not hand a public visitor a
  // blocking board rebuild — nothing is waiting to read its own write there.
  assert.match(whopCron, /freshness: "background"/);
  assert.match(whopHook, /freshness: "background"/);

  // A capper editing their own storefront still gets read-your-writes.
  assert.doesNotMatch(storeAction, /freshness: "background"/);
});
