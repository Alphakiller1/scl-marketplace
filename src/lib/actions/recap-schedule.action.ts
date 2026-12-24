"use server";
import { revalidatePath } from "next/cache";

import { parseMinuteOfDay } from "@/lib/admin-recaps";
import { prisma } from "@/lib/prisma";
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
