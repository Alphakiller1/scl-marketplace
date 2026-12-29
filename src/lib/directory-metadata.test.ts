import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
const marketing = (route: string) =>
  readFileSync("src/app/(marketing)/" + route + "page.tsx", "utf8");
test("the home page already names the brand and skips the layout suffix", () => {
  assert.match(marketing(""), /title: \{ absolute: HOME_TITLE \}/);
});
test("each public directory declares its own unfiltered canonical", () => {
  for (const route of [
    "picks",
    "honors",
    "packages",
    "discover",
    "leaderboard",
  ]) {
    assert.ok(
      marketing(route + "/").includes(
        'alternates: { canonical: "/' + route + '" }',
      ),
      route,
    );
  }
});
