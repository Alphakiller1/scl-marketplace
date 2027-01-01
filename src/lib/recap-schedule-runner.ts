import "server-only";

import {
  adminRecapCaptions,
  etMinuteOfDay,
  resolveAdminRecapOptions,
  scheduleCaptionX,
  scheduleIsDue,
  scheduleRows,
  type AdminRecapSchedule,
} from "@/lib/admin-recaps";
import { etYmd } from "@/lib/et-day";
import { sportLabel } from "@/lib/legacy-sport-records";
import { prisma } from "@/lib/prisma";
import { getAdminRecapPayload } from "@/lib/queries/admin-recaps";
import {
  getRecapSchedules,
  toAdminRecapSchedule,
  type RecapScheduleRecord,
} from "@/lib/queries/recap-schedules";
import {
  publishRecap,
  recapPublishProvider,
  recapStudioPath,
  RECAP_NOT_CONFIGURED_REASON,
  type RecapPublishOutcome,
} from "@/lib/recap-publisher";

export type RecapScheduleRunResult = {
  ok: boolean;
  etDay: string;
  etMinute: number;
  provider: string;
  considered: number;
  due: number;
  outcomes: RecapScheduleOutcome[];
};

export type RecapScheduleOutcome = {
  scheduleId: string;
  name: string;
  status: RecapPublishOutcome["status"];
  detail: string;
  /** Set only when a provider posted and reported a permalink. */
  url?: string;
};

/**
 * Fire every schedule that is due for this ET day and minute.
 *
 * A schedule is only stamped as posted when a provider actually posted it.
 * Anything else leaves `lastPostedDay` alone so the next run tries again, and
 * writes the reason to `lastError` where the Recaps tab shows it.
 */
export async function runRecapSchedules(
  now = new Date(),
): Promise<RecapScheduleRunResult> {
  const etDay = etYmd(now);
  const etMinute = etMinuteOfDay(now);
  const provider = recapPublishProvider();
  const { schedules, failed } = await getRecapSchedules();

  const due = schedules.filter((schedule) =>
    scheduleIsDue(schedule, etDay, etMinute, schedule.lastPostedDay),
  );

  const outcomes: RecapScheduleRunResult["outcomes"] = [];
  for (const schedule of due) {
    outcomes.push(
      provider === "none"
        ? await skipUnconfigured(schedule)
        : await runOne(schedule, etDay, now),
    );
  }

  return {
    ok: !failed,
    etDay,
    etMinute,
    provider,
    considered: schedules.length,
    due: due.length,
    outcomes,
  };
}

/**
 * A due schedule with no provider wired stays due for the rest of the day, so
 * the 15-minute cron would rebuild its whole leaderboard every run and post
 * nothing. The answer does not depend on the board, so do not read it, and
 * write the reason only when it changes: this database already carries the
 * site's row volume, and a loop that reads and writes hourly for no output is
 * exactly the kind that goes unnoticed.
 */
async function skipUnconfigured(
  schedule: RecapScheduleRecord,
): Promise<RecapScheduleOutcome> {
  if (schedule.lastError !== RECAP_NOT_CONFIGURED_REASON) {
    await note(schedule.id, null, RECAP_NOT_CONFIGURED_REASON);
  }
  return {
    scheduleId: schedule.id,
    name: schedule.name,
    status: "not_configured",
    detail: RECAP_NOT_CONFIGURED_REASON,
  };
}

async function runOne(
  stored: RecapScheduleRecord,
  etDay: string,
  now: Date,
): Promise<RecapScheduleOutcome> {
  // Resolved once, so the board, the graphic, the caption and its link all
  // name the same period on the first day of a month, quarter or year.
  const schedule = {
    ...stored,
    options: resolveAdminRecapOptions(stored.options, etDay),
  };
  const base = { scheduleId: schedule.id, name: schedule.name };
  try {
    const payload = await getAdminRecapPayload({
      window: schedule.options.window,
      sport: schedule.options.sport,
      metric: schedule.options.metric,
      honorsPeriodKey: schedule.options.honorsPeriodKey,
      now,
    });
    const rows = scheduleRows(payload.rows, schedule);
    const honors = payload.honors;
    const count =
      schedule.options.kind === "honors" ? honors.length : rows.length;

    const label =
      schedule.options.sport === "ALL"
        ? "All sports"
        : sportLabel(schedule.options.sport);
    const data = {
      today: payload.today,
      rows,
      honors,
      honorsPeriodLabel: payload.honorsPeriodLabel,
    };
    const generated = adminRecapCaptions(
      data,
      schedule.options,
      label,
      now,
      schedule.includeLink,
    );

    const plan = {
      scheduleId: schedule.id,
      name: schedule.name,
      studioPath: recapStudioPath(schedule),
      captionInstagram: schedule.captionInstagram.trim() || generated.instagram,
      captionX: scheduleCaptionX(schedule, generated.x),
      rowCount: count,
      render: {
        data,
        options: schedule.options,
        sportLabel: label,
      },
    };

    // An empty board is not a failure to report as one, but it is never a
    // post: a recap card with no cappers on it says nothing.
    const outcome: RecapPublishOutcome =
      count === 0
        ? {
            status: "no_rows",
            plan,
            reason: schedule.positiveOnly
              ? "No capper on this board is positive in both units and ROI, so there was nothing to post."
              : "This board has no qualifying cappers, so there was nothing to post.",
          }
        : await publishRecap(plan);

    const detail = outcome.status === "posted" ? "Posted." : outcome.reason;
    await note(schedule.id, outcome.status === "posted" ? etDay : null, detail);
    return {
      ...base,
      status: outcome.status,
      detail,
      ...(outcome.status === "posted" && outcome.url
        ? { url: outcome.url }
        : {}),
    };
  } catch (error) {
    const detail = error instanceof Error ? error.message : "Run failed";
    console.error("[recap-schedules] run failed", schedule.id, error);
    await note(schedule.id, null, detail);
    return { ...base, status: "not_configured" as const, detail };
  }
}

/**
 * Run one schedule now, whatever the clock says.
 *
 * This is the Recaps tab's "Run now": an owner who has just wired a provider
 * should not have to backdate a posting time and wait for the next cron tick
 * to find out whether it works. Due-ness is deliberately the only thing
 * skipped — an inactive schedule, an empty board and a missing provider all
 * behave exactly as they would at the scheduled minute, because the point of
 * the button is to rehearse the real run rather than a privileged one.
 *
 * A successful run stamps `lastPostedDay`, so the cron will not post the same
 * recap again later the same ET day.
 */
export async function runRecapScheduleNow(
  id: string,
  now = new Date(),
): Promise<RecapScheduleOutcome | null> {
  const row = await prisma.recapSchedule.findUnique({ where: { id } });
  if (!row) return null;

  const schedule: RecapScheduleRecord = {
    ...toAdminRecapSchedule(row),
    lastPostedDay: row.lastPostedDay,
    lastError: row.lastError,
  };

  return recapPublishProvider() === "none"
    ? await skipUnconfigured(schedule)
    : await runOne(schedule, etYmd(now), now);
}

/** Record the attempt. `postedDay` is only set on a real post. */
async function note(id: string, postedDay: string | null, detail: string) {
  try {
    await prisma.recapSchedule.update({
      where: { id },
      data: {
        lastError: detail,
        ...(postedDay
          ? { lastPostedDay: postedDay, lastPostedAt: new Date() }
          : {}),
      },
    });
  } catch (error) {
    console.error("[recap-schedules] could not record outcome", id, error);
  }
}

export type { AdminRecapSchedule };
