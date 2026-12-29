import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";

import test from "node:test";

import {
  espnLeagueLogoUrl,
  getLeagueIdentity,
  leagueMarkInitials,
} from "@/lib/leagues";
import { SPORTS } from "@/lib/constants";
import { LEAGUE_SVG_MARKS } from "@/lib/mark-manifest";

test("getLeagueIdentity prefers self-hosted league marks", () => {
  const mlb = getLeagueIdentity("MLB");

  assert.equal(mlb.name, "MLB");

  assert.equal(mlb.logoUrl, "/marks/leagues/mlb.png?v=7");

  const wnba = getLeagueIdentity("wnba");

  assert.equal(wnba.key, "WNBA");

  assert.equal(wnba.logoUrl, "/marks/leagues/wnba.png?v=7");
});

test("espnLeagueLogoUrl covers major leagues", () => {
  assert.equal(
    espnLeagueLogoUrl("MLB"),
    "https://a.espncdn.com/i/teamlogos/leagues/500/mlb.png",
  );
  assert.equal(
    espnLeagueLogoUrl("SOCCER"),
    "https://a.espncdn.com/i/teamlogos/leagues/500/mls.png",
  );
});

test("getLeagueIdentity falls back without crashing", () => {
  const unknown = getLeagueIdentity("Quidditch");

  assert.equal(unknown.name, "Quidditch");

  assert.equal(unknown.logoUrl, undefined);

  assert.ok(leagueMarkInitials(unknown).length >= 1);
});

test("every sport resolves to a mark file that exists on disk", () => {
  const root = join(process.cwd(), "public");
  for (const sport of SPORTS) {
    const url = getLeagueIdentity(sport.key).logoUrl;
    assert.ok(url, `${sport.key} has no league mark`);
    // Strip the ?v= cache-busting suffix to get the served path.
    const file = join(root, url.split("?")[0] ?? "");
    assert.ok(
      existsSync(file),
      `${sport.key} points at a missing file: ${url}`,
    );
  }
});

test("a league with a real logo uses it, not a drawn sport icon", () => {
  // The four without one are not leagues (BOXING, TENNIS) or have a logo ESPN
  // does not serve (CFL, NASCAR). Everything else must be the real PNG mark.
  assert.deepEqual([...LEAGUE_SVG_MARKS].sort(), [
    "BOXING",
    "CFL",
    "NASCAR",
    "TENNIS",
  ]);
  for (const sport of SPORTS) {
    if (LEAGUE_SVG_MARKS.has(sport.key)) continue;
    const url = getLeagueIdentity(sport.key).logoUrl ?? "";
    assert.match(
      url,
      /\.png\?v=/,
      `${sport.key} should render the real league logo, got ${url}`,
    );
  }
});

test("NCAA sports share the NCAA mark on both the local and remote path", () => {
  for (const key of ["NCAAF", "NCAAB"]) {
    assert.equal(
      getLeagueIdentity(key).logoUrl,
      `/marks/leagues/${key.toLowerCase()}.png?v=7`,
    );
    assert.equal(
      espnLeagueLogoUrl(key),
      "https://a.espncdn.com/i/espn/misc_logos/500/ncaa.png",
    );
  }
});
