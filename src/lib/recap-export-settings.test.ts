import assert from "node:assert/strict";
import test from "node:test";
import {
  readRecapSettings,
  recapExportName,
} from "@/lib/recap-export-settings";
import { defaultRecapOptions, recapRange } from "@/lib/recaps";

test("saved settings preserve graphic options while relative dates roll forward", () => {
  const settings = defaultRecapOptions("2026-12-09");
  settings.sport = "NBA";
  settings.format = "story";
  settings.period = "7";
  settings.visible.roi = false;
  const restored = readRecapSettings(JSON.stringify(settings), "2026-12-09");
  assert.deepEqual(restored, settings);
  assert(restored);
  const [start, end] = recapRange(restored, "2026-12-16");
  assert.equal(
    recapExportName("@My Capper", restored, { start, end }),
    "scl-my-capper-nba-performance-2026-12-09-to-2026-12-15-story.png",
  );
});

test("fixed calendar settings stay on the selected month", () => {
  const options = {
    ...defaultRecapOptions("2026-12-09"),
    kind: "calendar" as const,
    month: "2026-11",
  };
  const restored = readRecapSettings(JSON.stringify(options), "2026-12-09");
  assert(restored);
  const [start, end] = recapRange(restored, "2027-01-01");
  assert.deepEqual([start, end], ["2026-11-01", "2026-11-30"]);
  assert.equal(
    recapExportName("sample", restored, { start, end }),
    "scl-sample-all-calendar-2026-11-portrait.png",
  );
});

test("only active dates can invalidate saved settings", () => {
  const today = "2026-12-09";
  const options = { ...defaultRecapOptions(today), month: "", from: "" };
  assert.deepEqual(
    readRecapSettings(JSON.stringify(options), today),
    defaultRecapOptions(today),
  );
  assert.equal(
    readRecapSettings(JSON.stringify({ ...options, period: "custom" }), today),
    null,
  );
  assert.equal(
    readRecapSettings(JSON.stringify({ ...options, kind: "calendar" }), today),
    null,
  );
});

test("invalid stored settings are ignored", () => {
  assert.equal(readRecapSettings(null, "2026-12-09"), null);
  assert.equal(readRecapSettings("{", "2026-12-09"), null);
  const settings = defaultRecapOptions("2026-12-09");
  assert.equal(
    readRecapSettings(
      JSON.stringify({ ...settings, format: "gif" }),
      "2026-12-09",
    ),
    null,
  );
  assert.equal(
    readRecapSettings(
      JSON.stringify({ ...settings, visible: {} }),
      "2026-12-09",
    ),
    null,
  );
});

test("a setting saved before the date toggle was removed still restores", () => {
  const today = "2026-12-09";
  const saved = defaultRecapOptions(today);
  const legacy = JSON.stringify({
    ...saved,
    visible: { ...saved.visible, date: false },
  });

  // The dead key is dropped, not honoured and not treated as corruption:
  // the date is compulsory now, and losing a capper's saved sport, format
  // and period over it would be a worse answer than ignoring it.
  const restored = readRecapSettings(legacy, today);
  assert.deepEqual(restored, saved);
  assert.equal(
    (restored?.visible as Record<string, unknown> | undefined)?.date,
    undefined,
  );
});

test("a pick log restores its count, its dates and a name of its own", () => {
  const settings = {
    ...defaultRecapOptions("2026-12-09"),
    kind: "picks" as const,
    period: "custom" as const,
    from: "2026-11-02",
    to: "2026-11-30",
    format: "square" as const,
    picks: 8,
  };
  const restored = readRecapSettings(JSON.stringify(settings), "2026-12-09");
  // A pick log carries custom dates the same way a performance card does;
  // only the month calendar has no period of its own.
  assert.deepEqual(restored, settings);
  assert(restored);
  const [start, end] = recapRange(restored, "2026-12-09");
  assert.equal(
    recapExportName("@my capper", restored, { start, end }),
    "scl-my-capper-all-picks-2026-11-02-to-2026-11-30-square.png",
  );
});
test("settings saved before the pick log existed still restore", () => {
  // The count is defaulted rather than required, so an older payload is
  // not thrown away for missing a key it could not have written.
  const older = { ...defaultRecapOptions("2026-12-09") } as Partial<
    ReturnType<typeof defaultRecapOptions>
  >;
  delete older.picks;
  const restored = readRecapSettings(JSON.stringify(older), "2026-12-09");
  assert.equal(restored?.picks, 6);
  assert.equal(restored?.kind, "performance");
  // A count outside the range is a corrupt payload, not something to clamp.
  for (const picks of [0, 2, 99, 1.5])
    assert.equal(
      readRecapSettings(
        JSON.stringify({ ...defaultRecapOptions("2026-12-09"), picks }),
        "2026-12-09",
      ),
      null,
    );
});

test("a calendar restores its span, and an older one still restores as a month", () => {
  const span = {
    ...defaultRecapOptions("2026-12-09"),
    kind: "calendar" as const,
    calendarSpan: "custom" as const,
    from: "2026-11-02",
    to: "2026-11-29",
  };
  assert.deepEqual(
    readRecapSettings(JSON.stringify(span), "2026-12-09"),
    span,
    "a calendar carries custom dates through calendarSpan, not period",
  );
  // A calendar saved before spans existed covered a month. The field is
  // defaulted rather than required, so it must still restore as one
  // instead of silently becoming a rolling grid.
  const older = {
    ...defaultRecapOptions("2026-12-09"),
    kind: "calendar" as const,
    month: "2026-10",
  } as Partial<ReturnType<typeof defaultRecapOptions>>;
  delete older.calendarSpan;
  const restored = readRecapSettings(JSON.stringify(older), "2026-12-09");
  assert.equal(restored?.calendarSpan, "month");
  assert.equal(restored?.month, "2026-10");
  assert.deepEqual(recapRange(restored!, "2026-12-09"), [
    "2026-10-01",
    "2026-10-31",
  ]);
  // The filename follows the days covered, not the month picker's leftover.
  assert.equal(
    recapExportName("@my capper", span, { start: span.from, end: span.to }),
    "scl-my-capper-all-calendar-2026-11-02-to-2026-11-29-portrait.png",
  );
  assert.equal(
    recapExportName("@my capper", restored!, {
      start: "2026-10-01",
      end: "2026-10-31",
    }),
    "scl-my-capper-all-calendar-2026-10-portrait.png",
  );
  // A span the schema does not know is a corrupt payload, not a default.
  assert.equal(
    readRecapSettings(
      JSON.stringify({ ...span, calendarSpan: "365" }),
      "2026-12-09",
    ),
    null,
  );
});

test("a rank card restores, and a setting saved before rank cards existed still loads", () => {
  const today = "2026-12-29";
  const saved = JSON.stringify({
    ...defaultRecapOptions(today),
    kind: "rank",
    placement: "roi:30d:ALL",
  });
  const restored = readRecapSettings(saved, today);
  assert.equal(restored?.kind, "rank");
  assert.equal(restored?.placement, "roi:30d:ALL");

  // No `placement` key at all: the schema defaults it to "", which the card
  // reads as "use my best current standing" rather than failing to restore.
  const legacy = JSON.parse(saved) as Record<string, unknown>;
  delete legacy.placement;
  const older = readRecapSettings(JSON.stringify(legacy), today);
  assert.equal(older?.kind, "rank");
  assert.equal(older?.placement, "");
});

test("a rank export is named for its standing, not the timeframe picker", () => {
  const today = "2026-12-29";
  const summary = { start: "2026-01-01", end: today };
  // The period here is deliberately wrong for the card: a rank card has no
  // period of its own, so the name must ignore it.
  const name = recapExportName(
    "@northlinelab",
    {
      ...defaultRecapOptions(today),
      kind: "rank",
      period: "all",
      placement: "roi:30d:ALL",
      format: "portrait",
    },
    summary,
  );
  assert.equal(name, "scl-northlinelab-rank-roi-30d-all-portrait.png");
  const best = recapExportName(
    "",
    { ...defaultRecapOptions(today), kind: "rank", format: "square" },
    summary,
  );
  assert.equal(best, "scl-capper-rank-best-square.png");
});
