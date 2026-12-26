import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { etDayBounds, etYearStart } from "@/lib/et-day";

test("Eastern day bounds reuse their formatters", () => {
  const original = Intl.DateTimeFormat;
  let built = 0;
  Intl.DateTimeFormat = new Proxy(original, {
    construct(target, args) {
      built += 1;
      return Reflect.construct(target, args);
    },
  });
  try {
    for (let i = 0; i < 20; i += 1) {
      etDayBounds(-1, new Date("2026-07-04T16:00:00Z"));
      etYearStart(new Date("2026-12-25T16:00:00Z"));
    }
  } finally {
    Intl.DateTimeFormat = original;
  }
  assert.equal(built, 0);
});

test("the packages register never builds charts it does not show", () => {
  const page = readFileSync("src/app/(marketing)/packages/page.tsx", "utf8");
  assert.match(page, /getPackageRecordEvidence\(/);
  assert.doesNotMatch(page, /getPackagePerformanceEvidence/);

  const query = readFileSync("src/lib/queries/package-performance.ts", "utf8");
  const cached = query.slice(
    query.indexOf("getCachedPackageRecordEvidence = cachedQuery("),
    query.indexOf("/** Records plus chart series"),
  );
  assert.match(cached, /false,\s*\);/);
  assert.match(cached, /tags: \["leaderboard"\]/);
  assert.match(cached, /isFailure/);
});
