import "server-only";

import type { AdminRecapSchedule } from "@/lib/admin-recaps";

/**
 * Social publishing for scheduled recaps.
 *
 * Two things are deliberately true here.
 *
 * 1. No provider is wired. Buffer and Metricool both need an account token
 *    this platform does not hold, so `publishRecap` reports `not_configured`
 *    and the run records that nothing was posted. It never reports a post it
 *    did not make — the same rule the capper studio follows, where the UI
 *    does not claim a post was published.
 * 2. The graphic is drawn on a canvas in the browser. A server run has no
 *    canvas, so a fully automatic post also needs a server-side renderer for
 *    the three admin recap graphics (the honors award route is the existing
 *    precedent). Until both exist, a due schedule produces a *plan*: the
 *    captions and the studio link that reproduces the exact graphic.
 */
export type RecapPublishProvider = "buffer" | "metricool" | "none";

export function recapPublishProvider(): RecapPublishProvider {
  const configured = process.env.RECAP_PUBLISH_PROVIDER?.trim().toLowerCase();
  if (configured === "buffer" || configured === "metricool") return configured;
  return "none";
}

export type RecapPublishPlan = {
  scheduleId: string;
  name: string;
  /** Where the admin opens the exact recap this schedule would post. */
  studioPath: string;
  captionInstagram: string;
  captionX: string;
  rowCount: number;
};

export type RecapPublishOutcome =
  | { status: "not_configured"; plan: RecapPublishPlan; reason: string }
  | { status: "no_rows"; plan: RecapPublishPlan; reason: string }
  | { status: "posted"; plan: RecapPublishPlan; provider: string };

/**
 * Hand a due recap to the configured provider.
 *
 * With no provider the outcome is `not_configured`, and the caller must not
 * stamp the schedule as posted: a schedule that silently marks itself done
 * would go quiet for the rest of the day with nothing published.
 */
export const RECAP_NOT_CONFIGURED_REASON =
  "No social publishing provider is connected. Set RECAP_PUBLISH_PROVIDER and the provider's token, and add a server-side recap renderer, before scheduled posts can go out.";

export async function publishRecap(
  plan: RecapPublishPlan,
): Promise<RecapPublishOutcome> {
  const provider = recapPublishProvider();
  if (provider === "none") {
    return {
      status: "not_configured",
      plan,
      reason: RECAP_NOT_CONFIGURED_REASON,
    };
  }
  // A provider token alone is not enough: the post needs the PNG, and nothing
  // on the server can draw it yet. Refusing here is honest; returning
  // "posted" would put a false record in the schedule list.
  return {
    status: "not_configured",
    plan,
    reason: `${provider} is configured, but scheduled recaps still need a server-side renderer for the graphic. Nothing was posted.`,
  };
}

/** The studio link that reproduces a schedule's graphic for a manual post. */
export function recapStudioPath(schedule: AdminRecapSchedule): string {
  const o = schedule.options;
  const query = new URLSearchParams({
    kind: o.kind,
    window: o.window,
    sport: o.sport,
    metric: o.metric,
    format: o.format,
    ...(o.honorsPeriodKey ? { period: o.honorsPeriodKey } : {}),
    ...(schedule.positiveOnly ? { positive: "1" } : {}),
  });
  return `/admin/recaps?${query.toString()}`;
}
