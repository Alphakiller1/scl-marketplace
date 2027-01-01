/**
 * Verification-tier presentation + math (pick integrity, see docs/SCL_PICK_INTEGRITY.md).
 *
 * The tier is the single public trust signal on a pick: it's computed from facts at submission
 * (timing, event binding, odds check) and never self-asserted. This module is the one place the
 * UI reads tier labels/copy/tone from, plus the helper that rolls picks up into a per-capper
 * "verified share." Pure + client-safe (no `server-only`, no Prisma value import).
 */

/** Mirrors the Prisma `VerificationTier` enum. */
export type VerificationTier = "AUTO_VERIFIED" | "VERIFIED" | "SELF_REPORTED";

/** Pick tiers that mean the board checked submission timing and price evidence. */
export const BOARD_VERIFIED_TIERS = ["AUTO_VERIFIED", "VERIFIED"] as const;

export type VerificationTierMeta = {
  /** Full label, e.g. for tooltips/legends. */
  label: string;
  /** Compact badge text. */
  short: string;
  /** One-line explanation of what the tier means. */
  description: string;
  /** Visual weight: a real trust signal vs. a neutral "counts, but unverified" marker. */
  tone: "verified" | "muted";
};

export const VERIFICATION_TIER_META: Record<
  VerificationTier,
  VerificationTierMeta
> = {
  AUTO_VERIFIED: {
    label: "Odds Verified Automatically",
    short: "Odds Verified",
    description:
      "Captured automatically from an authorized source, logged pre-game, with odds checked against the market.",
    tone: "verified",
  },
  VERIFIED: {
    label: "Odds Verified",
    short: "Odds Verified",
    description:
      "Logged pre-game against a real event, with the claimed odds checked against the live market.",
    tone: "verified",
  },
  SELF_REPORTED: {
    label: "Recorded Pick",
    short: "Recorded",
    description:
      "A legacy or imported selection stored without an SCL board confirmation. It remains in the public record and grades normally.",
    tone: "muted",
  },
};

/**
 * Legs a recap or leaderboard row may describe, and the number a query
 * reads to find them.
 *
 * One past the limit, so a ticket with more legs than were read identifies
 * itself from the rows that came back. Counting the relation instead meant
 * a second pass over `Play`, which carries no index on `parlayId`: the
 * board paid for two sequential scans where one will do.
 */
export const PARLAY_LEG_LIMIT = 12;
export const PARLAY_LEG_SCAN = PARLAY_LEG_LIMIT + 1;

/**
 * The legs a ticket is allowed to describe. The extra row a query reads
 * exists only to reveal truncation, and must never reach the reporting
 * sport, the slate instant, or anything else a card prints.
 */
export function describedLegs<T>(parlay: { legs: readonly T[] }): T[] {
  return parlay.legs.slice(0, PARLAY_LEG_LIMIT);
}

/** A limited query cannot attest to unseen parlay legs. */
export function allLegsVerified(parlay: {
  legs: readonly { verificationTier: VerificationTier }[];
}) {
  return (
    parlay.legs.length > 0 &&
    parlay.legs.length <= PARLAY_LEG_LIMIT &&
    parlay.legs.every((leg) => isVerifiedTier(leg.verificationTier))
  );
}

/** Account-level Verified badge (profile / identity) — not a pick authenticity claim. */
export const ACCOUNT_VERIFIED_TOOLTIP =
  "Verified Account — identity confirmed and record tracked by SCL. Pick odds and record results are verified separately.";

export function verificationTierMeta(
  tier: VerificationTier,
): VerificationTierMeta {
  return VERIFICATION_TIER_META[tier] ?? VERIFICATION_TIER_META.SELF_REPORTED;
}

/** AUTO_VERIFIED and VERIFIED both clear the trust bar; SELF_REPORTED does not. */
export function isVerifiedTier(tier: VerificationTier): boolean {
  return tier === "VERIFIED" || tier === "AUTO_VERIFIED";
}

/** Share (0–100) of the given picks that carry a verified tier; 0 for an empty list. */
export function computeVerifiedShare(tiers: VerificationTier[]): number {
  if (tiers.length === 0) return 0;
  const verified = tiers.filter(isVerifiedTier).length;
  return (verified / tiers.length) * 100;
}

// ── post-submit receipt (trust ceremony; copy must match decidePickIntegrity) ─

/** Payload returned by createPlay on success — facts from the server decision. */
export type StraightReceipt = {
  /** Only persisted picks can open the owner share preview. */
  receiptId?: string;
  kind: "straight";
  selection: string;
  market: string;
  /** SCL sport key — league mark on post-submit Ticket. */
  sport?: string;
  /** Board side when known — team mark on post-submit Ticket. */
  side?: string | null;
  oddsAmerican: number;
  /** ISO timestamp from the persisted play row when the odds were locked. */
  capturedAt: string;
  loggedPreGame: boolean;
  oddsVerified: boolean;
  tier: VerificationTier;
  /** Stake in units — for Ticket receipt face. */
  units?: number;
  /** Potential win in units at capture (stake × decimal−1). */
  toWinUnits?: number;
  /** Honest move sub-line when selected ≠ captured (M5). */
  moveNote?: string;
  /** Odds API bookmaker key at capture, when known. */
  book?: string | null;
  /**
   * The game, so the confirmation names it.
   *
   * A capper submitting several picks across a slate got back receipts that
   * said only "Under 9" — no date, no matchup — which is the least useful
   * moment to omit them. Both come straight off the confirmed board event that
   * the write already used, so this costs nothing.
   */
  eventLabel?: string | null;
  /** ISO scheduled start of the game this pick is on. */
  eventStartsAt?: string | null;
};

/** One non-written line surfaced on a bulk receipt (PR-5 honesty). */
export type BulkReceiptIssue = {
  kind: "failed" | "suspended";
  selection: string;
  reason: string;
  moveKey?: string;
  market?: string;
};

/** Bulk singles stack (M5 PR-4 / §6.2 + PR-5 failed honesty). */
export type BulkSinglesReceipt = {
  kind: "bulk";
  picks: StraightReceipt[];
  submittedCount: number;
  attemptedCount: number;
  suspendedCount: number;
  suspendedMoveKeys: string[];
  /** Keys of Plays that were written — slip drops these; others stay. */
  writtenMoveKeys: string[];
  /** Positions in the submitted batch that did not write; they stay in the slip. */
  unwrittenIndexes: number[];
  /** Integrity / prep rejects that did not write (distinct from suspended). */
  failedCount: number;
  failed: BulkReceiptIssue[];
  /** Unavailable lines kept in the slip. */
  suspended: BulkReceiptIssue[];
  summaryLine: string;
};

/** Payload returned by createParlay on success — rolled-up leg trust facts. */
export type ParlayReceipt = {
  /** Only persisted picks can open the owner share preview. */
  receiptId?: string;
  kind: "parlay";
  legCount: number;
  combinedOddsAmerican: number;
  /** ISO timestamp from the persisted parlay row when the odds were locked. */
  capturedAt: string;
  allLoggedPreGame: boolean;
  verifiedLegCount: number;
  tiers: VerificationTier[];
  units?: number;
  toWinUnits?: number;
  /** Per-leg move notes when any leg auto-accepted or explicitly accepted a move. */
  moveNotes?: string[];
  /**
   * Book when every priced leg shares one key; null when mixed/unknown → LIVE BOARD.
   */
  book?: string | null;
  /**
   * Earliest leg start — the parlay's own date, matching how ParlayView derives
   * its lifecycle. A parlay spans fixtures, so there is no single matchup to
   * name; the leg list already carries them.
   */
  eventStartsAt?: string | null;
};

export type SubmissionReceipt =
  | StraightReceipt
  | ParlayReceipt
  | BulkSinglesReceipt;

/** Presentation strings for the post-submit confirmation card. */
export type ReceiptCopy = {
  headline: string;
  /** Primary pick/parlay line (selection + odds, or leg count + combined). */
  summary: string;
  /** Market / context line under the summary. */
  context: string | null;
  /** Pre-game / board lock / self-reported status. */
  statusLine: string;
  /** Automatic grading promise — never overclaims market verification. */
  gradingLine: string;
  tone: "verified" | "muted";
};

/** Trust-forward receipt copy from server return facts — no client-side tier guessing. */
export function submissionReceiptCopy(receipt: SubmissionReceipt): ReceiptCopy {
  if (receipt.kind === "bulk") {
    const allVerified =
      receipt.picks.length > 0 &&
      receipt.picks.every((p) => isVerifiedTier(p.tier));
    const issues = receipt.failedCount + receipt.suspendedCount;
    const kept = receipt.unwrittenIndexes.length === issues;
    return {
      headline: issues
        ? `${receipt.submittedCount} of ${receipt.attemptedCount} picks logged`
        : receipt.submittedCount === 1
          ? "Pick logged"
          : `${receipt.submittedCount} picks logged`,
      summary: receipt.summaryLine,
      context: null,
      statusLine: issues
        ? `${issues} ${issues === 1 ? "pick" : "picks"} couldn’t be logged${kept ? " — kept in your slip" : ""}`
        : "Picks logged",
      gradingLine: "Graded automatically after final",
      tone: allVerified && receipt.failedCount === 0 ? "verified" : "muted",
    };
  }

  if (receipt.kind === "straight") {
    const verified = isVerifiedTier(receipt.tier);
    const odds =
      receipt.oddsAmerican > 0
        ? `+${receipt.oddsAmerican}`
        : `${receipt.oddsAmerican}`;
    if (verified) {
      return {
        headline: "Pick logged",
        summary: `${receipt.selection} ${odds}`,
        context: receipt.market,
        statusLine: receipt.loggedPreGame
          ? "Odds captured pre-game"
          : "Logged against a real event",
        gradingLine: "Graded automatically after final",
        tone: "verified",
      };
    }
    return {
      headline: "Pick logged",
      summary: `${receipt.selection} ${odds}`,
      context: receipt.market,
      statusLine: receipt.loggedPreGame
        ? "Selection recorded pre-game"
        : "Selection recorded",
      gradingLine: "Graded automatically after the event settles",
      tone: "muted",
    };
  }

  const odds =
    receipt.combinedOddsAmerican > 0
      ? `+${receipt.combinedOddsAmerican}`
      : `${receipt.combinedOddsAmerican}`;
  const allVerified = receipt.verifiedLegCount === receipt.legCount;
  const noneVerified = receipt.verifiedLegCount === 0;
  const summary = `${receipt.legCount} legs · ${odds}`;

  if (allVerified) {
    return {
      headline: "Parlay logged",
      summary,
      context: null,
      statusLine: receipt.allLoggedPreGame
        ? "All legs locked from the board"
        : "All legs verified against the market",
      gradingLine: "Graded automatically after results settle",
      tone: "verified",
    };
  }
  if (noneVerified) {
    return {
      headline: "Parlay logged",
      summary,
      context: null,
      statusLine: "All legs recorded",
      gradingLine: "Graded automatically after results settle",
      tone: "muted",
    };
  }
  return {
    headline: "Parlay logged",
    summary,
    context: null,
    statusLine: `${receipt.verifiedLegCount} of ${receipt.legCount} legs odds-verified`,
    gradingLine: "Graded automatically after results settle",
    tone: "muted",
  };
}
