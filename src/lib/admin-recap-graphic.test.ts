import assert from "node:assert/strict";
import test from "node:test";
import { createCanvas, Path2D } from "@napi-rs/canvas";
import {
  renderAdminRecap,
  type AdminRecapRenderInput,
} from "@/lib/admin-recap-graphic";
import {
  ADMIN_RECAP_FORMATS,
  defaultAdminRecapOptions,
  type AdminRecapRow,
} from "@/lib/admin-recaps";
import { RECAP_DIMENSIONS, type RecapCanvas } from "@/lib/recap-design";
import { RECAP_DISCLAIMER } from "@/lib/brand";
import { allLegsVerified } from "@/lib/verification";

const rows: AdminRecapRow[] = Array.from({ length: 10 }, (_, i) => ({
  rank: i + 1,
  name: "Capper " + (i + 1),
  handle: "@sample" + (i + 1),
  record: { w: 40 - i, l: 20, p: 1 },
  units: 10 - i,
  roi: 20 - i,
  verified: true,
  resultsVerified: true,
}));
const input: AdminRecapRenderInput = {
  sportLabel: "NBA",
  options: { ...defaultAdminRecapOptions(), sport: "NBA" },
  data: {
    rows,
    today: "2026-12-22",
    honorsPeriodLabel: "November 2026",
    honors: [
      {
        categoryLabel: "NBA",
        handle: "@sample1",
        units: 5,
        roi: 12.5,
        resultsVerified: true,
      },
    ],
  },
};

async function render(sample: AdminRecapRenderInput) {
  const canvas = createCanvas(1080, 1080);
  const ctx = canvas.getContext("2d");
  const drawn: { text: string; y: number }[] = [];
  ctx.fillText = (text, _x, y, maxWidth) => {
    assert.equal(maxWidth, undefined, "Fit fonts without scaling glyphs");
    drawn.push({ text, y });
  };
  const result = await renderAdminRecap(
    canvas as unknown as RecapCanvas,
    sample,
    undefined,
    (svg) => new Path2D(svg) as unknown as globalThis.Path2D,
  );
  assert.deepEqual(
    [canvas.width, canvas.height],
    RECAP_DIMENSIONS[sample.options.format],
  );
  const y = (text: string) => drawn.find((item) => item.text === text)?.y ?? -1;
  assert(y("AS OF DEC 22, 2026") > 0);
  assert(y(RECAP_DISCLAIMER) > y("www.sportscappersleaderboard.com"));
  assert(y(RECAP_DISCLAIMER) < canvas.height - 24);
  assert(
    drawn.filter((t) => t.text === "SPORTS CAPPERS LEADERBOARD").length > 5,
  );
  return { ...result, y, text: drawn.map((d) => d.text) };
}
test("all three formats fit the full board between period and footer", async () => {
  for (const format of ADMIN_RECAP_FORMATS) {
    const { y, rowsDrawn, text } = await render({
      ...input,
      options: { ...input.options, format },
    });
    assert.equal(rowsDrawn, 10);
    assert(text.includes("NBA   /   LAST 30 DAYS"));
    assert(y("NOV 22 – DEC 21, 2026") < y("@sample1"));
    assert(y("@sample10") > y("@sample1"));
    assert(y("@sample10") < y("Independently verified at") - 48);
    assert(text.includes("10"));
  }
});
test("admin graphics verify only the results actually drawn, never account badges", async () => {
  const data = {
    ...input.data,
    rows: [rows[0], { ...rows[1], resultsVerified: false }],
  };
  const board = await render({ ...input, data });
  assert(board.text.includes("Results tracked at"));
  assert(!board.text.includes("Independently verified at"));
  const podium = {
    ...input,
    data,
    options: { ...input.options, kind: "podium" as const },
  };
  assert((await render(podium)).text.includes("Independently verified at"));
  const second = await render({ ...podium, podiumIndex: 1 });
  assert(
    second.text.includes("2ND") && second.text.includes("Results tracked at"),
  );
  assert(!second.text.includes("@sample1"));
  const single = await render({
    ...input,
    data: { ...data, rows: [{ ...rows[0], includesLegacy: true }] },
    options: { ...input.options, window: "all" },
  });
  assert(
    single.text.includes("TOP CAPPER") &&
      single.text.includes("Includes imported career totals"),
  );
  assert(!single.text.includes("Independently verified at"));
});
test("honors identify the chosen period and metric independently of leaderboard rows", async () => {
  const options = {
    ...input.options,
    kind: "honors" as const,
    metric: "roi" as const,
  };
  const { text } = await render({
    ...input,
    options,
    data: { ...input.data, rows: [] },
  });
  assert(
    text.includes("NOVEMBER 2026") &&
      text.includes("+12.5%") &&
      !text.includes("+5U"),
  );
  assert(text.includes("Independently verified at"));
  const unknown = await render({
    ...input,
    options,
    data: {
      ...input.data,
      honors: [{ ...input.data.honors[0], resultsVerified: undefined }],
    },
  });
  assert(unknown.text.includes("Results tracked at"));
});
test("a missing or self-reported leg prevents verification", () => {
  const leg = { verificationTier: "VERIFIED" as const };
  const _count = { legs: 2 };
  assert(
    allLegsVerified({
      _count,
      legs: [leg, { verificationTier: "AUTO_VERIFIED" }],
    }),
  );
  assert(
    !allLegsVerified({
      _count,
      legs: [leg, { verificationTier: "SELF_REPORTED" }],
    }),
  );
  assert(!allLegsVerified({ _count, legs: [leg] }));
  assert(!allLegsVerified({ _count: { legs: 0 }, legs: [] }));
});
