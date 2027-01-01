import assert from "node:assert/strict";
import test from "node:test";

import { fromEtInput, toEtInput } from "@/lib/et-day";

test("an Eastern wall-clock choice becomes the right instant", () => {
  assert.equal(
    fromEtInput("2027-01-01T19:30")?.toISOString(),
    "2027-01-02T00:30:00.000Z",
  );
  assert.equal(
    fromEtInput("2027-07-04T12:00")?.toISOString(),
    "2027-07-04T16:00:00.000Z",
  );
});

test("the editor shows back the time that was chosen", () => {
  for (const value of ["2027-01-01T00:00", "2027-07-04T23:45"]) {
    assert.equal(toEtInput(fromEtInput(value)!), value);
  }
});

test("a time that does not exist is refused", () => {
  // Clocks jump from 2:00 to 3:00 on March 14, 2027.
  assert.equal(fromEtInput("2027-03-14T02:30"), null);
  assert.equal(fromEtInput("tomorrow"), null);
});
