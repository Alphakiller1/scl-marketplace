/**
 * What a finished campaign's status means.
 *
 * Pure rules, no DB — the counts come from one rollup query in
 * `broadcast-queue.ts` and the decision is unit-tested here.
 *
 * The distinction the report has to make is between mail that never left and
 * mail that left and was refused for a reason that will not change. A soft
 * bounce is neither: it is a full mailbox or a greylisting defer, Brevo retries
 * it, and the address stays in the audience. Counting one as a campaign failure
 * put 17 of SCL's 20 campaigns under `PARTIAL_FAILED` — including one that
 * reached 218 inboxes and was opened 65 times with four soft bounces — so the
 * label stopped saying anything, and a campaign that genuinely half-failed read
 * exactly like one that worked.
 */

export type BroadcastRollup = {
  /** Rows still waiting for a worker. Zero means the send is over. */
  queued: number;
  /** Sends SCL or Brevo refused outright: the message never left. */
  failed: number;
  /**
   * Bounces that will not resolve themselves — hard bounce, blocked, invalid.
   * A soft bounce is excluded: see the note above.
   */
  permanentBounces: number;
};

export type BroadcastStatus =
  | "QUEUED"
  | "PROCESSING"
  | "COMPLETED"
  | "PARTIAL_FAILED"
  | "CANCELLED";

/**
 * @param current The stored status; `CANCELLED` is never overwritten.
 * @param fromWorker Only the worker may move a campaign back to `QUEUED`; a
 * webhook arriving mid-run must not release the worker's claim.
 */
export function broadcastStatusFromRollup(
  counts: BroadcastRollup,
  current: BroadcastStatus,
  { fromWorker = false }: { fromWorker?: boolean } = {},
): BroadcastStatus {
  if (current === "CANCELLED") return "CANCELLED";
  if (counts.queued > 0) return fromWorker ? "QUEUED" : current;
  return counts.failed + counts.permanentBounces > 0
    ? "PARTIAL_FAILED"
    : "COMPLETED";
}
