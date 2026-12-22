import { NextRequest, NextResponse } from "next/server";

import { revalidatePath, revalidateTag } from "next/cache";
import { afterResponse } from "@/lib/after-response";
import { prisma } from "@/lib/prisma";
import { getGradingHealthReport } from "@/lib/grading-health";
import { pinOddsApiKey } from "@/lib/odds-config";
import { resetOddsKeyPreference } from "@/lib/odds-key-rollover";
import { autoGradePending } from "@/lib/results/auto-grade";
import {
  getGradingResultsProvider,
  getResultsProvider,
} from "@/lib/results/provider";
import { isOvernightGradingRecovery } from "@/lib/results/daily-deadline";
import {
  listAgedOutPendingPlays,
  listManualGradingQueue,
  listOverduePendingParlayLegs,
  listOverduePendingPlays,
  listPriorSlatePendingPlays,
} from "@/lib/results/stuck-plays";

export const maxDuration = 300;

function authorizeCron(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  // A token that can trigger grading and nothing else, for the external
  // scheduler. GitHub throttles the scheduled workflow to roughly one run every
  // three hours, so an outside cron keeps the intended 30-minute cadence; it
  // should never hold the CRON_SECRET that also opens the other admin routes.
  const gradeOnly = process.env.GRADE_CRON_SECRET?.trim();
  const auth = req.headers.get("authorization");

  if (gradeOnly && (auth === gradeOnly || auth === `Bearer ${gradeOnly}`)) {
    return true;
  }
  if (secret) {
    return auth === secret || auth === `Bearer ${secret}`;
  }

  // CRON_SECRET unset — allow local dev with no secret via x-vercel-cron header
  if (req.headers.get("x-vercel-cron") === "1") return true;

  if (process.env.NODE_ENV === "production" || process.env.VERCEL === "1") {
    console.error("[cron/grade] CRON_SECRET is not set in production");
  }
  return false;
}

export async function GET(req: NextRequest) {
  return handle(req);
}

export async function POST(req: NextRequest) {
  return handle(req);
}

async function handle(req: NextRequest) {
  if (!authorizeCron(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // `?async=1` acknowledges at once and grades after the response. External
  // schedulers give up on a request after ~30 seconds and count every non-2xx
  // as a failure (and eventually disable the job), while a run takes 15-30s
  // today and reports 503 whenever anything is overdue. The run's outcome is
  // recorded in GradeJobRun either way; the GitHub workflow keeps the blocking
  // form so its health checks still read the full result.
  if (req.nextUrl.searchParams.get("async") === "1") {
    afterResponse(() => runGrade(req));
    return NextResponse.json({ accepted: true }, { status: 202 });
  }
  return runGrade(req);
}

async function runGrade(req: NextRequest) {
  // A signed owner-triggered run may carry a temporary provider key. Keep it
  // in the request header rather than GitHub/Vercel storage, and reset a warm
  // isolate's preferred-key cursor so a previously exhausted key cannot win.
  const override = req.headers.get("x-scl-odds-key")?.trim();
  if (override) {
    pinOddsApiKey(override);
    resetOddsKeyPreference();
  }

  // Prevent overlapping runs
  const running = await prisma.gradeJobRun.findFirst({
    where: { status: "RUNNING" },
  });
  if (running) {
    const beganAt = running.startedAt ?? running.createdAt;
    const stale = Date.now() - beganAt.getTime() > 10 * 60 * 1_000;
    if (!stale) {
      console.warn("[cron/grade] overlapping run prevented", {
        runId: running.id,
      });
      return NextResponse.json(
        { error: "Run already in progress", runId: running.id },
        { status: 409 },
      );
    }
    await prisma.gradeJobRun.update({
      where: { id: running.id },
      data: {
        status: "FAILED",
        finishedAt: new Date(),
        error: "Recovered stale RUNNING grader lock after 10 minutes",
      },
    });
    console.error("[cron/grade] recovered stale grader lock", {
      runId: running.id,
      beganAt: beganAt.toISOString(),
    });
  }

  const provider = process.env.RESULTS_PROVIDER || "grading-backstops";
  const job = await prisma.gradeJobRun.create({
    data: {
      provider,
      status: "RUNNING",
      skippedByReason: {},
    },
  });

  await prisma.gradeJobRun.update({
    where: { id: job.id },
    data: { startedAt: new Date() },
  });

  try {
    // 3–7 a.m. Eastern: ask every available scores provider, including the
    // full Odds API scores fallback. This is still the same half-hour run;
    // it never fetches prices or changes results without a verified final.
    const recovery = isOvernightGradingRecovery(new Date());
    const result = await autoGradePending(
      recovery ? getResultsProvider() : getGradingResultsProvider(),
    );
    const health = await getGradingHealthReport();

    const stuckPlays =
      (result.skippedByReason?.aged_out ?? 0) > 0
        ? await listAgedOutPendingPlays()
        : [];
    const overduePending = await listOverduePendingPlays();
    const overdueParlayLegs = await listOverduePendingParlayLegs();
    // Manual-only exceptions remain visible separately, and now also fail
    // daily-deadline health after 5 a.m. Eastern. They must be reviewed before
    // 7 a.m.; a successful provider run cannot hide an unfinished slate.
    const manualQueue = await listManualGradingQueue();
    const priorSlatePending = await listPriorSlatePendingPlays();
    const gradeOk =
      health.status !== "UNHEALTHY" &&
      overduePending.length === 0 &&
      overdueParlayLegs.length === 0;

    // Update job run with final stats
    await prisma.gradeJobRun.update({
      where: { id: job.id },
      data: {
        finishedAt: new Date(),
        status: gradeOk ? "SUCCESS" : "FAILED",
        graded: result.graded ?? 0,
        skipped: result.skipped ?? 0,
        parlaysGraded: result.parlaysGraded ?? 0,
        skippedByReason: result.skippedByReason ?? {},
        error: gradeOk
          ? null
          : `${overduePending.length} straight play(s) and ${overdueParlayLegs.length} parlay leg(s) remain pending past expected final time; daily deadline ${health.dailyDeadline.status}: ${health.dailyDeadline.pending} prior-slate play(s) pending (5 a.m. target / 7 a.m. Eastern deadline)`,
        meta: {
          health,
          overduePending: overduePending.length,
          overdueParlayLegs: overdueParlayLegs.length,
          needsManualGrading: manualQueue.length,
          recovery,
          reconciled: result.reconciled ?? null,
        },
      },
    });

    /**
     * `"max"` marks the tag stale instead of expiring it. `{ expire: 0 }` —
     * what this used to pass — is documented as making "the next request to
     * that resource a blocking revalidate/cache miss", so every 15 minutes
     * this cron handed one unlucky visitor the full uncached rebuild of the
     * board. Stale-while-revalidate serves the previous board instantly and
     * refreshes it in the background; `unstable_cache`, which `cachedQuery`
     * wraps, honours that ("if the entry is stale we return it but revalidate
     * the entry in the background").
     *
     * The cost is that a freshly graded result can appear one request later
     * than it does today. That is the staleness these caches already accept
     * via `revalidate: 60`, and the `revalidatePath` calls below still expire
     * the pages themselves, so each page re-renders at once — just against
     * data it no longer has to wait for.
     *
     * `updateTag` is the read-your-writes alternative, but it throws outside a
     * Server Action ("updateTag can only be called from within a Server
     * Action"), so it is not available to this route handler.
     */
    revalidateTag("leaderboard", "max");
    revalidatePath("/admin/grading");
    revalidatePath("/admin/plays");
    revalidatePath("/dashboard");
    revalidatePath("/dashboard/picks");
    revalidatePath("/picks");
    revalidatePath("/leaderboard");
    revalidatePath("/discover");
    revalidatePath("/cappers/[handle]", "page");
    revalidatePath("/");

    if (manualQueue.length > 0) {
      console.warn(
        `[cron/grade] ${manualQueue.length} play(s) need MANUAL grading — ` +
          `auto-grading will never settle these: ` +
          manualQueue
            .map((play) => `${play.id} ${play.sport} ${play.selection}`)
            .join("; "),
      );
    }

    if (health.status === "UNHEALTHY") {
      console.warn(
        `[cron/grade] health=UNHEALTHY pendingPastExpectedFinal=${health.pendingPastExpectedFinal}` +
          ` pendingParlayLegsPastExpectedFinal=${health.pendingParlayLegsPastExpectedFinal}` +
          ` affectedParlaysPastExpectedFinal=${health.affectedParlaysPastExpectedFinal}` +
          ` pendingPast24h=${health.pendingPast24h}` +
          ` cliffRisk=${health.cliffRisk}` +
          ` skippedByReason=${JSON.stringify(result.skippedByReason)}`,
      );
    }

    return NextResponse.json(
      {
        ok: gradeOk,
        runId: job.id,
        ...result,
        health,
        overduePending,
        overdueParlayLegs,
        needsManualGrading: manualQueue,
        priorSlatePending,
        stuckPlays,
      },
      { status: gradeOk ? 200 : 503 },
    );
  } catch (err) {
    console.error("[cron/grade] autoGradePending failed:", err);
    const message = err instanceof Error ? err.message : "Grade job failed";

    await prisma.gradeJobRun.update({
      where: { id: job.id },
      data: {
        finishedAt: new Date(),
        status: "FAILED",
        error: message,
      },
    });

    return NextResponse.json(
      { error: "Grade job failed", message },
      { status: 500 },
    );
  }
}
