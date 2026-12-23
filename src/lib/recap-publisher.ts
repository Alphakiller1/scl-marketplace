import "server-only";

import type { AdminRecapRenderInput } from "@/lib/admin-recap-graphic";
import type { AdminRecapSchedule } from "@/lib/admin-recaps";
import { renderAdminRecapServer } from "@/lib/og/recap-canvas-server";
import { postRecapToX, xConfigured } from "@/lib/x-client";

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
export type RecapPublishProvider = "x" | "buffer" | "metricool" | "none";

export function recapPublishProvider(): RecapPublishProvider {
  const configured = process.env.RECAP_PUBLISH_PROVIDER?.trim().toLowerCase();
  if (configured === "x") return "x";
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
  /**
   * Everything needed to draw the graphic on the server. Carried on the plan
   * so a scheduled post renders the same artwork the studio shows, rather
   * than posting a caption with nothing attached.
   */
  render: AdminRecapRenderInput;
};

export type RecapPublishOutcome =
  | { status: "not_configured"; plan: RecapPublishPlan; reason: string }
  | { status: "no_rows"; plan: RecapPublishPlan; reason: string }
  | {
      status: "posted";
      plan: RecapPublishPlan;
      provider: string;
      url?: string;
    };

/**
 * Hand a due recap to the configured provider.
 *
 * With no provider the outcome is `not_configured`, and the caller must not
 * stamp the schedule as posted: a schedule that silently marks itself done
 * would go quiet for the rest of the day with nothing published.
 */
export const RECAP_NOT_CONFIGURED_REASON =
  "No social publishing provider is connected. Set RECAP_PUBLISH_PROVIDER=x and the X client credentials, and seed the X connection, before scheduled posts can go out.";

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
  if (provider === "x") {
    if (!xConfigured()) {
      return {
        status: "not_configured",
        plan,
        reason:
          "X is selected but X_CLIENT_ID / X_CLIENT_SECRET are not set. Nothing was posted.",
      };
    }
    let png: Buffer;
    try {
      ({ png } = await renderAdminRecapServer(plan.render));
    } catch (error) {
      const reason = error instanceof Error ? error.message : "render failed";
      console.error(
        "[recap-publish] server render failed",
        plan.scheduleId,
        error,
      );
      return {
        status: "not_configured",
        plan,
        reason: `The recap graphic could not be drawn, so nothing was posted: ${reason}`,
      };
    }
    const result = await postRecapToX({ text: plan.captionX, png });
    if (!result.ok) {
      return {
        status: "not_configured",
        plan,
        // `needsReauthorize` is the one an owner has to act on, so it is said
        // in words rather than left as a provider error code.
        reason: result.needsReauthorize
          ? `${result.error} The X connection must be re-authorized in the developer portal before recaps can post.`
          : result.error,
      };
    }
    return { status: "posted", plan, provider: "x", url: result.url };
  }
  // Buffer and Metricool were never wired: both need an account token this
  // platform does not hold. Refusing here is honest; returning "posted" would
  // put a false record in the schedule list.
  return {
    status: "not_configured",
    plan,
    reason: `${provider} is not connected. Nothing was posted.`,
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
