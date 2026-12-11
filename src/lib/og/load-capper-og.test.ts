import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("OG cards target one handle and do not scan the leaderboard", () => {
  const source = readFileSync("src/lib/og/load-capper-og.ts", "utf8");
  assert.match(source, /getPublicCapperByHandle/);
  assert.doesNotMatch(source, /getLeaderboardResult/);
});

test("a scoped card reads one scope's stats and that scope's chart", () => {
  const source = readFileSync("src/lib/og/load-capper-og.ts", "utf8");
  // Both halves of the card must come from the same key, or the sparkline
  // would end on units the metric row never reports.
  assert.match(source, /data\.windowStats\[scope\]/);
  assert.match(source, /data\.chartSeries\?\.\[scope\]/);
  // Only a recognised scope may reach the query: anything else is all-time.
  assert.match(source, /isProfilePerfWindow\(window\)/);
});
