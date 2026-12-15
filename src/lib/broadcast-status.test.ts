import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { broadcastStatusFromRollup } from "@/lib/broadcast-status";

const none = { queued: 0, failed: 0, permanentBounces: 0 };

describe("what a finished campaign's status means", () => {
  it("does not call a campaign failed over a soft bounce", () => {
    // The 2026-12-14 send: 218 delivered, 65 opened, 4 soft bounces. Brevo
    // retries those and the addresses stay in the audience.
    assert.equal(
      broadcastStatusFromRollup({ ...none }, "PROCESSING"),
      "COMPLETED",
    );
  });

  it("calls it partly failed when mail never left, or cannot be delivered", () => {
    assert.equal(
      broadcastStatusFromRollup({ ...none, failed: 1 }, "PROCESSING"),
      "PARTIAL_FAILED",
    );
    assert.equal(
      broadcastStatusFromRollup({ ...none, permanentBounces: 1 }, "PROCESSING"),
      "PARTIAL_FAILED",
    );
  });

  it("leaves a running campaign alone unless the worker says otherwise", () => {
    // A webhook arriving mid-run must not release the worker's claim.
    assert.equal(
      broadcastStatusFromRollup({ ...none, queued: 2 }, "PROCESSING"),
      "PROCESSING",
    );
    assert.equal(
      broadcastStatusFromRollup({ ...none, queued: 2 }, "PROCESSING", {
        fromWorker: true,
      }),
      "QUEUED",
    );
  });

  it("never revives a cancelled campaign", () => {
    assert.equal(
      broadcastStatusFromRollup({ ...none }, "CANCELLED"),
      "CANCELLED",
    );
    assert.equal(
      broadcastStatusFromRollup({ ...none, failed: 3 }, "CANCELLED"),
      "CANCELLED",
    );
  });
});
