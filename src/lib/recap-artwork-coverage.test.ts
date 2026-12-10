import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { SPORTS } from "@/lib/constants";
import { recapPhotoUrl } from "@/lib/recap-artwork";

test("canonically supported sports use available photo plates", () => {
  for (const sport of [
    "ALL",
    "CROSS_SPORTS",
    ...SPORTS.map(({ key }) => key),
  ]) {
    const asset = recapPhotoUrl(sport, true);
    assert(!asset.endsWith("/neutral.webp"), sport);
    assert(existsSync("public" + asset), asset);
  }
  const neutral = recapPhotoUrl("NBA", false);
  assert.equal(neutral, recapPhotoUrl("UNKNOWN", true));
  assert.equal(neutral, recapPhotoUrl("constructor", true));
  assert(existsSync("public" + neutral), neutral);
  assert.notEqual(recapPhotoUrl("NBA", true), recapPhotoUrl("NFL", true));
  assert.notEqual(recapPhotoUrl("NFL", true), recapPhotoUrl("ALL", true));
});
