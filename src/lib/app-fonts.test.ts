import { existsSync, readdirSync, readFileSync } from "node:fs";

import assert from "node:assert/strict";
import { describe, it } from "node:test";

const LAYOUT = "src/app/layout.tsx";
const FONT_DIR = "src/app/fonts";

describe("the app's typography ships with the app", () => {
  it("never fetches a family from Google at build time", () => {
    // Three of six builds on 2026-12-15 died inside the Google font loader on
    // a response it could not parse. The bytes are in the repo now; an import
    // added back here reintroduces a third party as a build dependency.
    const layout = readFileSync(LAYOUT, "utf8");
    // The import, not the mention: the comment in layout.tsx names the loader
    // it replaced, and that prose must not read as a regression.
    assert.ok(
      !/from\s+["']next\/font\/google["']/.test(layout),
      "layout.tsx imports next/font/google again",
    );
    assert.match(layout, /from\s+["']next\/font\/local["']/);
  });

  it("declares a file for every weight, and uses every file it ships", () => {
    const layout = readFileSync(LAYOUT, "utf8");
    const referenced = [
      ...layout.matchAll(/path:\s*"\.\/fonts\/([^"]+)"/g),
    ].map((match) => match[1]!);
    // Nine faces: Barlow 400/500/600/700, Barlow Condensed 600/700,
    // Inter 500/600/700.
    assert.equal(referenced.length, 9);

    for (const file of referenced) {
      assert.ok(
        existsSync(`${FONT_DIR}/${file}`),
        `${file} is declared in layout.tsx but not in ${FONT_DIR}`,
      );
    }

    const shipped = readdirSync(FONT_DIR).filter((file) =>
      file.endsWith(".woff2"),
    );
    for (const file of shipped) {
      assert.ok(
        referenced.includes(file),
        `${file} ships but no weight references it`,
      );
    }
  });

  it("keeps the licence beside the fonts it covers", () => {
    // SIL Open Font License 1.1 permits redistribution with the notice.
    const licences = readdirSync(FONT_DIR).filter((file) =>
      file.startsWith("LICENSE-"),
    );
    assert.deepEqual(licences.sort(), [
      "LICENSE-Barlow-Condensed.txt",
      "LICENSE-Barlow.txt",
      "LICENSE-Inter.txt",
    ]);
    for (const licence of licences) {
      assert.match(
        readFileSync(`${FONT_DIR}/${licence}`, "utf8"),
        /SIL Open Font License/i,
      );
    }
  });
});
