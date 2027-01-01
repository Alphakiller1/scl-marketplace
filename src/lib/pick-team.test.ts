import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { ODDS_BOARD_SPORTS } from "@/lib/game-picker";
import { leagueMarkSrc } from "@/lib/mark-manifest";
import { pickTeam } from "@/lib/pick-team";
import { resolveKnownTeam } from "@/lib/teams";

test("every pick-entry sport has a local league asset", () => {
  for (const { key } of ODDS_BOARD_SPORTS) {
    const src = leagueMarkSrc(key);
    assert.ok(src && existsSync(`public${src.split("?")[0]}`), key);
  }
});

test("pick-entry marks cover team sports without changing the grading identity", () => {
  for (const [sport, name, logo] of [
    ["NBA", "Boston Celtics", "nba/500/bos.png"],
    ["NHL", "Seattle Kraken", "nhl/500/sea.png"],
    ["NCAAB", "#8 Texas A&M–Corpus Christi Islanders", "ncaa/500/357.png"],
    ["NCAAF", "Ohio State Buckeyes", "ncaa/500/194.png"],
    ["WNBA", "Los Angeles Sparks", "wnba/500/la.png"],
    ["MLB", "Boston Red Sox", "mlb/500/bos.png"],
    ["NFL", "Baltimore Ravens", "nfl/bal.png"],
    ["CFL", "Toronto Argonauts", "tor-primary.svg"],
    ["SOCCER", "Arsenal", "soccer/500/359.png"],
  ] as const)
    assert.ok(pickTeam(name, sport).logoUrl?.endsWith(logo), name);
  assert.equal(pickTeam("Bulldogs", "NCAAB").logoUrl, undefined);
  assert.equal(pickTeam("Mystery City", "NBA").logoUrl, undefined);
  assert.match(
    pickTeam("Apprentice School Builders", "NCAAF").logoUrl ?? "",
    /espncdn\.com\/guid\//,
  );
  assert.equal(pickTeam("Andrew Fighting Tigers", "NCAAF").logoUrl, undefined);
  assert.equal(resolveKnownTeam("Boston Celtics", "NBA"), null);
});
