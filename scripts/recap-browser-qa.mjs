import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

/**
 * Capper recap studio browser QA.
 *
 * Runs against the development-only fixture, so it needs no database and no
 * capper account:
 *   npm run dev
 *   npm run qa:recaps
 *
 * Override the origin with RECAP_QA_BASE. Playwright is not a dependency of
 * this repo (the `shot-*.mjs` scripts assume a global install), so this is a
 * manual gate, not a CI one. It never opens a social handoff.
 */
export async function verifyCapperRecaps(
  page,
  baseURL = process.env.RECAP_QA_BASE ?? "http://localhost:3000",
) {
  await page.goto(`${baseURL}/qa/capper-recaps`);
  await page
    .getByText("Initials used — no profile logo on this account.", {
      exact: true,
    })
    .waitFor();

  // Last month, so the fixture's synthetic results actually fill the grid.
  const now = new Date();
  const anchor = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 15),
  );
  const month = anchor.toISOString().slice(0, 7);
  const monthTitle = new Intl.DateTimeFormat("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(anchor);
  const graphic = `${monthTitle} All sports recap graphic`;

  // Monthly calendar: square export, filename, and the in-progress notice.
  await page
    .getByRole("button", { name: "Monthly calendar", exact: true })
    .click();
  await page.getByLabel("Calendar month", { exact: true }).fill(month);
  await page.getByLabel("Graphic size", { exact: true }).selectOption("square");
  await page.getByRole("img", { name: graphic, exact: true }).waitFor();
  await page
    .getByText("Initials used — no profile logo on this account.", {
      exact: true,
    })
    .waitFor();
  const download = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Download graphic", exact: true })
    .click();
  assert.match(
    (await download).suggestedFilename(),
    new RegExp(`calendar-${month}-square\\.png$`),
  );

  // Every calendar size has to render; the grid is sized from the canvas.
  for (const size of ["portrait", "story"]) {
    await page.getByLabel("Graphic size", { exact: true }).selectOption(size);
    await page.getByRole("img", { name: graphic, exact: true }).waitFor();
    await page
      .getByText("Initials used — no profile logo on this account.", {
        exact: true,
      })
      .waitFor();
  }

  // Performance: sport filter, best-recap discovery, caption toggle parity.
  await page.getByRole("button", { name: "Performance", exact: true }).click();
  await page
    .getByRole("combobox", { name: "Sport", exact: true })
    .selectOption("NBA");
  await page.getByRole("button", { name: "Best ROI", exact: true }).click();
  await page.getByRole("checkbox", { name: "ROI", exact: true }).uncheck();
  assert(
    !(await page
      .getByLabel("Post caption", { exact: true })
      .inputValue()
      .then((s) => s.includes("ROI"))),
  );

  // Owners' round: the date cannot be switched off, and the caption closes
  // with the pitch and a link carrying the recap's own window, so a reader
  // lands on the period the graphic claims.
  assert.equal(
    await page.getByRole("checkbox", { name: "Date", exact: true }).count(),
    0,
    "the date toggle should be gone",
  );
  const caption = await page
    .getByLabel("Post caption", { exact: true })
    .inputValue();
  assert(
    caption.includes("Track your picks, build your record"),
    "caption is missing the pitch",
  );
  assert(
    /\/cappers\/qa-sample\?window=[a-z0-9]+$/.test(caption.trim()),
    `caption link carries no window: ${caption.trim().split("\n").at(-1)}`,
  );
  assert(!caption.includes("(ET)"), "caption still stamps (ET)");
  assert(
    !caption.includes("undated legacy totals excluded"),
    "caption still carries the removed coverage note",
  );

  // Saved captures survive a reload and every share dialog opens.
  await page.getByRole("button", { name: "Save capture", exact: true }).click();
  await page
    .getByText("Capture saved on this device", { exact: true })
    .waitFor();
  await page.getByRole("tab", { name: "Saved captures", exact: true }).click();
  await page.getByRole("article").first().waitFor();
  await page.reload();
  await page.getByRole("tab", { name: "Saved captures", exact: true }).click();
  await page.getByRole("article").first().waitFor();
  for (const name of ["Instagram", "X / Twitter", "Messages"]) {
    await page
      .getByRole("article")
      .first()
      .getByRole("button", { name, exact: true })
      .click();
    await page
      .getByRole("dialog", { name: `Share to ${name}`, exact: true })
      .waitFor();
    await page.getByRole("button", { name: "Close", exact: true }).click();
  }

  // Removal is undoable, because a capture can be the only copy.
  const captures = await page.getByRole("article").count();
  await page
    .getByRole("article")
    .first()
    .getByRole("button", { name: "Remove", exact: true })
    .click();
  await page.getByText("Capture removed", { exact: true }).waitFor();
  assert.equal(await page.getByRole("article").count(), captures - 1);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await page.getByText("Capture restored", { exact: true }).waitFor();
  assert.equal(await page.getByRole("article").count(), captures);

  // Invalid custom ranges block every export path.
  await page.getByRole("tab", { name: "Recap generator", exact: true }).click();
  await page.getByLabel("Timeframe", { exact: true }).selectOption("custom");
  const day = (back) =>
    new Date(Date.now() - back * 86400000).toISOString().slice(0, 10);
  await page.getByLabel("Start date", { exact: true }).fill(day(1));
  await page.getByLabel("End date", { exact: true }).fill(day(8));
  await page
    .getByRole("alert")
    .filter({ hasText: "Choose a valid start and end date" })
    .waitFor();
  for (const name of ["Download graphic", "Save capture"])
    assert(
      await page.getByRole("button", { name, exact: true }).isDisabled(),
      `${name} must be disabled while the range is invalid`,
    );

  await page.setViewportSize({ width: 375, height: 812 });
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  );
  await page.setViewportSize({ width: 1280, height: 800 });
}

async function main() {
  const { chromium } = await import("playwright");
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({
      viewport: { width: 1280, height: 800 },
    });
    await verifyCapperRecaps(page);
    console.log("capper recap studio QA passed");
  } finally {
    await browser.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  await main();
