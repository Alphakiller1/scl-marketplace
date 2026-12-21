import assert from "node:assert/strict";
import test from "node:test";

import { expandedCatchUpRunAt } from "@/lib/manual-odds-population";
import {
  LATE_PROP_TOP_UP_SPORTS,
  latePropTopUpAt,
  MANUAL_PROP_ASK_INTERVAL_MINUTES,
  manualPropAskDue,
  PROPLESS_PROP_RETRY_HORIZON_HOURS,
  propTopUpDueAt,
  TOPUP_LAST_CALL_HOURS,
} from "@/lib/odds-event-buy-budget";
import type { OddsSelection } from "@/lib/odds-board";
import { addMissingEventBoardSelections } from "@/lib/odds-event-board-contract";
import { expandedBoardMarkets, propMarketLabel } from "@/lib/odds-verify";

// 2026-10-19 MNF: 8:15 PM ET kickoff.
const KICKOFF = "2026-10-20T00:15:00Z";
const kickoffMs = Date.parse(KICKOFF);
const windowStart = kickoffMs - TOPUP_LAST_CALL_HOURS * 3_600_000;

test("NFL, basketball, and NHL are opted into the late prop top-up", () => {
  assert.ok(LATE_PROP_TOP_UP_SPORTS.has("NFL"));
  assert.ok(LATE_PROP_TOP_UP_SPORTS.has("NBA"));
  assert.ok(LATE_PROP_TOP_UP_SPORTS.has("WNBA"));
  assert.ok(LATE_PROP_TOP_UP_SPORTS.has("NHL"));
  assert.ok(!LATE_PROP_TOP_UP_SPORTS.has("MLB"));
});

test("NHL prop catch-up runs before puck drop when the regular pass is later", () => {
  const lastRunAt = new Date("2026-11-09T21:55:00Z");
  const puckDrop = "2026-11-10T01:10:00Z";
  const dueAt = latePropTopUpAt([], lastRunAt.getTime(), puckDrop);
  assert.equal(dueAt, Date.parse("2026-11-09T22:10:00Z"));

  const catchUp = expandedCatchUpRunAt({
    uncovered: 1,
    lastRunAt,
    scheduledAt: new Date("2026-11-10T03:55:00Z"),
    notBefore: new Date(dueAt!),
    now: lastRunAt,
  });
  assert.equal(catchUp?.toISOString(), "2026-11-09T22:25:00.000Z");
});

test("the late basketball ask asks for the whole prop card", () => {
  // The route keeps every expanded key with a prop label: the eleven-key card
  // and each alternate, and none of the game ladders.
  const props = expandedBoardMarkets("NBA").filter(
    (key) => propMarketLabel(key) !== undefined,
  );
  assert.equal(props.length, 22);
  assert.ok(props.includes("player_points"));
  assert.ok(props.includes("player_points_assists_alternate"));
  assert.ok(!props.includes("alternate_spreads"));
  assert.ok(!props.includes("h2h_h1"));
});

test("late prop top-up waits for the last-call window", () => {
  const morning = Date.parse("2026-10-19T15:30:00Z");
  assert.equal(latePropTopUpAt([], morning, KICKOFF), windowStart);
});

test("late prop top-up is due once inside the window", () => {
  const inWindow = windowStart + 30 * 60_000;
  assert.equal(latePropTopUpAt([], inWindow, KICKOFF), inWindow);
  assert.equal(
    latePropTopUpAt([inWindow], inWindow + 60_000, KICKOFF),
    null,
    "already asked inside the window",
  );
});

test("an ask before the window does not count against it", () => {
  const inWindow = windowStart + 60_000;
  const earlier = windowStart - 60 * 60_000;
  assert.equal(latePropTopUpAt([earlier], inWindow, KICKOFF), inWindow);
});

test("no late prop top-up after kickoff or without a kickoff", () => {
  assert.equal(latePropTopUpAt([], kickoffMs + 1, KICKOFF), null);
  assert.equal(latePropTopUpAt([], windowStart, null), null);
});

function receptions(
  player: string,
  line: number,
  price: number,
): OddsSelection {
  const text = `${player} Over ${line}`;
  return {
    label: text,
    market: "Receptions",
    selection: text,
    side: "Over",
    line,
    player,
    oddsAmerican: price,
    book: "draftkings",
    bookPrices: { draftkings: price },
  };
}

test("a late prop ask adds the missing player without repricing the board", () => {
  const cached = [receptions("Terry McLaurin", 4.5, -120)];
  const fresh = [
    receptions("Terry McLaurin", 4.5, +105),
    receptions("Austin Ekeler", 2.5, -140),
  ];
  const rows = addMissingEventBoardSelections(cached, fresh);
  assert.equal(rows.length, 2);
  assert.equal(rows[0]!.oddsAmerican, -120);
  assert.equal(rows[1]!.player, "Austin Ekeler");
});

test("a prop-less NHL board is re-asked hourly on game day, not once", () => {
  const puckDrop = "2026-11-12T00:10:00Z";
  // 10:30 ET: the morning buy saved alt lines only and spent the allowance.
  const morning = Date.parse("2026-11-11T15:30:00Z");
  assert.equal(
    propTopUpDueAt("NHL", [], false, morning, puckDrop),
    morning,
    "due immediately, not at the 3h last-call window",
  );
  // One hour after an empty ask, it is due again.
  assert.equal(
    propTopUpDueAt("NHL", [morning], false, morning + 10 * 60_000, puckDrop),
    morning + 60 * 60_000,
  );
  // Once props are on the board it falls back to the single late ask.
  assert.equal(
    propTopUpDueAt("NHL", [morning], true, morning + 10 * 60_000, puckDrop),
    Date.parse(puckDrop) - TOPUP_LAST_CALL_HOURS * 3_600_000,
  );
});

test("prop-less hourly retry stays NHL-only and inside the game-day horizon", () => {
  const puckDrop = "2026-11-12T00:10:00Z";
  const morning = Date.parse("2026-11-11T15:30:00Z");
  const lastCall = Date.parse(puckDrop) - TOPUP_LAST_CALL_HOURS * 3_600_000;
  assert.equal(propTopUpDueAt("NBA", [], false, morning, puckDrop), lastCall);
  // Two days out: wait for the horizon, do not ask hourly.
  const early = Date.parse("2026-11-10T12:00:00Z");
  assert.equal(
    propTopUpDueAt("NHL", [], false, early, puckDrop),
    Date.parse(puckDrop) - PROPLESS_PROP_RETRY_HORIZON_HOURS * 3_600_000,
  );
  // After puck drop nothing is due.
  assert.equal(
    propTopUpDueAt("NHL", [], false, Date.parse(puckDrop) + 1, puckDrop),
    null,
  );
});

test("a manual expanded run asks for late props before the last-call window", () => {
  // Tobias Harris, 2026-12-21: 16:47 ET press, 20:10 ET tip.
  const tip = "2026-12-22T01:10:00Z";
  const pressed = Date.parse("2026-12-21T21:47:00Z");
  const auto = propTopUpDueAt("NBA", [], true, pressed, tip);
  assert.ok(auto != null && auto > pressed, "the automatic ask is not open");
  assert.equal(manualPropAskDue([], pressed, tip), true);
  // The early ask leaves the automatic last-call ask in place.
  assert.equal(propTopUpDueAt("NBA", [pressed], true, pressed, tip), auto);
});

test("a manual prop ask is spaced, same-day, and pregame only", () => {
  const tip = "2026-12-22T01:10:00Z";
  const pressed = Date.parse("2026-12-21T21:47:00Z");
  const spacing = MANUAL_PROP_ASK_INTERVAL_MINUTES * 60_000;
  assert.equal(manualPropAskDue([pressed], pressed + 60_000, tip), false);
  assert.equal(manualPropAskDue([pressed], pressed + spacing, tip), true);
  assert.equal(manualPropAskDue([], Date.parse(tip), tip), false);
  assert.equal(
    manualPropAskDue([], Date.parse(tip) - 24 * 3_600_000, tip),
    false,
  );
  assert.equal(manualPropAskDue([], pressed, null), false);
});
