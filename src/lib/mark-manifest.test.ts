import assert from "node:assert/strict";
import test from "node:test";

import {
  bookMarkSrc,
  leagueMarkSrc,
  normalizeLeagueKey,
  teamMarkSrc,
} from "@/lib/mark-manifest";

test("leagueMarkSrc returns self-hosted marks for major leagues", () => {
  assert.equal(leagueMarkSrc("MLB"), "/marks/leagues/mlb.png?v=7");
  assert.equal(leagueMarkSrc("nba"), "/marks/leagues/nba.png?v=7");
  assert.equal(leagueMarkSrc("NFL"), "/marks/leagues/nfl.png?v=7");
  assert.equal(leagueMarkSrc("NCAAF"), "/marks/leagues/ncaaf.png?v=7");
  assert.equal(leagueMarkSrc(""), undefined);
  assert.equal(leagueMarkSrc("Quidditch"), undefined);
});

test("only sports with no real league logo fall back to a drawn icon", () => {
  // These four keep an SVG sport icon on purpose: BOXING and TENNIS are not
  // leagues, and ESPN's CDN carries no CFL or NASCAR mark.
  assert.equal(leagueMarkSrc("BOXING"), "/marks/leagues/boxing.svg?v=7");
  assert.equal(leagueMarkSrc("TENNIS"), "/marks/leagues/tennis.svg?v=7");
  assert.equal(leagueMarkSrc("CFL"), "/marks/leagues/cfl.svg?v=7");
  assert.equal(leagueMarkSrc("NASCAR"), "/marks/leagues/nascar.svg?v=7");
  // Everything the sync script can fetch must be the real logo.
  for (const key of ["NFL", "NBA", "MLB", "NHL", "WNBA", "UFL", "PGA"]) {
    assert.match(leagueMarkSrc(key) ?? "", /\.png\?v=/, `${key} is not a PNG`);
  }
});

test("normalizeLeagueKey maps aliases to canonical keys", () => {
  assert.equal(normalizeLeagueKey("Major League Baseball"), "MLB");
  assert.equal(normalizeLeagueKey("UFC"), "MMA");
  assert.equal(normalizeLeagueKey("college football"), "NCAAF");
  assert.equal(normalizeLeagueKey("MLS"), "SOCCER");
});

test("teamMarkSrc returns undefined when manifest has no entry", () => {
  assert.equal(teamMarkSrc("MLB", "LAD"), undefined);
  assert.equal(teamMarkSrc("MLB", ""), undefined);
});

test("bookMarkSrc returns versioned PNG paths for curated sportsbooks", () => {
  assert.equal(bookMarkSrc("draftkings"), "/marks/books/draftkings.png?v=2");
  assert.equal(bookMarkSrc("fanduel"), "/marks/books/fanduel.png?v=2");
  assert.equal(bookMarkSrc(""), undefined);
  assert.equal(bookMarkSrc("unknown"), undefined);
});
