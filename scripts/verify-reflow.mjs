import { pathToFileURL } from "node:url";

/**
 * Rendered reflow gate: no public page may scroll sideways, at narrow widths
 * or with text enlarged to 200% (WCAG 1.4.10 / 1.4.4). Needs a running server
 * with populated data; an empty board cannot overflow and proves nothing.
 *
 *   SHOT_BASE=http://localhost:3000 REFLOW_HANDLE=<capper> node scripts/verify-reflow.mjs
 *
 * PLAYWRIGHT_PATH points at a playwright entry file when it is not installed here.
 */
const base = process.env.SHOT_BASE ?? "http://localhost:3000";
const handle = process.env.REFLOW_HANDLE;
const engine = process.env.REFLOW_ENGINE ?? "chromium";
const mod = await import(
  process.env.PLAYWRIGHT_PATH
    ? pathToFileURL(process.env.PLAYWRIGHT_PATH).href
    : "playwright"
);
const launcher = (mod.default ?? mod)[engine];

const routes = [
  "/",
  "/leaderboard?window=90d",
  "/leaderboard/supermax",
  "/discover",
  "/picks",
  "/packages",
  "/honors",
  "/verification",
  "/support",
  "/signup",
  ...(handle ? [`/cappers/${handle}`] : []),
];
const cases = [
  { width: 187, scale: 100 },
  { width: 320, scale: 100 },
  { width: 375, scale: 100 },
  { width: 375, scale: 200 },
  { width: 768, scale: 200 },
  { width: 1280, scale: 100 },
];

const browser = await launcher.launch();
const failures = [];
async function check(route) {
  const page = await browser.newPage();
  try {
    await page.goto(base + route, { waitUntil: "load", timeout: 60_000 });
    await page.waitForTimeout(2500);
    for (const { width, scale } of cases) {
      await page.setViewportSize({ width, height: 812 });
      await page.evaluate((s) => {
        document.documentElement.style.fontSize = `${s}%`;
      }, scale);
      await page.waitForTimeout(250);
      const result = await page.evaluate(() => {
        const root = document.documentElement;
        const limit = root.clientWidth + 1;
        const over = root.scrollWidth - root.clientWidth;
        const culprit = over
          ? [...document.querySelectorAll("body *")]
              .filter((el) => el.getBoundingClientRect().right > limit)
              .filter((el) => {
                for (let p = el.parentElement; p; p = p.parentElement)
                  if (getComputedStyle(p).overflowX !== "visible") return false;
                return true;
              })
              .slice(-3)
              .map((el) => `${el.tagName}.${String(el.className).slice(0, 50)}`)
          : [];
        return { over, culprit };
      });
      if (result.over > 0)
        failures.push(
          `${route} @${width}px text ${scale}%: +${result.over}px ${result.culprit.join(" | ")}`,
        );
    }
  } finally {
    await page.close();
  }
}
// Two pages at a time keeps a dev server responsive.
const queue = [...routes];
await Promise.all(
  [0, 1].map(async () => {
    for (let route = queue.shift(); route; route = queue.shift())
      await check(route);
  }),
);
await browser.close();
if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}
console.log(
  `Reflow OK: ${routes.length} routes x ${cases.length} cases (${engine})`,
);
