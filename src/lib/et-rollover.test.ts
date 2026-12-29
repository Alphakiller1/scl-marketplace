import assert from "node:assert/strict";
import test from "node:test";
import { leaderboardWindowStart } from "./leaderboard";
import {
  getYtdLegacyBaseline,
  carriedResultsFromLegacyRows,
} from "./legacy-all-time";
import { buildProfileChartSeries } from "./profile-chart-window";
import { buildProfileWindowStats } from "./profile-performance-windows";
import { computeCapperActivity } from "./capper-activity";
import { adminRecapRangeLabel } from "./admin-recaps";
import { computeHonors, type HonorPosition } from "./honors";

const before = new Date("2027-01-01T04:59:59.999Z");
const after = new Date("2027-01-01T05:00:00.000Z");
const capturedAt = new Date("2026-07-29T12:00:00Z");
const legacy = {
  scope: "CURRENT_YEAR" as const,
  sport: "ALL",
  wins: 1,
  losses: 1,
  pushes: 0,
  unitsRisked: 2,
  unitsNet: 1,
  capturedAt,
};

test("calendar boards turn at ET midnight even during daylight saving time", () => {
  for (const [now, year, month] of [
    [before, "2026-01-01T05:00:00Z", "2026-12-01T05:00:00Z"],
    [after, "2027-01-01T05:00:00Z", "2027-01-01T05:00:00Z"],
    [
      new Date("2027-07-01T03:59:59Z"),
      "2027-01-01T05:00:00Z",
      "2027-06-01T04:00:00Z",
    ],
    [
      new Date("2027-07-01T04:00:00Z"),
      "2027-01-01T05:00:00Z",
      "2027-07-01T04:00:00Z",
    ],
  ] as const) {
    assert.deepEqual(leaderboardWindowStart("year", now), new Date(year));
    assert.deepEqual(leaderboardWindowStart("month", now), new Date(month));
  }
});
test("December activity stays in December", () => {
  assert.equal(computeCapperActivity([before], after).month, 0);
  assert.equal(computeCapperActivity([before], before).month, 1);
});
test("the snapshot is a dated YTD carry, never a perpetual opening balance", () => {
  const carry = getYtdLegacyBaseline([legacy], before);
  assert.equal(carry?.units, 1);
  assert.equal(
    carriedResultsFromLegacyRows([legacy, { ...legacy, scope: "PRE_IMPORT" }]),
    2,
  );
  const sport = { ...legacy, sport: "NFL" };
  const mixed = [
    legacy,
    sport,
    { ...legacy, scope: "PRE_IMPORT" as const },
    { ...legacy, capturedAt: new Date("2025-01-10T12:00Z") },
  ];
  assert.deepEqual(getYtdLegacyBaseline(mixed, before, "NFL"), carry);
  assert.deepEqual(getYtdLegacyBaseline(mixed, before), carry);
  assert.equal(getYtdLegacyBaseline(mixed, after, "NFL"), null);
  const expired = getYtdLegacyBaseline([legacy], after);
  assert.equal(expired, null);
  assert.equal(
    getYtdLegacyBaseline([{ ...legacy, capturedAt: null }], before),
    null,
  );
  const positions = [
    {
      sport: "NFL",
      createdAt: before,
      slateAt: before,
      units: 1,
      profitUnits: 1,
      outcome: "WIN" as const,
    },
  ];
  const stats = buildProfileWindowStats({
    positions,
    now: after,
    ytdBaseline: expired,
    allTimeBaseline: carry,
    legacySnapshotAt: capturedAt,
  });
  assert.equal(stats.ytd.graded, 0);
  assert.equal(stats.ytd.carriesLegacy, false);
  assert.deepEqual(stats.ytd.bySport, []);
  assert.equal(stats.all.graded, 3);
  assert.deepEqual(
    buildProfileChartSeries(positions, after, 120, {
      ytdUnits: getYtdLegacyBaseline([legacy], after)?.units,
      legacySnapshotAt: capturedAt,
    }).ytd.points,
    [],
  );
});
test("zero net is still a snapshot, so the chart excludes imported receipts", () => {
  const series = buildProfileChartSeries(
    [{ createdAt: capturedAt, profitUnits: 2, outcome: "WIN" }],
    before,
    120,
    { legacySnapshotAt: capturedAt, ytdUnits: 0 },
  );
  assert.equal(series.ytd.gradedCount, 0);
});
test("the first calendar recap never ends in the preceding period", () => {
  assert.equal(adminRecapRangeLabel("year", after), "JAN 1, 2027");
  assert.equal(adminRecapRangeLabel("month", after), "JAN 1, 2027");
});
test("annual honors turn at midnight, include the residual once and break ties by handle", () => {
  const cappers = ["b", "a", "c"].map((id) => ({ id, handle: id, name: id }));
  const positions: HonorPosition[] = cappers.flatMap(({ id }) =>
    Array.from({ length: 249 }, () => ({
      capperId: id,
      sport: "NFL",
      at: before,
      units: 1,
      profitUnits: id === "c" ? 10 : 1,
      outcome: "WIN" as const,
    })),
  );
  positions.push({ ...positions[0]!, at: after, profitUnits: 100 });
  const rows = ["a", "b"].map((capperId) => ({
    ...legacy,
    scope: "PRE_IMPORT" as const,
    capperId,
    losses: 0,
    unitsRisked: 1,
  }));
  const annual = (now: Date) =>
    computeHonors({ cappers, positions, legacy: rows, now }).filter(
      (a) => a.period === "annual" && a.periodKey === "2026",
    );
  assert.equal(annual(before).length, 0);
  assert.deepEqual(
    annual(after).map((a) => [
      a.metric,
      a.winner.id,
      a.winner.settled,
      a.winner.units,
    ]),
    [
      ["units", "a", 250, 250],
      ["roi", "a", 250, 250],
    ],
  );
});
