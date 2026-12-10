import assert from "node:assert/strict";
import test from "node:test";
import { renderRecap, RECAP_DIMENSIONS } from "@/lib/recap-graphic";
import {
  defaultRecapOptions,
  summarizeRecap,
  type RecapData,
} from "@/lib/recaps";
import { computeCapperStats } from "@/lib/stats";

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
      name: "Sample",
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
        },
      ],
      career: computeCapperStats([]),
      careerBySport: [],
      hasLegacy: false,
    };
    for (const kind of ["performance", "calendar"] as const)
      for (const format of ["square", "portrait", "story"] as const) {
        const texts: { value: string; y: number; size: number }[] = [],
          images: number[][] = [];
        const state = { font: "", letterSpacing: "0px" };
        const sizeOf = (font: string) =>
          Number(/(\d+)px/.exec(font)?.[1] ?? 16);
        const context = new Proxy(
          {
            fillText: (value: string, _x: number, y: number) =>
              texts.push({ value, y, size: sizeOf(state.font) }),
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
          "<svg/>",
        );
        assert.equal(result.usedFallback, true);
        assert.deepEqual(
          [canvas.width, canvas.height],
          RECAP_DIMENSIONS[format],
        );
        // Two photo halves plus the logo; the gold plaque tiles are gone,
        // the stat plates are drawn from tokens now.
        assert.equal(images.length, kind === "calendar" ? 1 : 3);
        const logo = images[kind === "calendar" ? 0 : 2];
        assert(logo[2] >= 96);
        assert.equal(logo[2], 2 * logo[3]);
        const watermark = texts.find(
          (t) => t.value === "SCL · www.sportscappersleaderboard.com",
        )!;
        assert(watermark.y > canvas.height * 0.2);
        assert(watermark.y < canvas.height * 0.5);
        const verification = texts.find(
          (t) => t.value === "Independently verified at",
        )!;
        const brand = texts.find(
          (t) => t.value === "SPORTS CAPPERS LEADERBOARD",
        )!;
        const url = texts.find(
          (t) => t.value === "www.sportscappersleaderboard.com",
        )!;
        const disclaimer = texts.find(
          (t) =>
            t.value ===
            "Historical SCL-tracked results. Past performance does not guarantee future results.",
        )!;
        assert(
          verification.y < brand.y && brand.y < url.y && url.y < disclaimer.y,
        );
        assert(
          !texts.some((t) => t.value.includes("pending and void excluded")),
        );
        if (kind === "calendar") {
          // Labelled columns, month/year header, and real clearance - not the
          // one-pixel margin the fixed-step grid used to leave on square.
          const record = texts.find((t) => t.value === "RECORD")!;
          const value = texts.find((t) => t.value === "1–0–0")!;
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
          assert(
            texts.some((t) => t.value === "AUGUST") &&
              texts.some((t) => t.value === "2026"),
            `${format}: calendar header must read month then year`,
          );
          const weekday = texts.find((t) => t.value === "SUN")!;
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
          "<svg/>",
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
          "<svg/>",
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
      "<svg/>",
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
});

test("an oversized panel value shrinks to fit instead of being condensed", async () => {
  await withStubbedImage(async () => {
    const data = sampleData([
      {
        date: "2026-12-01",
        sport: "NCAAB",
        outcome: "WIN",
        verified: true,
        units: 1,
        profitUnits: 0.91,
      },
    ]);
    const sizes: Record<string, number> = {};
    for (const [sport, label, shown] of [
      ["NBA", "NBA", "NBA"],
      ["NCAAB", "NCAA Basketball", "NCAAB"],
      ["ALL", "All sports", "ALL"],
      ["MMA", "MMA / UFC", "MMA / UFC"],
    ] as const) {
      const { canvas, texts } = probe();
      const base = defaultRecapOptions(data.today);
      // Date off, so the headline does not name the sport and the SPORT
      // panel is the one that renders.
      const options = {
        ...base,
        sport,
        visible: { ...base.visible, date: false },
      };
      await renderRecap(
        canvas,
        data,
        options,
        summarizeRecap(data, options),
        label,
        "<svg/>",
      );
      assert.equal(
        texts.some((t) => t.value === shown),
        true,
        `${label} should reach the panel as ${shown}`,
      );
      const rendered = texts.find((t) => t.value === shown)!;
      sizes[shown] = rendered.size;
      // 376px is the panel's text box; the drawn string must land inside it.
      assert(
        shown.length * rendered.size * 0.78 <= 376,
        `${shown} still overflows the panel at ${rendered.size}px`,
      );
      assert(
        rendered.size >= 35,
        `${shown} shrank past the legibility floor at ${rendered.size}px`,
      );
    }
    assert(
      sizes["MMA / UFC"] < sizes["NBA"],
      "a label too wide for the panel should render smaller, not condensed",
    );
    assert.equal(sizes["NCAAB"], sizes["NBA"], "short keys keep the base size");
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
          "<svg/>",
        );
        const where = `${month}/${format}`;
        const value = texts.find((t) => t.value === "1–0–0")!;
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

test("a sport already named in the headline gives its panel to win rate", async () => {
  await withStubbedImage(async () => {
    const data = sampleData(
      ["WIN", "WIN", "LOSS"].map((outcome, i) => ({
        date: `2026-12-0${i + 1}`,
        sport: "NBA",
        outcome: outcome as "WIN" | "LOSS",
        verified: true,
        units: 1,
        profitUnits: outcome === "WIN" ? 0.91 : -1,
      })),
    );
    const base = defaultRecapOptions(data.today);

    const named = probe();
    const withDate = { ...base, sport: "NBA" };
    await renderRecap(
      named.canvas,
      data,
      withDate,
      summarizeRecap(data, withDate),
      "NBA",
      "<svg/>",
    );
    assert(
      named.texts.some((t) => t.value === "WIN RATE"),
      "a named sport should surface win rate instead of repeating itself",
    );
    assert.equal(
      named.texts.filter((t) => t.value === "NBA").length,
      0,
      "the sport belongs in the headline, not also in a panel",
    );
    assert(
      named.texts.some((t) => t.value === "66.7%"),
      "win rate should be wins over decided picks",
    );

    // All-sports keeps the SPORT panel, where the value still carries meaning.
    const all = probe();
    const everySport = { ...base, sport: "ALL" };
    await renderRecap(
      all.canvas,
      data,
      everySport,
      summarizeRecap(data, everySport),
      "All sports",
      "<svg/>",
    );
    assert(
      all.texts.some((t) => t.value === "ALL"),
      "all-sports recaps keep the SPORT panel",
    );
    assert(!all.texts.some((t) => t.value === "WIN RATE"));
  });
});
