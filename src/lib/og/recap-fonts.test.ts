import assert from "node:assert/strict";
import test from "node:test";

import { translateRecapFont } from "@/lib/og/recap-fonts";

/**
 * `@napi-rs/canvas` resolves a family but ignores the weight in `ctx.font`,
 * so every face drew at one weight and the graphic lost the 700/500 contrast
 * it is built on. Each weight is registered under its own alias instead, and
 * this is the rewrite that points at it.
 */
test("a weighted sentinel font resolves to that weight's own face", () => {
  assert.equal(
    translateRecapFont("700 48px SCLFACE-display"),
    "48px SCLRecap-display-700",
  );
  assert.equal(
    translateRecapFont("500 22px SCLFACE-data"),
    "22px SCLRecap-data-500",
  );
  assert.equal(
    translateRecapFont("400 19px SCLFACE-ui"),
    "19px SCLRecap-ui-400",
  );
});

test("a fractional size survives the rewrite", () => {
  assert.equal(
    translateRecapFont("600 25.5px SCLFACE-ui"),
    "25.5px SCLRecap-ui-600",
  );
});

test("a weight the face does not ship steps down, never synthesises", () => {
  // display ships 600 and 700 only; 900 must not become a faux-bold 700 by
  // the renderer's own invention — it steps to the heaviest real face.
  assert.equal(
    translateRecapFont("900 40px SCLFACE-display"),
    "40px SCLRecap-display-700",
  );
  // Below the lightest real weight, take the lightest rather than nothing.
  assert.equal(
    translateRecapFont("300 40px SCLFACE-display"),
    "40px SCLRecap-display-600",
  );
});

test("a font the renderer did not build is left alone", () => {
  // The studio's own stacks must pass through untouched if this ever runs
  // against a browser canvas.
  assert.equal(translateRecapFont("700 48px Barlow, Arial, sans-serif"), null);
  assert.equal(translateRecapFont("italic 48px SCLFACE-ui"), null);
  assert.equal(translateRecapFont(""), null);
});
