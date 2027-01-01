import assert from "node:assert/strict";
import test from "node:test";

import {
  RANK_CARD_MIN_PICKS,
  RANK_CARD_TOP_N,
  findPlacement,
  isPublishablePlacement,
  matchesHandle,
  placementFieldArc,
  placementFieldShare,
  placementId,
  placementRankLabel,
  placementScopeLabel,
  sortPlacements,
  type RankPlacement,
} from "@/lib/rank-card";

function placement(over: Partial<RankPlacement> = {}): RankPlacement {
  return {
    category: "roi",
    window: "all",
    sport: "ALL",
    rank: 7,
    pool: 112,
    value: 22.4,
    settled: 48,
    record: { w: 30, l: 17, p: 1 },
    units: 18.5,
    roi: 22.4,
    winPct: 63.8,
    ...over,
  };
}

test("a placement is publishable only inside the top N and above the floor", () => {
  assert.ok(isPublishablePlacement(placement()));
  assert.ok(isPublishablePlacement(placement({ rank: RANK_CARD_TOP_N })));
  assert.ok(!isPublishablePlacement(placement({ rank: RANK_CARD_TOP_N + 1 })));
  // rank 0 is the board's "building a record" — never a place.
  assert.ok(!isPublishablePlacement(placement({ rank: 0 })));
  assert.ok(
    isPublishablePlacement(placement({ settled: RANK_CARD_MIN_PICKS })),
  );
  assert.ok(
    !isPublishablePlacement(placement({ settled: RANK_CARD_MIN_PICKS - 1 })),
  );
});

test("the sample floor is what stops a two-pick capper publishing #1", () => {
  // The public board defaults to minPicks 0, so this case is reachable.
  assert.ok(!isPublishablePlacement({ rank: 1, settled: 2 }));
});

test("the best standing sorts first", () => {
  const sorted = sortPlacements([
    placement({ rank: 12, category: "units" }),
    placement({ rank: 3, category: "roi" }),
    placement({ rank: 8, category: "winPct" }),
  ]);
  assert.deepEqual(
    sorted.map((p) => p.rank),
    [3, 8, 12],
  );
});

test("at equal rank the cross-sport board beats one sport, then the longer window", () => {
  const sorted = sortPlacements([
    placement({ rank: 5, sport: "NBA", window: "all" }),
    placement({ rank: 5, sport: "ALL", window: "7d" }),
    placement({ rank: 5, sport: "ALL", window: "all" }),
  ]);
  assert.deepEqual(
    sorted.map((p) => `${p.sport}/${p.window}`),
    ["ALL/all", "ALL/7d", "NBA/all"],
  );
});

test("placement ids round-trip and a stale id resolves to nothing", () => {
  const p = placement({ category: "units", window: "30d", sport: "NBA" });
  assert.equal(placementId(p), "units:30d:NBA");
  assert.equal(findPlacement([p], "units:30d:NBA"), p);
  assert.equal(findPlacement([p], "roi:30d:NBA"), undefined);
  assert.equal(findPlacement([p], undefined), undefined);
});

test("the labels carry the pool and the scope, so a rank cannot read as bigger than it is", () => {
  assert.equal(placementRankLabel(placement()), "#7 of 112");
  assert.equal(
    placementScopeLabel(placement({ window: "30d" })),
    "ROI \u00b7 Past 30 Days",
  );
  // A per-sport standing names the sport; the cross-sport one does not.
  assert.equal(
    placementScopeLabel(placement({ window: "30d", sport: "NBA" })),
    "ROI \u00b7 NBA \u00b7 Past 30 Days",
  );
});

test("a capper is found on a board row by handle, never by id", () => {
  // Board rows come from `prisma.capperProfile`, so `id` is the CapperProfile
  // id while the recap pipeline holds a User id. Matching on ids silently
  // found nobody and left the rank card greyed out for every capper; this
  // asserts the join key is the handle, which both sides really share.
  const row = {
    id: "capper-profile-cuid",
    name: "chase-analytics",
    handle: "chase-analytics",
  };
  assert.ok(matchesHandle(row, "chase-analytics"));
  assert.ok(!matchesHandle(row, "capper-profile-cuid"));
  assert.ok(!matchesHandle(row, "user-cuid"));
});

test("handle matching ignores a leading @ and letter case on either side", () => {
  assert.ok(matchesHandle({ handle: "@Chase-Analytics" }, "chase-analytics"));
  assert.ok(matchesHandle({ handle: "chase-analytics" }, "@CHASE-ANALYTICS"));
  // An absent handle on either side is never a match - not a match with "".
  assert.ok(!matchesHandle({ handle: null }, "chase-analytics"));
  assert.ok(!matchesHandle({ handle: "" }, ""));
  assert.ok(!matchesHandle({ handle: "chase-analytics" }, ""));
  assert.ok(!matchesHandle({ handle: "chase-analytics" }, undefined));
});

test("a board row only matches its own capper", () => {
  const board = [
    { id: "p1", handle: "alpha" },
    { id: "p2", handle: "chase-analytics" },
    { id: "p3", handle: "omega" },
  ];
  assert.equal(
    board.findIndex((c) => matchesHandle(c, "@chase-analytics")),
    1,
  );
  assert.equal(
    board.findIndex((c) => matchesHandle(c, "nobody")),
    -1,
  );
});

test("the field share rounds against the capper and hides a field too small to describe", () => {
  // Rounded UP: #7 of 112 is 6.25%, and the card says 7%, never 6%.
  assert.equal(placementFieldShare(placement({ rank: 7, pool: 112 })), 7);
  assert.equal(placementFieldShare(placement({ rank: 1, pool: 43 })), 3);
  assert.equal(placementFieldShare(placement({ rank: 20, pool: 240 })), 9);
  // Never "top 0%" - the leader of any field is still one of its members.
  assert.equal(placementFieldShare(placement({ rank: 1, pool: 1000 })), 1);
  // "Top 50% of six" is noise dressed as evidence, so nothing is printed.
  assert.equal(placementFieldShare(placement({ rank: 3, pool: 6 })), null);
  assert.equal(placementFieldShare(placement({ rank: 2, pool: 11 })), 19);
});

test("the dial arc closes only for a leader and never overflows", () => {
  // #1 beats the whole field, so the ring closes.
  assert.equal(placementFieldArc(placement({ rank: 1, pool: 43 })), 1);
  // A rank deep in a big field must visibly NOT close it.
  assert.ok(placementFieldArc(placement({ rank: 20, pool: 240 })) < 1);
  assert.equal(placementFieldArc(placement({ rank: 3, pool: 6 })), 4 / 6);
  // Last place still shows a sliver, and nothing ever leaves 0..1.
  assert.equal(placementFieldArc(placement({ rank: 6, pool: 6 })), 1 / 6);
  for (const p of [
    placement({ rank: 0, pool: 0 }),
    placement({ rank: 0, pool: 50 }),
    placement({ rank: 80, pool: 50 }),
  ]) {
    const arc = placementFieldArc(p);
    assert.ok(arc >= 0 && arc <= 1, String(arc));
  }
});
