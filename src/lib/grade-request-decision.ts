import "server-only";

import { sendGradeRequestDecisionEmail } from "@/lib/email";
import type { GradeRequestDecision } from "@/lib/grade-request-decision-email";
import { prisma } from "@/lib/prisma";

/**
 * Tell the cappers behind these requests what SCL decided.
 *
 * Both closing paths funnel through here — the admin queue's Resolve/Decline
 * and the auto-close a correction triggers — because the owner-reported gap was
 * that neither sent anything: a void was applied, the capper's record changed,
 * and the only way they learned of it was by opening My Picks.
 *
 * Never throws, and is always called after the close has committed. The
 * decision is the thing that must not fail; an email that does not go out is a
 * logged line, not a rolled-back correction.
 *
 * The result is read now rather than passed in, so it is the outcome the
 * correction actually left on record, not the one the caller expected.
 */
export async function notifyGradeRequestDecisions(
  requestIds: readonly string[],
  decision: GradeRequestDecision,
): Promise<void> {
  const ids = [...new Set(requestIds)];
  if (ids.length === 0) return;
  try {
    const requests = await prisma.gradeRequest.findMany({
      where: { id: { in: ids } },
      select: {
        id: true,
        type: true,
        pickSummary: true,
        resolutionNote: true,
        resolvedAt: true,
        capper: {
          select: {
            user: {
              select: { username: true, displayName: true, email: true },
            },
          },
        },
        play: { select: { outcome: true, profitUnits: true } },
        parlay: { select: { outcome: true, profitUnits: true } },
      },
    });
    for (const request of requests) {
      // A parlay-leg request names a play inside a ticket; the capper's result
      // is the ticket's, so the parent wins where both are present.
      const settled = request.parlay ?? request.play;
      await sendGradeRequestDecisionEmail({
        requestId: request.id,
        type: request.type,
        decision,
        capper: {
          handle: request.capper.user.username,
          displayName: request.capper.user.displayName,
          email: request.capper.user.email,
        },
        pickSummary: request.pickSummary,
        resolutionNote: request.resolutionNote,
        outcome: settled?.outcome ?? null,
        profitUnits:
          settled?.profitUnits == null ? null : Number(settled.profitUnits),
        decidedAt: request.resolvedAt ?? new Date(),
      });
    }
  } catch (error) {
    console.error("[grade-requests] decision email failed", { error, ids });
  }
}
