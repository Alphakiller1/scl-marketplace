import assert from "node:assert/strict";
import { test } from "node:test";

import {
  buildCapperHandleMetadata,
  buildCapperProfileMetadata,
} from "@/lib/capper-profile-seo";
import type { CapperSummary } from "@/lib/mock";
import { RECAP_PERIOD_WINDOW } from "@/lib/recaps";

function stub(over: Partial<CapperSummary> = {}): CapperSummary {
  return {
    id: "1",
    name: "demo_capper",
    handle: "demo_capper",
    verified: true,
    topSport: "MLB",
    rank: 0,
    rankDelta: 0,
    record: { w: 1, l: 1, p: 0 },
    winPct: 50,
    units: 0.3,
    roi: 5,
    streak: 0,
    recentForm: [],
    trophies: [],
    settledPicks: 2,
    ...over,
  };
}

test("building profiles use building-record description language", () => {
  const meta = buildCapperProfileMetadata(stub({ rank: 0, settledPicks: 2 }));
  assert.match(String(meta.title), /demo_capper/i);
  assert.match(String(meta.title), /MLB Capper Record/);
  assert.match(String(meta.description), /building record/i);
  assert.doesNotMatch(String(meta.description), /best|guaranteed|locks/i);
});

test("ranked profiles use full record description without hype", () => {
  const meta = buildCapperProfileMetadata(
    stub({ rank: 3, settledPicks: 40, topSport: "NFL" }),
  );
  assert.match(String(meta.title), /NFL Capper Record/);
  assert.match(String(meta.description), /public capper record/i);
  assert.match(String(meta.description), /Sports Cappers Leaderboard/);
});

test("multi/unknown sport uses generic title template", () => {
  const meta = buildCapperProfileMetadata(
    stub({ rank: 1, settledPicks: 20, topSport: "MULTI" }),
  );
  assert.match(String(meta.title), /Record, Picks & Verified History/);
});

test("handle-only metadata preserves profile identity without profile hydration", () => {
  const meta = buildCapperHandleMetadata("@InevitablePicks");

  assert.match(String(meta.title), /@InevitablePicks/);
  assert.match(String(meta.description), /public capper profile/i);
  assert.match(
    String(meta.alternates?.canonical),
    /\/cappers\/InevitablePicks$/,
  );
});

test("a scoped profile link unfurls a card for that same scope", () => {
  const meta = buildCapperHandleMetadata("@InevitablePicks", "30d");
  const image = String(
    (meta.openGraph?.images as { url: string }[] | undefined)?.[0]?.url,
  );

  assert.match(String(meta.title), /Last 30 Days Record/);
  assert.match(image, /\/api\/og\/capper\/InevitablePicks\?window=30d$/);
  assert.match(
    String(meta.openGraph?.url),
    /\/cappers\/InevitablePicks\?window=30d$/,
  );
  // One canonical per profile: the scopes are the same page, pre-selected.
  assert.match(
    String(meta.alternates?.canonical),
    /\/cappers\/InevitablePicks$/,
  );
  assert.deepEqual(
    (meta.twitter as { images?: string[] } | undefined)?.images,
    [image],
  );
});

test("an unknown window is ignored rather than trusted", () => {
  for (const window of ["", "7", "forever", "1D", null, undefined]) {
    const meta = buildCapperHandleMetadata("@InevitablePicks", window);
    const image = String(
      (meta.openGraph?.images as { url: string }[] | undefined)?.[0]?.url,
    );
    assert.doesNotMatch(image, /window/, `"${window}" reached the card`);
    assert.doesNotMatch(String(meta.openGraph?.url), /window/);
    assert.match(String(meta.title), /^@InevitablePicks Record/);
  }
});

test("every recap period maps to a window the profile metadata accepts", () => {
  for (const window of Object.values(RECAP_PERIOD_WINDOW)) {
    const image = String(
      (
        buildCapperHandleMetadata("@demo", window).openGraph?.images as
          | { url: string }[]
          | undefined
      )?.[0]?.url,
    );
    assert.match(image, new RegExp(`\\?window=${window}$`), window);
  }
});
