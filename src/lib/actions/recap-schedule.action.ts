"use server";
import { revalidatePath } from "next/cache";

import { parseMinuteOfDay } from "@/lib/admin-recaps";
import { prisma } from "@/lib/prisma";
import { runRecapScheduleNow } from "@/lib/recap-schedule-runner";
import {
  recapScheduleInputSchema,
  type RecapScheduleInput,
} from "@/lib/schemas/recap-schedule.schema";
import { requireAdmin } from "@/lib/session";

type Result = { ok: true } | { ok: false; error: string };

const STORAGE_ERROR =
  "Recap schedule storage is unavailable. Apply the database migration first.";

/** Creates a schedule, or updates the one the input names. */
export async function saveRecapScheduleAction(
  input: RecapScheduleInput,
): Promise<Result> {
  const admin = await requireAdmin();
  const parsed = recapScheduleInputSchema.safeParse(input);
  if (!parsed.success)
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Check the schedule.",
    };

  const value = parsed.data;
  const minuteOfDayEt = parseMinuteOfDay(value.time);
  if (minuteOfDayEt === null)
    return { ok: false, error: "Choose a posting time." };

  const data = {
    name: value.name,
    active: value.active,
    cadence: value.cadence,
    weekday: value.weekday,
    dayOfMonth: value.dayOfMonth,
    minuteOfDayEt,
    startsOn: value.startsOn || null,
    endsOn: value.endsOn || null,
    options: value.options,
    captionInstagram: value.captionInstagram,
    captionX: value.captionX,
    positiveOnly: value.positiveOnly,
    includeLink: value.includeLink,
  };

  try {
    if (value.id) {
      await prisma.recapSchedule.update({ where: { id: value.id }, data });
    } else {
      await prisma.recapSchedule.create({
        data: { ...data, createdById: admin.id },
      });
    }
    revalidatePath("/admin/recaps");
    return { ok: true };
  } catch (error) {
    console.error("[recap-schedules] save failed", error);
    return { ok: false, error: STORAGE_ERROR };
  }
}

/** Pauses or resumes a schedule without losing its captions. */
export async function setRecapScheduleActiveAction(
  id: string,
  active: boolean,
): Promise<Result> {
  await requireAdmin();
  if (!id) return { ok: false, error: "Unknown schedule." };
  try {
    await prisma.recapSchedule.update({ where: { id }, data: { active } });
    revalidatePath("/admin/recaps");
    return { ok: true };
  } catch (error) {
    console.error("[recap-schedules] toggle failed", error);
    return { ok: false, error: STORAGE_ERROR };
  }
}

export async function deleteRecapScheduleAction(id: string): Promise<Result> {
  await requireAdmin();
  if (!id) return { ok: false, error: "Unknown schedule." };
  try {
    await prisma.recapSchedule.delete({ where: { id } });
    revalidatePath("/admin/recaps");
    return { ok: true };
  } catch (error) {
    console.error("[recap-schedules] delete failed", error);
    return { ok: false, error: STORAGE_ERROR };
  }
}

export type RunNowResult =
  | { ok: true; status: "posted"; detail: string; url?: string }
  | { ok: false; status: "no_rows" | "not_configured"; detail: string }
  | { ok: false; status: "error"; detail: string };

/**
 * Post a schedule now rather than waiting for its slot.
 *
 * Owners wire a provider and then want to know, in one click, whether a real
 * post comes out the other end. The alternative this replaces was backdating a
 * posting time and waiting up to fifteen minutes for the cron — which also
 * burned the schedule's one post for the ET day on a test.
 *
 * The outcome is reported exactly as the cron would record it, including the
 * reasons that are not failures: an empty board posts nothing on purpose.
 */
export async function runRecapScheduleNowAction(
  id: string,
): Promise<RunNowResult> {
  await requireAdmin();
  if (!id) return { ok: false, status: "error", detail: "Unknown schedule." };

  try {
    const outcome = await runRecapScheduleNow(id);
    if (!outcome) {
      return {
        ok: false,
        status: "error",
        detail: "That schedule no longer exists. Reload the page.",
      };
    }
    revalidatePath("/admin/recaps");
    return outcome.status === "posted"
      ? {
          ok: true,
          status: "posted",
          detail: outcome.detail,
          ...(outcome.url ? { url: outcome.url } : {}),
        }
      : { ok: false, status: outcome.status, detail: outcome.detail };
  } catch (error) {
    console.error("[recap-schedules] run now failed", id, error);
    return {
      ok: false,
      status: "error",
      detail: error instanceof Error ? error.message : STORAGE_ERROR,
    };
  }
}
