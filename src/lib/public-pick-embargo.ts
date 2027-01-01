const MINUTE_MS = 60_000;

/** Paid/public picks stay sealed until 90 minutes after the scheduled start. */
export const PUBLIC_PICK_EMBARGO_MS = 90 * MINUTE_MS;

export type PublicPickEmbargoState = {
  isEmbargoed: boolean;
  embargoedUntil: Date | null;
};

/** Neutral stand-in for every embargoed selection. */
export const HIDDEN_PICK_LABEL = "Pick hidden";

/**
 * The market is part of the sealed pick: display code appends prop labels to
 * the selection, so an unmasked one publishes "Pick hidden Passing Yards".
 */
export function maskPublicPick(
  pick: { selection: string; market: string },
  isEmbargoed: boolean,
): { selection: string; market: string } {
  return isEmbargoed
    ? { selection: HIDDEN_PICK_LABEL, market: "" }
    : { selection: pick.selection, market: pick.market };
}

/**
 * The start a parlay's embargo counts from: its LAST leg, because opening the
 * ticket publishes every leg at once. Counting from the first would reveal
 * legs whose own games have not begun. Any leg without a start (or a ticket
 * without legs) returns null, which keeps a pending parlay sealed.
 */
export function parlayEmbargoStart(
  legs: { eventStartsAt: Date | null }[],
): Date | null {
  let latest: Date | null = null;
  for (const { eventStartsAt } of legs) {
    if (!eventStartsAt) return null;
    if (!latest || eventStartsAt > latest) latest = eventStartsAt;
  }
  return latest;
}

/**
 * A missing start time fails closed while a pick is pending. That prevents an
 * incomplete odds-provider record from leaking a selection before settlement.
 */
export function publicPickEmbargoState(
  pick: { outcome: string; eventStartsAt: Date | null },
  now: Date = new Date(),
): PublicPickEmbargoState {
  if (pick.outcome !== "PENDING") {
    return { isEmbargoed: false, embargoedUntil: null };
  }

  if (!pick.eventStartsAt) {
    return { isEmbargoed: true, embargoedUntil: null };
  }

  const embargoedUntil = new Date(
    pick.eventStartsAt.getTime() + PUBLIC_PICK_EMBARGO_MS,
  );
  return {
    isEmbargoed: now.getTime() < embargoedUntil.getTime(),
    embargoedUntil,
  };
}
