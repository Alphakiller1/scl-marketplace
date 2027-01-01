import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { Path2D as NativePath } from "@napi-rs/canvas";
import { SCL_LOGO_PATHS } from "@/lib/scl-logo-paths";
import {
  renderRecap as renderWithPath,
  recapCaption,
  RECAP_DIMENSIONS,
} from "@/lib/recap-graphic";
import { recapIdentity } from "@/lib/recap-design";
import {
  defaultRecapOptions,
  RECAP_PICK_LIMIT,
  summarizeRecap,
  type RecapData,
  type RecapOptions,
  type RecapPosition,
} from "@/lib/recaps";
import { computeCapperStats } from "@/lib/stats";
import type { RankPlacement } from "@/lib/rank-card";
import { RECAP_CALENDAR } from "@/lib/og/tokens";

function renderRecap(
  ...[canvas, data, options, summary, label, fonts, load]: Parameters<
    typeof renderWithPath
  >
) {
  const paths: string[] = [];
  return renderWithPath(
    canvas,
    data,
    options,
    summary,
    label,
    fonts,
    load,
    (svg) => {
      paths.push(svg);
      return new NativePath(svg) as unknown as Path2D;
    },
  ).then((result) => {
    for (const piece of Object.values(SCL_LOGO_PATHS))
      assert(paths.includes(piece), "missing SCL trophy path");
    return result;
  });
}

test("all export layouts keep six-week calendar summary above the footer; logos fit without cropping", async () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, "Image");
  let missingArtwork = false;
  const requested: string[] = [];
  class DecodedImage {
    naturalWidth = 400;
    naturalHeight = 200;
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    set src(value: string) {
      requested.push(value);
      queueMicrotask(() =>
        value.includes("broken") ||
        (missingArtwork && value.endsWith("/basketball.webp"))
          ? this.onerror?.()
          : this.onload?.(),
      );
    }
  }
  Object.defineProperty(globalThis, "Image", {
    value: DecodedImage,
    configurable: true,
  });
  try {
    const data: RecapData = {
      userId: "qa",
      name: "Samson",
      handle: "sample",
      avatarUrl: null,
      today: "2026-12-09",
      positions: [
        {
          date: "2026-08-01",
          sport: "NBA",
          outcome: "WIN",
          verified: true,
          units: 1,
          profitUnits: 0.91,
          selection: "Boston Celtics -3.5",
        },
      ],
      career: computeCapperStats([]),
      careerBySport: [],
      hasLegacy: false,
      placements: [],
    };
    for (const kind of ["performance", "calendar"] as const)
      for (const format of ["square", "portrait", "story"] as const) {
        const texts: {
            value: string;
            x: number;
            y: number;
            size: number;
            face: string;
          }[] = [],
          images: number[][] = [];
        const rotations: number[] = [];
        const rules: number[][] = [];
        const daySurfaces = new Set<string>();
        const cells: { width: number; top: number; bottom: number }[] = [];
        const panels: {
          top: number;
          bottom: number;
          at: number;
          color: string;
        }[] = [];
        const state = { font: "", letterSpacing: "0px", fillStyle: "" };
        const sizeOf = (font: string) =>
          Number(/(\d+)px/.exec(font)?.[1] ?? 16);
        const context = new Proxy(
          {
            fillText: (value: string, x: number, y: number) =>
              texts.push({
                value,
                x,
                y,
                size: sizeOf(state.font),
                face: state.font,
              }),
            fillRect: (
              left: number,
              top: number,
              width: number,
              height: number,
            ) => {
              if (height === 4) rules.push([left, width]);
            },
            rotate: (angle: number) => rotations.push(angle),
            roundRect: (
              left: number,
              top: number,
              width: number,
              height: number,
            ) => {
              if (
                width > 20 &&
                Object.values<string>(RECAP_CALENDAR).includes(
                  state.fillStyle,
                ) &&
                state.fillStyle !== RECAP_CALENDAR.backdrop
              ) {
                daySurfaces.add(state.fillStyle);
                cells.push({ width, top, bottom: top + height });
              }
              if (state.fillStyle === RECAP_CALENDAR.backdrop)
                panels.push({
                  top,
                  bottom: top + height,
                  at: texts.length,
                  color: state.fillStyle,
                });
            },
            drawImage: (_image: unknown, ...args: number[]) =>
              images.push(args),
            // Rough but monotonic in both length and size, which is all the
            // shrink-to-fit loop needs to be exercised here.
            measureText: (value: string) => ({
              width:
                value.length *
                (sizeOf(state.font) *
                  (state.font.includes("Arial Black") ? 0.78 : 0.56) +
                  (state.letterSpacing === "3px" ? 3 : 0)),
            }),
          },
          {
            get: (target, key) =>
              Reflect.get(target, key) ?? (() => ({ addColorStop() {} })),
            set: (target, key, value) => {
              if (key === "font") state.font = String(value);
              if (key === "fillStyle") state.fillStyle = String(value);
              if (key === "letterSpacing") state.letterSpacing = String(value);
              return Reflect.set(target, key, value);
            },
          },
        ) as unknown as CanvasRenderingContext2D;
        const canvas = {
          width: 0,
          height: 0,
          getContext: () => context,
        } as unknown as HTMLCanvasElement;
        const options = {
          ...defaultRecapOptions(data.today),
          kind,
          format,
          month: "2026-08",
          period: "custom" as const,
          from: "2026-08-01",
          to: "2026-08-31",
        };
        const result = await renderRecap(
          canvas,
          data,
          options,
          summarizeRecap(data, options),
          "All sports",
        );
        assert.equal(result.usedFallback, true);
        assert.deepEqual(
          [canvas.width, canvas.height],
          RECAP_DIMENSIONS[format],
        );
        // One draw, not two: the sport plate is cover-fitted whole, which is
        // what stopped the equipment strip being squashed on square and
        // portrait. With no profile logo the identity plate is drawn, not
        // imaged, so nothing else reaches drawImage.
        assert.equal(images.length, kind === "calendar" ? 0 : 1);
        assert(
          texts.some((t) => t.value === "S"),
          `${format}: initials should stand in for a missing logo`,
        );
        const label = "SPORTS CAPPERS LEADERBOARD";
        const backdrop = texts.filter(
          (t) => t.value === label && t.size === 36,
        );
        assert(
          rotations.includes(-Math.PI / 7),
          `${kind}/${format}: missing diagonal rotation`,
        );
        assert(
          new Set(backdrop.map((t) => t.y)).size >= 5,
          `${kind}/${format}: missing tiled rows`,
        );
        const identity = texts.find((t) => t.value === "@sample")!;
        assert(texts.indexOf(backdrop.at(-1)!) < texts.indexOf(identity));
        assert.deepEqual(
          rules[0],
          [0, canvas.width],
          `${kind}/${format}: masthead rule must reach both edges`,
        );
        // The masthead pairs the brand with its as-of date. Diagonal copies
        // remain inside crops even when the header falls outside the frame.
        // The masthead is the brand set in the display face; every other
        // copy is the tiled UI-face watermark. Identifying it by face, rather
        // than by "any size but the tile's", keeps the assertion exact.
        const marks = texts.filter(
          (t) => t.value === label && t.face.includes("Arial Black"),
        );
        assert.equal(
          marks.length,
          1,
          format + ": one brand line besides the tiled field",
        );
        // 32px asked for, fitted to the masthead's 599px column.
        assert.equal(marks[0].size, 29, format + ": masthead type drifted");
        assert(backdrop.every((t) => !t.face.includes("Arial Black")));
        const asOf = texts.find((t) => t.value === "AS OF DEC 9, 2026");
        assert(asOf && marks[0].x < asOf.x && marks[0].y < identity.y);
        assert(Math.abs(marks[0].y - asOf.y) < 12);
        assert(!texts.some((t) => /^SCL\b/.test(t.value)));
        const verification = texts.find(
          (t) => t.value === "Independently verified at",
        )!;
        const url = texts.find(
          (t) => t.value === "www.sportscappersleaderboard.com",
        )!;
        const disclaimer = texts.find(
          (t) =>
            t.value ===
            "Historical SCL-tracked results. Past performance does not guarantee future results.",
        )!;
        // The trust claim and the site it points at are one sentence on one
        // line, read left to right, with the fine print under them - not four
        // stacked centred lines with the wordmark spelling the domain twice.
        assert(
          verification.y === url.y,
          `${format}: trust label and URL left their shared baseline`,
        );
        assert(
          verification.x < url.x,
          `${format}: the URL should follow "verified at", not precede it`,
        );
        assert(url.y < disclaimer.y, `${format}: fine print is not last`);
        // The claim and the site read as one line, so the pair - not either
        // half - has to fit the canvas. The stub measures the way the shrink
        // loop does, so this exercises the guard rather than restating it.
        const spans = (t: { value: string; size: number }) =>
          t.value.length * t.size * 0.56;
        assert(
          verification.x >= 60,
          `${format}: trust line starts ${Math.round(verification.x)}px from the edge`,
        );
        assert(
          url.x + spans(url) <= 1020,
          `${format}: trust line overruns the canvas by ${Math.round(url.x + spans(url) - 1020)}px`,
        );
        // The brand is spelled out once, in the body. The footer wordmark
        // the owners asked to drop sat between the trust label and the URL,
        // so what this guards is the footer, not the name itself.
        assert(
          !texts.some(
            (t) =>
              t.value === "SPORTS CAPPERS LEADERBOARD" &&
              t.y >= verification.y - 40,
          ),
          `${format}: the footer wordmark is gone; the URL carries the brand`,
        );
        // The headline already names the month, so the date/pick chip under
        // it was a third restatement of what the panels and caption carry.
        assert(
          !texts.some((t) => / PICKS$/.test(t.value)),
          `${format}: the date and pick-count chip should not be drawn`,
        );
        assert(
          !texts.some((t) => t.value.includes("pending and void excluded")),
        );
        if (kind === "calendar") {
          // Labelled columns, month/year header, and real clearance - not the
          // one-pixel margin the fixed-step grid used to leave on square.
          const record = texts.find((t) => t.value.startsWith("RECORD"))!;
          const value = texts.find((t) => t.value === "1–0")!;
          assert(record && value, `${format}: missing labelled record column`);
          assert(
            !texts.some((t) => t.value.includes("  /  ")),
            `${format}: monthly summary still renders as one run-on line`,
          );
          assert(
            value.y <= verification.y - 40,
            `${format}: monthly summary clears the footer by only ${verification.y - value.y}px`,
          );
          assert(record.y < value.y, `${format}: label must sit above value`);
          const month = texts.find((t) => t.value === "AUGUST 2026");
          assert(
            month && month.y < identity.y,
            format + ": month with year next to the identity",
          );
          const weekday = texts.find((t) => t.value === "SUN")!;
          const panel = panels[0]!;
          assert.equal(
            panel.color,
            RECAP_CALENDAR.backdrop,
            `${format}: the panel must hide the background marks`,
          );
          assert(panel.top < weekday.y && panel.bottom > value.y);
          assert(texts.indexOf(backdrop.at(-1)!) < panel.at);
          assert(texts.indexOf(month) < panel.at);
          assert.equal(cells.length, 31);
          assert(
            cells.every(
              (cell) => cell.top > weekday.y && cell.bottom < record.y,
            ),
          );
          assert.equal(new Set(cells.map((cell) => cell.top)).size, 6);
          assert.equal(new Set(cells.map((cell) => cell.width)).size, 1);
          assert.deepEqual(
            daySurfaces,
            new Set([RECAP_CALENDAR.winCell, RECAP_CALENDAR.emptyCell]),
          );
          assert(
            identity.size === { square: 22, portrait: 23, story: 26 }[format] &&
              identity.x > month.x,
            format + ": handle has its own column",
          );
          assert.equal(
            texts.some((t) => t.value === "WIN RATE"),
            false,
          );

          assert(
            weekday.y > texts.find((t) => t.value === "@sample")!.y,
            `${format}: weekday row must follow the capper identity`,
          );
        }
        for (const item of texts)
          assert(
            item.y <= canvas.height - 24,
            `${kind}/${format}: text outside export`,
          );
      }
    const context = new Proxy(
      {},
      { get: () => () => ({ addColorStop() {} }) },
    ) as CanvasRenderingContext2D;
    const canvas = {
      getContext: () => context,
    } as unknown as HTMLCanvasElement;
    const options = defaultRecapOptions(data.today);
    assert.equal(
      (
        await renderRecap(
          canvas,
          { ...data, avatarUrl: "/broken.png" },
          options,
          summarizeRecap(data, options),
          "All sports",
        )
      ).usedFallback,
      true,
    );
    assert.equal(
      (
        await renderRecap(
          canvas,
          { ...data, avatarUrl: "/capper-logo.png" },
          options,
          summarizeRecap(data, options),
          "All sports",
        )
      ).usedFallback,
      false,
    );
    missingArtwork = true;
    const basketball = { ...options, sport: "NBA" };
    const fallback = await renderRecap(
      canvas,
      data,
      basketball,
      summarizeRecap(data, basketball),
      "NBA",
    );
    assert.equal(fallback.artworkFallback, true);
    assert(requested.includes("/assets/scl/recaps/neutral.webp"));
  } finally {
    if (original) Object.defineProperty(globalThis, "Image", original);
    else Reflect.deleteProperty(globalThis, "Image");
  }
});

/** Mock canvas that reports plausible, monotonic text metrics. */
function probe() {
  const texts: { value: string; y: number; size: number }[] = [];
  const state = { font: "", letterSpacing: "0px" };
  const sizeOf = (font: string) => Number(/(\d+)px/.exec(font)?.[1] ?? 16);
  const context = new Proxy(
    {
      fillText: (value: string, _x: number, y: number) =>
        texts.push({ value, y, size: sizeOf(state.font) }),
      drawImage: () => {},
      measureText: (value: string) => ({
        width:
          value.length *
          (sizeOf(state.font) *
            (state.font.includes("Arial Black") ? 0.78 : 0.56) +
            (state.letterSpacing === "3px" ? 3 : 0)),
      }),
    },
    {
      get: (target, key) =>
        Reflect.get(target, key) ?? (() => ({ addColorStop() {} })),
      set: (target, key, value) => {
        if (key === "font") state.font = String(value);
        if (key === "letterSpacing") state.letterSpacing = String(value);
        return Reflect.set(target, key, value);
      },
    },
  ) as unknown as CanvasRenderingContext2D;
  const canvas = {
    width: 0,
    height: 0,
    getContext: () => context,
  } as unknown as HTMLCanvasElement;
  return { canvas, texts };
}

async function withStubbedImage(run: () => Promise<void>): Promise<void> {
  const original = Object.getOwnPropertyDescriptor(globalThis, "Image");
  class DecodedImage {
    naturalWidth = 400;
    naturalHeight = 200;
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    set src(_value: string) {
      queueMicrotask(() => this.onload?.());
    }
  }
  Object.defineProperty(globalThis, "Image", {
    value: DecodedImage,
    configurable: true,
  });
  try {
    await run();
  } finally {
    if (original) Object.defineProperty(globalThis, "Image", original);
    else Reflect.deleteProperty(globalThis, "Image");
  }
}

const sampleData = (positions: RecapData["positions"]): RecapData => ({
  userId: "qa",
  name: "Sample",
  handle: "sample",
  avatarUrl: null,
  today: "2026-12-09",
  positions,
  career: computeCapperStats([]),
  careerBySport: [],
  hasLegacy: false,
  placements: [],
});

test("an oversized panel value shrinks to fit instead of being condensed", async () => {
  await withStubbedImage(async () => {
    // Records are the widest value a panel carries, and a long-running capper
    // produces a four-digit one that cannot be drawn at the base size.
    const sizes: Record<string, number> = {};
    for (const [tag, wins, losses, pushes] of [
      ["short", 7, 3, 1],
      ["long", 1248, 924, 118],
    ] as const) {
      const positions = [
        ...Array.from({ length: wins }, () => "WIN" as const),
        ...Array.from({ length: losses }, () => "LOSS" as const),
        ...Array.from({ length: pushes }, () => "PUSH" as const),
      ].map((outcome, i) => ({
        date: "2026-12-01",
        sport: "NBA",
        outcome,
        verified: true,
        units: 1,
        profitUnits: outcome === "WIN" ? 0.91 : outcome === "LOSS" ? -1 : 0,
        selection: "Boston Celtics -3.5",
        key: i,
      }));
      const data = sampleData(positions);
      const { canvas, texts } = probe();
      const base = defaultRecapOptions(data.today);
      const options = { ...base, sport: "NBA" };
      await renderRecap(
        canvas,
        data,
        options,
        summarizeRecap(data, options),
        "NBA",
      );
      const shown = `${wins}\u2013${losses}\u2013${pushes}`;
      const rendered = texts.find((t) => t.value === shown);
      assert(rendered, `${tag}: the record should reach a panel as ${shown}`);
      sizes[tag] = rendered.size;
      // 440px is the panel's text box; the drawn string must land inside it.
      assert(
        shown.length * rendered.size * 0.56 <= 440,
        `${tag}: ${shown} still overflows the panel at ${rendered.size}px`,
      );
      assert(
        rendered.size >= 48,
        `${tag}: ${shown} shrank past the legibility floor at ${rendered.size}px`,
      );
      assert(canvas.width === 1080);
    }
    assert(
      sizes.long < sizes.short,
      "a record too wide for the panel should render smaller, not condensed",
    );
  });
});

test("the sport never takes a panel, because the headline already carries it", async () => {
  await withStubbedImage(async () => {
    const data = sampleData(
      ["WIN", "WIN", "LOSS"].map((outcome, i) => ({
        date: `2026-12-0${i + 1}`,
        sport: "NBA",
        outcome: outcome as "WIN" | "LOSS",
        verified: true,
        units: 1,
        profitUnits: outcome === "WIN" ? 0.91 : -1,
        selection: "Boston Celtics -3.5",
      })),
    );
    const base = defaultRecapOptions(data.today);
    for (const [sport, label, headline] of [
      ["NBA", "NBA", "NBA   /   LAST 30 DAYS"],
      ["ALL", "All sports", "LAST 30 DAYS"],
    ] as const) {
      const { canvas, texts } = probe();
      const options = { ...base, sport };
      await renderRecap(
        canvas,
        data,
        options,
        summarizeRecap(data, options),
        label,
      );
      assert(
        texts.some((t) => t.value === headline) &&
          texts.some((t) => t.value === "PERFORMANCE RECAP"),
        `${sport}: the headline should read "${headline}"`,
      );
      assert(
        texts.some((t) => t.value === "WIN RATE"),
        `${sport}: the fourth panel should be win rate`,
      );
      assert(
        texts.some((t) => t.value === "66.7%"),
        `${sport}: win rate should be wins over decided picks`,
      );
      // Neither the sport key nor "ALL" may spend a panel repeating itself.
      for (const dead of ["SPORT", "NBA", "ALL", "All sports"])
        assert(
          !texts.some((t) => t.value === dead),
          `${sport}: "${dead}" should not occupy a panel`,
        );
      assert(canvas.height === 1350);
    }
  });
});

test("every calendar month length clears the footer and fills its canvas", async () => {
  await withStubbedImage(async () => {
    // Feb 2026 is exactly 4 rows, Nov 2026 is 5, Aug 2026 is 6.
    for (const month of ["2026-02", "2026-11", "2026-08"]) {
      for (const format of ["square", "portrait", "story"] as const) {
        const data = sampleData([
          {
            date: `${month}-15`,
            sport: "NBA",
            outcome: "WIN",
            verified: true,
            units: 1,
            profitUnits: 0.91,
            selection: "Boston Celtics -3.5",
          },
        ]);
        const { canvas, texts } = probe();
        const options = {
          ...defaultRecapOptions(data.today),
          kind: "calendar" as const,
          format,
          month,
        };
        await renderRecap(
          canvas,
          data,
          options,
          summarizeRecap(data, options),
          "All sports",
        );
        const where = `${month}/${format}`;
        const value = texts.find((t) => t.value === "1–0")!;
        const verification = texts.find(
          (t) =>
            t.value === "Results tracked at" ||
            t.value === "Independently verified at",
        )!;
        const weekday = texts.find((t) => t.value === "SUN")!;
        assert(value && verification && weekday, `${where}: missing anchors`);
        assert(
          value.y <= verification.y - 40,
          `${where}: only ${verification.y - value.y}px above the footer`,
        );
        assert(value.y > weekday.y, `${where}: summary above the grid`);
        // No single band of dead space may swallow a third of the canvas.
        const above = weekday.y - texts.find((t) => t.value === "@sample")!.y;
        const below = verification.y - value.y;
        assert(
          Math.max(above, below) < canvas.height / 3,
          `${where}: ${Math.round(Math.max(above, below))}px gap on a ${canvas.height}px canvas`,
        );
        for (const item of texts)
          assert(item.y <= canvas.height - 24, `${where}: text outside export`);
      }
    }
  });
});

test("the identity plate takes the logo's shape instead of letterboxing it", async () => {
  const data = sampleData([
    {
      date: "2026-12-01",
      sport: "NBA",
      outcome: "WIN",
      verified: true,
      units: 1,
      profitUnits: 0.91,
      selection: "Boston Celtics -3.5",
    },
  ]);
  const options = defaultRecapOptions(data.today);

  async function plate(naturalWidth: number, naturalHeight: number) {
    const original = Object.getOwnPropertyDescriptor(globalThis, "Image");
    class Shaped {
      // The sport plate keeps real dimensions; only the logo under test takes
      // the shape being probed. drawRecapPhoto skips a dimensionless image, so
      // one shared stub size would hide the plate's own draw.
      naturalWidth = 1080;
      naturalHeight = 1350;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(value: string) {
        if (value.includes("logo.png")) {
          this.naturalWidth = naturalWidth;
          this.naturalHeight = naturalHeight;
        }
        queueMicrotask(() => this.onload?.());
      }
    }
    Object.defineProperty(globalThis, "Image", {
      value: Shaped,
      configurable: true,
    });
    try {
      const boxes: number[][] = [];
      const drawn: number[][] = [];
      const context = new Proxy(
        {
          roundRect: (...args: number[]) => boxes.push(args),
          drawImage: (_i: unknown, ...args: number[]) => drawn.push(args),
          measureText: (value: string) => ({ width: value.length * 20 }),
        },
        {
          get: (t, k) => Reflect.get(t, k) ?? (() => ({ addColorStop() {} })),
          set: (t, k, v) => Reflect.set(t, k, v),
        },
      ) as unknown as CanvasRenderingContext2D;
      const canvas = {
        width: 0,
        height: 0,
        getContext: () => context,
      } as unknown as HTMLCanvasElement;
      const result = await renderRecap(
        canvas,
        { ...data, avatarUrl: naturalWidth ? "/logo.png" : null },
        options,
        summarizeRecap(data, options),
        "All sports",
      );
      // The identity plate is the first roundRect of the render.
      const [left, top, boxWidth, boxHeight] = boxes[0];
      return { left, top, boxWidth, boxHeight, drawn, result };
    } finally {
      if (original) Object.defineProperty(globalThis, "Image", original);
      else Reflect.deleteProperty(globalThis, "Image");
    }
  }

  const square = await plate(512, 512);
  const wide = await plate(400, 200); // 2:1, inside the cap
  const banner = await plate(1600, 200); // 8:1, beyond it
  const tall = await plate(400, 900); // portrait logos get a square plate

  assert.equal(square.boxWidth, square.boxHeight, "square logo, square plate");
  assert.equal(square.result.usedFallback, false);
  assert.equal(tall.boxWidth, tall.boxHeight, "a tall logo is not narrowed");

  const ratio = (p: { boxWidth: number; boxHeight: number }) =>
    p.boxWidth / p.boxHeight;
  assert(
    Math.abs(ratio(wide) - 2) < 0.02,
    `a 2:1 logo gets a 2:1 plate, so nothing is letterboxed (got ${ratio(wide)})`,
  );
  assert(
    Math.abs(ratio(banner) - 2.4) < 0.02,
    `an 8:1 logo is capped at 2.4:1 (got ${ratio(banner)})`,
  );

  // Equal area: a banner must not outweigh a square avatar on the card.
  const area = (p: { boxWidth: number; boxHeight: number }) =>
    p.boxWidth * p.boxHeight;
  for (const [name, shape] of [
    ["2:1", wide],
    ["2.4:1", banner],
  ] as const)
    assert(
      Math.abs(area(shape) / area(square) - 1) < 0.02,
      `the ${name} plate should hold the square plate's area (got ${
        area(shape) / area(square)
      }x)`,
    );

  // Fixed baseline: the plate hangs from one line, so nothing below it moves.
  const bottom = (p: { top: number; boxHeight: number }) => p.top + p.boxHeight;
  for (const shape of [wide, banner, tall])
    assert.equal(
      bottom(shape),
      bottom(square),
      "every plate shares one baseline",
    );

  // Cover, and only ever the logo's own aspect ratio.
  for (const [shape, source] of [
    [square, 512 / 512],
    [wide, 400 / 200],
    [banner, 1600 / 200],
    [tall, 400 / 900],
  ] as const) {
    const [, , imageWidth, imageHeight] = shape.drawn.at(-1)!;
    assert(
      imageWidth >= shape.boxWidth - 1 && imageHeight >= shape.boxHeight - 1,
      "the logo must cover its plate, leaving no empty band",
    );
    assert(
      Math.abs(imageWidth / imageHeight - source) < 0.01,
      "the logo keeps its own aspect ratio",
    );
  }

  const initials = await plate(0, 0);
  assert.equal(initials.result.usedFallback, true);
  // The single photo and nothing else: the plate is drawn, not imaged.
  assert.equal(initials.drawn.length, 1, "no logo, only the plate is drawn");
  assert.equal(square.drawn.length, 2, "a logo adds exactly one draw");
  assert.equal(
    initials.boxWidth,
    initials.boxHeight,
    "the initials tile is square, like the site's avatar",
  );
});

test("the initials tile is the same colour the site's avatar would paint", async () => {
  // CapperAvatar derives both the glyphs and the hue from `name`. Copied here
  // on purpose: if either side changes, this fails rather than letting a
  // capper see one colour on their profile and another on what they post.
  const siteInitials = (name: string) =>
    name
      .replace(/^@/, "")
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0])
      .join("")
      .toUpperCase() || "SCL";

  async function tile(name: string, handle: string) {
    const data = {
      ...sampleData([
        {
          date: "2026-12-01",
          sport: "NBA",
          outcome: "WIN" as const,
          verified: true,
          units: 1,
          profitUnits: 0.91,
          selection: "Boston Celtics -3.5",
        },
      ]),
      name,
      handle,
    };
    const fills: string[] = [];
    const texts: string[] = [];
    const context = new Proxy(
      {
        fillText: (value: string) => texts.push(value),
        measureText: (value: string) => ({ width: value.length * 12 }),
      },
      {
        get: (t, k) => Reflect.get(t, k) ?? (() => ({ addColorStop() {} })),
        set: (t, k, v) => {
          if (k === "fillStyle" && typeof v === "string") fills.push(v);
          return Reflect.set(t, k, v);
        },
      },
    ) as unknown as CanvasRenderingContext2D;
    const canvas = {
      width: 0,
      height: 0,
      getContext: () => context,
    } as unknown as HTMLCanvasElement;
    const options = defaultRecapOptions(data.today);
    await renderRecap(
      canvas,
      data,
      options,
      summarizeRecap(data, options),
      "All sports",
    );
    // oklch(0.38 0.06 hue) resolved to sRGB, as globals.css paints it dark.
    // It is the only rgb() fill in the render; every token is a hex string.
    const colour = fills.find((f) => f.startsWith("rgb("));
    assert(colour, `${name}: the tile should be a resolved sRGB colour`);
    return { colour, texts };
  }

  await withStubbedImage(async () => {
    for (const name of ["Jordan Mercer", "cash", ""]) {
      const { texts } = await tile(name, "anything");
      assert(
        texts.includes(siteInitials(name)),
        `${name || "(no name)"}: expected the site's initials "${siteInitials(name)}"`,
      );
    }
    // The hue is seeded from the name, as on the site. Seeding it from the
    // handle gave a capper two different colours for the same account.
    const same = await tile("Sample", "sample");
    assert.deepEqual(
      same.texts.filter((t) => /^@?sample$/i.test(t)),
      ["@sample"],
    );
    const a = await tile("Jordan Mercer", "jmercer");
    const b = await tile("Jordan Mercer", "a-totally-different-handle");
    // Not any two names: the site's hash collides readily (both "Jordan
    // Mercer" and "Devonte Williamson" land on hue 90). These two differ.
    const c = await tile("cash", "jmercer");
    assert.equal(
      a.colour,
      b.colour,
      "the handle must not change the tile colour",
    );
    assert.notEqual(a.colour, c.colour, "a different name must look different");
  });
});

test("the calendar key names a break-even day only when the month has one", async () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, "Image");
  class DecodedImage {
    naturalWidth = 400;
    naturalHeight = 200;
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    set src(_value: string) {
      queueMicrotask(() => this.onload?.());
    }
  }
  Object.defineProperty(globalThis, "Image", {
    value: DecodedImage,
    configurable: true,
  });
  const push: RecapPosition = {
    date: "2026-08-14",
    sport: "NBA",
    outcome: "PUSH",
    verified: true,
    units: 1,
    profitUnits: 0,
    selection: "Boston Celtics -3.5",
  };
  const win: RecapPosition = {
    ...push,
    date: "2026-08-01",
    outcome: "WIN",
    profitUnits: 0.91,
    selection: "Boston Celtics -3.5",
  };
  async function key(positions: RecapPosition[]) {
    const texts: string[] = [];
    const surfaces = new Set<string>();
    const chips = new Set<string>();
    const state = { font: "", fillStyle: "" };
    const context = new Proxy(
      {
        fillText: (value: string) => texts.push(value),
        roundRect: (_l: number, _t: number, width: number, height: number) => {
          if (!Object.values<string>(RECAP_CALENDAR).includes(state.fillStyle))
            return;
          if (width === 20 && height === 20) chips.add(state.fillStyle);
          else if (width > 20 && state.fillStyle !== RECAP_CALENDAR.backdrop)
            surfaces.add(state.fillStyle);
        },
        measureText: (value: string) => ({
          width:
            value.length *
            (Number(/(\d+)px/.exec(state.font)?.[1] ?? 16) * 0.56),
        }),
      },
      {
        get: (target, k) =>
          Reflect.get(target, k) ?? (() => ({ addColorStop() {} })),
        set: (target, k, value) => {
          if (k === "font") state.font = String(value);
          if (k === "fillStyle") state.fillStyle = String(value);
          return Reflect.set(target, k, value);
        },
      },
    ) as unknown as CanvasRenderingContext2D;
    const data: RecapData = {
      userId: "qa",
      name: "Sample",
      handle: "sample",
      avatarUrl: null,
      today: "2026-12-09",
      positions,
      career: computeCapperStats([]),
      careerBySport: [],
      hasLegacy: false,
      placements: [],
    };
    const options = {
      ...defaultRecapOptions(data.today),
      kind: "calendar" as const,
      format: "portrait" as const,
      month: "2026-08",
      period: "custom" as const,
      from: "2026-08-01",
      to: "2026-08-31",
    };
    await renderRecap(
      {
        width: 0,
        height: 0,
        getContext: () => context,
      } as unknown as HTMLCanvasElement,
      data,
      options,
      summarizeRecap(data, options),
      "All sports",
    );
    return { texts, surfaces, chips };
  }
  try {
    const plain = await key([win]);
    assert(!plain.texts.includes("Break even"));
    assert(
      plain.texts.includes("Positive") && plain.texts.includes("No results"),
    );
    const even = await key([win, push]);
    assert(
      even.surfaces.has(RECAP_CALENDAR.pushCell),
      "no break-even cell drawn",
    );
    assert(
      even.texts.includes("Break even"),
      "the key left a drawn colour unnamed",
    );
    // Whatever a day cell is painted, the key accounts for it.
    for (const surface of even.surfaces)
      assert(even.chips.has(surface), "unnamed day colour " + surface);
  } finally {
    if (original) Object.defineProperty(globalThis, "Image", original);
    else Reflect.deleteProperty(globalThis, "Image");
  }
});

test("the card names a capper once, and keeps a real name over the handle", () => {
  // The recap query once read the legacy `displayName` column before
  // `username`. A capper cannot edit that column, so the card advertised a
  // name they had already dropped - BATTLEBETZ over @chaseanalytics.
  const source = readFileSync(
    path.join(process.cwd(), "src/lib/queries/recaps.ts"),
    "utf8",
  );
  // Matches a property read, so the comment above it may still say the word.
  assert.doesNotMatch(source, /\.displayName\b/);
  // Reading the handle first makes both identity lines the same string under
  // username-only identity, so the plate must draw it once, not twice.
  assert.deepEqual(recapIdentity({ name: "chaseanalytics", handle: "chase" }), {
    name: "chaseanalytics",
    handle: "@chase",
  });
  assert.deepEqual(
    recapIdentity({ name: "chaseanalytics", handle: "@chaseanalytics" }),
    { name: "@chaseanalytics", handle: "" },
  );
  assert.deepEqual(
    recapIdentity({ name: "ChaseAnalytics", handle: "chaseanalytics" }),
    { name: "@chaseanalytics", handle: "" },
  );
  // A name that genuinely differs still earns the line above the handle.
  assert.deepEqual(
    recapIdentity({ name: "Battle Betz", handle: "chaseanalytics" }),
    { name: "Battle Betz", handle: "@chaseanalytics" },
  );
  // An empty name must not leave the plate with a blank headline.
  assert.deepEqual(recapIdentity({ name: "  ", handle: "chaseanalytics" }), {
    name: "@chaseanalytics",
    handle: "",
  });
});

/** A clipped row keeps its opening, so rows are matched on that. */
const stem = (value: string) => value.slice(0, 11);
const LOG_PICKS = [
  "Boston Celtics -3.5",
  "Jayson Tatum Over 27.5 Points",
  "3-leg parlay",
  "Shai Gilgeous-Alexander Over 32.5 Points + Rebounds + Assists",
  "Under 221.5",
  "Minnesota Timberwolves ML",
];
function logData() {
  return sampleData(
    LOG_PICKS.map((selection, i) => {
      const outcome = (i % 3 === 1 ? "LOSS" : i % 3 === 2 ? "PUSH" : "WIN") as
        | "WIN"
        | "LOSS"
        | "PUSH";
      return {
        // Newest last in the fixture, so a card that fails to sort shows it.
        date: `2026-12-0${i + 1}`,
        sport: "NBA",
        outcome,
        verified: true,
        units: 1,
        profitUnits: outcome === "WIN" ? 0.91 : outcome === "LOSS" ? -1 : 0,
        selection,
      };
    }),
  );
}
async function drawLog(
  format: "square" | "portrait" | "story",
  patch: Partial<RecapOptions> = {},
  data = logData(),
) {
  const { canvas, texts } = probe();
  const options = {
    ...defaultRecapOptions(data.today),
    kind: "picks" as const,
    period: "all" as const,
    sport: "NBA",
    format,
    picks: 6,
    ...patch,
  };
  await renderRecap(
    canvas,
    data,
    options,
    summarizeRecap(data, options),
    "NBA",
  );
  return { texts, canvas, options };
}

test("the pick log lists each pick once, newest first, at one type size", async () => {
  await withStubbedImage(async () => {
    for (const format of ["square", "portrait", "story"] as const) {
      const { texts } = await drawLog(format);
      const stems = LOG_PICKS.map(stem);
      const rows = texts.filter((t) => stems.includes(stem(t.value)));
      assert.equal(rows.length, 6, `${format}: every pick should draw once`);
      // Newest first: the fixture's last entry is its most recent date.
      assert.deepEqual(
        rows.map((r) => stem(r.value)),
        [...stems].reverse(),
        format + ": picks must read newest first",
      );
      assert.deepEqual(
        [...rows].sort((a, b) => a.y - b.y).map((r) => r.value),
        rows.map((r) => r.value),
        format + ": row order must match the drawing order",
      );
      // One size for the whole table. Fitting each row to its own column
      // width would make a long pick smaller than the one above it.
      assert.equal(
        new Set(rows.map((r) => r.size)).size,
        1,
        format + ": rows must share one type size",
      );
      const marks = texts.flatMap((t, at) =>
        ["W", "L", "P"].includes(t.value) ? [at] : [],
      );
      assert.deepEqual(
        marks.map((at) => texts[at]!.value),
        ["P", "L", "W", "P", "L", "W"],
        format + ": each row carries its own result mark",
      );
      // The units are drawn straight after the mark, so a row cannot show
      // one pick's result beside another pick's return.
      assert.deepEqual(
        marks.map((at) => texts[at + 1]!.value),
        ["0U", "-1U", "+0.91U", "0U", "-1U", "+0.91U"],
        format + ": each row carries its own net units",
      );
      for (const head of ["DATE", "PICK", "RESULT", "UNITS"])
        assert(
          texts.some((t) => t.value === head),
          format + ": missing " + head,
        );
      assert(
        texts.some((t) => t.value === "LAST 6 SETTLED PICKS"),
        format + ": the card must say how many picks it lists",
      );
    }
  });
});
test("a pick too long for its column is cut, not shrunk", async () => {
  await withStubbedImage(async () => {
    const { texts } = await drawLog("square");
    const long = texts.find((t) => t.value.startsWith("Shai Gilgeous"));
    assert(long, "the long pick should still draw");
    assert(
      long.value.endsWith("\u2026"),
      "a pick wider than its column is cut with an ellipsis",
    );
    // Short picks are never touched, so the cut is the column's doing.
    assert(texts.some((t) => t.value === "Under 221.5"));
  });
});
test("the pick log fills its frame and clears the footer in every format", async () => {
  await withStubbedImage(async () => {
    for (const format of ["square", "portrait", "story"] as const) {
      const { texts, canvas } = await drawLog(format, {
        picks: RECAP_PICK_LIMIT[format],
      });
      const stems = LOG_PICKS.map(stem);
      const rows = texts.filter((t) => stems.includes(stem(t.value)));
      assert.equal(rows.length, 6, format + ": the window holds six picks");
      const disclaimer = texts.find((t) => t.value.startsWith("Historical"))!;
      const last = Math.max(...rows.map((r) => r.y));
      assert(
        last < disclaimer.y - 40,
        `${format}: the last row sits ${disclaimer.y - last}px above the disclaimer`,
      );
      // A story reserves its bottom ~250px for Instagram's reply bar.
      if (format === "story")
        assert(
          disclaimer.y < canvas.height - 250,
          `story: the disclaimer must clear the reply bar, at ${canvas.height - disclaimer.y}px`,
        );
    }
  });
});
test("a pick log with nothing settled says so instead of drawing an empty table", async () => {
  await withStubbedImage(async () => {
    const { texts } = await drawLog("portrait", {}, sampleData([]));
    assert(texts.some((t) => t.value === "No settled picks in this window"));
    assert(texts.some((t) => t.value === "DATE"));
    assert(!texts.some((t) => ["W", "L", "P"].includes(t.value)));
    // The card still names itself and still carries its footer.
    assert(texts.some((t) => t.value === "PICK LOG"));
    assert(texts.some((t) => t.value.startsWith("Historical")));
  });
});
test("only the performance recap sits on artwork", async () => {
  await withStubbedImage(async () => {
    const requested: Record<string, string[]> = {};
    const data = logData();
    for (const kind of ["performance", "picks", "calendar"] as const) {
      requested[kind] = [];
      const { canvas } = probe();
      const options = {
        ...defaultRecapOptions(data.today),
        kind,
        sport: "NBA",
        period: "all" as const,
      };
      await renderRecap(
        canvas,
        data,
        options,
        summarizeRecap(data, options),
        "NBA",
        undefined,
        async (source: string) => {
          requested[kind]!.push(source);
          throw Error("no artwork in this test");
        },
      );
    }
    // A dense table of small type over a stadium photograph costs
    // legibility and buys nothing, so the log draws flat like the calendar.
    assert(
      requested.performance!.some((source) => source.includes("basketball")),
      "the performance recap asks for its sport artwork",
    );
    assert.deepEqual(requested.picks, []);
    assert.deepEqual(requested.calendar, []);
  });
});

test("a calendar span draws every day once, even across a month boundary", async () => {
  await withStubbedImage(async () => {
    for (const format of ["square", "portrait", "story"] as const) {
      const data = sampleData(
        Array.from({ length: 56 }, (_, i) => {
          const date = new Date(Date.parse("2026-12-08T12:00:00Z"));
          date.setUTCDate(date.getUTCDate() - i);
          return {
            date: date.toISOString().slice(0, 10),
            sport: "NBA",
            outcome: "WIN" as const,
            verified: true,
            units: 1,
            profitUnits: 0.91,
            selection: "Boston Celtics -3.5",
          };
        }),
      );
      const { canvas, texts } = probe();
      const options = {
        ...defaultRecapOptions(data.today),
        kind: "calendar" as const,
        calendarSpan: "56" as const,
        sport: "NBA",
        format,
      };
      const summary = summarizeRecap(data, options);
      assert.equal(summary.days.length, 56);
      await renderRecap(canvas, data, options, summary, "NBA");
      // Every cell draws its own day number. Before this the grid placed a
      // cell by that number rather than by its place in the span, so the
      // second month landed on the first and 25 days never drew at all.
      const numbers = summary.days.map((d) => String(d.day));
      const drawn = texts.filter((t) => numbers.includes(t.value));
      assert.equal(drawn.length, 56, format + ": every day needs a cell");
      // Nine rows of seven: each row shares a baseline, and no two rows do.
      const rows = new Set(drawn.map((t) => t.y));
      assert.equal(rows.size, 9, format + ": 56 days span nine week rows");
      const disclaimer = texts.find((t) => t.value.startsWith("Historical"))!;
      assert(
        Math.max(...drawn.map((t) => t.y)) < disclaimer.y - 40,
        format + ": the last week must clear the footer",
      );
      if (format === "story")
        assert(disclaimer.y < canvas.height - 250, "story reply-bar reserve");
      // The headline is the range, not a month name that would be a lie.
      assert(texts.some((t) => t.value === "OCT 14 – DEC 8 2026"));
      assert(texts.some((t) => t.value === "NBA / CALENDAR RECAP"));
    }
  });
});

const RANK_BEST: RankPlacement = {
  category: "roi",
  window: "30d",
  sport: "ALL",
  rank: 7,
  pool: 112,
  value: 22.4,
  settled: 48,
  record: { w: 30, l: 17, p: 1 },
  units: 18.52,
  roi: 22.4,
  winPct: 63.8,
};
const RANK_SECOND: RankPlacement = {
  category: "winPct",
  window: "all",
  sport: "NBA",
  rank: 14,
  pool: 86,
  value: 58.1,
  settled: 212,
  record: { w: 119, l: 86, p: 7 },
  units: 24.1,
  roi: 11.2,
  winPct: 58.1,
};

async function drawRankCard(
  format: "square" | "portrait" | "story",
  placements: RankPlacement[] = [RANK_BEST, RANK_SECOND],
  patch: Partial<RecapOptions> = {},
) {
  const { canvas, texts } = probe();
  const data = { ...logData(), placements };
  const options = {
    ...defaultRecapOptions(data.today),
    kind: "rank" as const,
    format,
    ...patch,
  };
  await renderRecap(
    canvas,
    data,
    options,
    summarizeRecap(data, options),
    "NBA",
  );
  return { texts, options, data };
}

test("a rank card prints the place, the field it came from and the sample", async () => {
  await withStubbedImage(async () => {
    for (const format of ["square", "portrait", "story"] as const) {
      const { texts } = await drawRankCard(format);
      const values = texts.map((t) => t.value);
      assert(values.includes("#7"), format + ": the place");
      // The pool is what stops "#7" reading as #7 of everyone on earth, and
      // the sample is what stops a ten-pick rank passing as a long record.
      // Both ride inside the dial, under the place itself.
      assert(values.includes("OF 112 RANKED"), format + ": the field size");
      assert(values.includes("48"), format + ": the settled sample");
      assert(values.includes("ROI"), format + ": the category");
      assert(values.includes("PAST 30 DAYS"), format + ": the window");
      // The share is the dial drawn in words: 7 of 112 rounded up, so a
      // reader who only sees the arc and a reader who reads the line agree.
      assert(values.includes("TOP 7% OF THE FIELD"), format + ": the share");
      const disclaimer = texts.find((t) => t.value.startsWith("Historical"))!;
      assert(disclaimer, format + ": the disclaimer still draws");
      if (format === "story")
        assert(disclaimer.y < 1920 - 250, "story reply-bar reserve");
    }
  });
});

test("every figure on a rank card comes from the placement's own board row", async () => {
  await withStubbedImage(async () => {
    // The fixture's own career record differs from the placement's, so a
    // card that read the recap period instead of the board would show it.
    const { texts, data } = await drawRankCard("portrait");
    const values = texts.map((t) => t.value);
    assert(values.includes("30–17–1"), "the board row's record");
    assert(values.includes("+18.52U"), "the board row's units");
    assert(values.includes("+22.4%"), "the board row's ROI");
    const career = data.career;
    assert.notEqual(career.wins, RANK_BEST.record.w);
  });
});

test("a rank card lists the capper's other standings rather than one cherry", async () => {
  await withStubbedImage(async () => {
    const { texts } = await drawRankCard("portrait");
    const values = texts.map((t) => t.value);
    assert(values.includes("ALSO TOP 20"));
    assert(values.includes("#14 of 86"));
    assert(values.includes("Win rate · NBA · All Time"));
    // With only one standing there is nothing to also-list.
    const solo = await drawRankCard("portrait", [RANK_BEST]);
    assert(!solo.texts.map((t) => t.value).includes("ALSO TOP 20"));
  });
});

test("a rank card falls back to the best standing when the chosen one lapses", async () => {
  await withStubbedImage(async () => {
    // The board moves under an open studio: a saved placement can vanish
    // between choosing it and exporting, and the card must not draw blank.
    const { texts } = await drawRankCard("portrait", [RANK_BEST, RANK_SECOND], {
      placement: "roi:7d:NHL",
    });
    const values = texts.map((t) => t.value);
    assert(values.includes("#7"), "falls back to the best standing");
    assert(values.includes("OF 112 RANKED"));
  });
});

test("a rank card draws flat, with no artwork request", async () => {
  await withStubbedImage(async () => {
    const requested: string[] = [];
    const { canvas } = probe();
    const data = { ...logData(), placements: [RANK_BEST] };
    const options = {
      ...defaultRecapOptions(data.today),
      kind: "rank" as const,
      sport: "NBA",
    };
    await renderRecap(
      canvas,
      data,
      options,
      summarizeRecap(data, options),
      "NBA",
      undefined,
      async (source: string) => {
        requested.push(source);
        throw Error("no artwork in this test");
      },
    );
    assert.deepEqual(requested, []);
  });
});

test("the caption states the standing, not the recap's own period", async () => {
  const data = { ...logData(), placements: [RANK_BEST, RANK_SECOND] };
  const options = {
    ...defaultRecapOptions(data.today),
    kind: "rank" as const,
  };
  const caption = recapCaption(
    data,
    options,
    summarizeRecap(data, options),
    "NBA",
  );
  assert.match(caption, /#7 of 112 on the SCL leaderboard/);
  assert.match(caption, /ROI · Past 30 Days/);
  assert.match(caption, /From 48 settled picks/);
});
