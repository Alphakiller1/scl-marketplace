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
import { OG } from "@/lib/og/tokens";
import {
  allLegsVerified,
  PARLAY_LEG_LIMIT,
  PARLAY_LEG_SCAN,
} from "@/lib/verification";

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
  const drawn: { text: string; x: number; y: number }[] = [];
  ctx.fillText = (text, x, y, maxWidth) => {
    assert.equal(maxWidth, undefined, "Fit fonts without scaling glyphs");
    drawn.push({ text, x, y });
  };
  // Every gradient the card paints, as its colour stops. The podium's three
  // places must not resolve to the same ramp, and no ramp may reach for a
  // colour outside the palette - gold above all.
  const ramps: string[][] = [];
  const linear = ctx.createLinearGradient.bind(ctx);
  ctx.createLinearGradient = ((a: number, b: number, c: number, d: number) => {
    const gradient = linear(a, b, c, d);
    const stops: string[] = [];
    ramps.push(stops);
    const addColorStop = gradient.addColorStop.bind(gradient);
    gradient.addColorStop = (offset: number, color: string) => {
      stops.push(color);
      addColorStop(offset, color);
    };
    return gradient;
  }) as typeof ctx.createLinearGradient;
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
  // A story reserves its bottom ~250px for Instagram's reply bar, and the
  // disclaimer is the line that may not be covered.
  assert(
    y(RECAP_DISCLAIMER) <
      canvas.height - (sample.options.format === "story" ? 250 : 24),
    "the disclaimer must clear the frame's reserved chrome",
  );
  assert(
    drawn.filter((t) => t.text === "SPORTS CAPPERS LEADERBOARD").length > 5,
  );
  const palette = new Set<string>(Object.values(OG));
  for (const stops of ramps)
    for (const stop of stops)
      assert(palette.has(stop), "off-palette gradient stop " + stop);
  return {
    ...result,
    y,
    drawn,
    ramps: ramps.map((stops) => stops.join(">")).sort(),
    text: drawn.map((d) => d.text),
  };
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
  assert(
    allLegsVerified({ legs: [leg, { verificationTier: "AUTO_VERIFIED" }] }),
  );
  assert(
    !allLegsVerified({ legs: [leg, { verificationTier: "SELF_REPORTED" }] }),
  );
  assert(!allLegsVerified({ legs: [] }));
  // Queries read one leg past the limit, so a ticket that fills the scan is
  // a ticket whose legs were not all seen, and cannot be vouched for.
  assert(allLegsVerified({ legs: Array(PARLAY_LEG_LIMIT).fill(leg) }));
  assert(!allLegsVerified({ legs: Array(PARLAY_LEG_SCAN).fill(leg) }));
});

test("each podium place is drawn in its own rank colours", async () => {
  const podium = {
    ...input,
    options: { ...input.options, kind: "podium" as const },
  };
  const places = await Promise.all(
    [0, 1, 2].map((podiumIndex) => render({ ...podium, podiumIndex })),
  );
  assert.deepEqual(
    places.map((place) => place.text.find((t) => /^\dND|^\dST|^\dRD$/.test(t))),
    ["1ST", "2ND", "3RD"],
  );
  // Without this the medal colours' removal left the three cards of one
  // carousel identical but for a three-letter label.
  const signatures = places.map((place) => place.ramps.join("|"));
  assert.equal(new Set(signatures).size, 3, "places share a cup gradient");
});
test("the ten-row story board keeps the display name over the handle", async () => {
  const story = await render({
    ...input,
    options: { ...input.options, format: "story" as const },
  });
  for (let i = 1; i <= 10; i++) {
    assert(story.text.includes("Capper " + i), "story dropped a display name");
    assert(story.text.includes("@sample" + i));
  }
  // Portrait and square hold ten rows at a pitch only one line fits, which
  // is what their approved mockups show.
  const portrait = await render({
    ...input,
    options: { ...input.options, format: "portrait" as const },
  });
  assert(!portrait.text.includes("Capper 1"));
  assert(portrait.text.includes("@sample1"));
});
test("the leaderboard and podium show a username only once", async () => {
  const data = { ...input.data, rows: [{ ...rows[0], name: "Sample1" }] };
  for (const kind of ["leaderboard", "podium"] as const) {
    const { text } = await render({
      ...input,
      data,
      options: { ...input.options, kind, format: "story" },
    });
    assert.deepEqual(
      text.filter((t) => /^@?sample1$/i.test(t)),
      ["@sample1"],
    );
  }
});
test("a sparse board fills the frame and aligns its records", async () => {
  const two = [
    { ...rows[0], record: { w: 49, l: 33, p: 0 } },
    { ...rows[1], record: { w: 41, l: 29, p: 1 } },
  ];
  const board = await render({ ...input, data: { ...input.data, rows: two } });
  assert(board.text.includes("Capper 1") && board.text.includes("Capper 2"));
  // Rows grow into the room a short table used to leave empty: at full-board
  // spacing these two sat 124px apart inside a 593px frame.
  assert(
    board.y("@sample2") - board.y("@sample1") > 180,
    "two rows should not keep full-board spacing",
  );
  const records = board.drawn.filter((item) => /^\d+–\d+/.test(item.text));
  assert.deepEqual(
    records.map((item) => item.text),
    ["49–33", "41–29–1"],
  );
  assert.equal(
    new Set(records.map((item) => item.x)).size,
    1,
    "records of different shapes must start in one column",
  );
});
