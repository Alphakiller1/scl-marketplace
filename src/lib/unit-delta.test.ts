import assert from "node:assert/strict";
import test from "node:test";
import { formatUnitDelta, formatUnits } from "./format";

test("settled deltas sign only nonzero returns at display precision", () => {
  assert.equal(formatUnitDelta(2), "+2.00U");
  assert.equal(formatUnitDelta(-1.5), "-1.50U");
  assert.equal(formatUnitDelta(0), "0.00U");
  assert.equal(formatUnitDelta(-0.001), "0.00U");
  assert.equal(formatUnitDelta(0.001), "0.00U");
  assert.equal(formatUnits(2, true, false), "2U");
});
