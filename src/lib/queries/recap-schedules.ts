import "server-only";

import { prisma } from "@/lib/prisma";
import {
  SCHEDULE_CADENCES,
  defaultAdminRecapOptions,
  type AdminRecapOptions,
  type AdminRecapSchedule,
} from "@/lib/admin-recaps";
import { adminRecapOptionsSchema } from "@/lib/schemas/recap-schedule.schema";

type StoredSchedule = {
  id: string;
  name: string;
  active: boolean;
  cadence: string;
  weekday: number;
  dayOfMonth: number;
  minuteOfDayEt: number;
  startsOn: string | null;
  endsOn: string | null;
  options: unknown;
  captionInstagram: string;
  captionX: string;
  positiveOnly: boolean;
  includeLink: boolean;
  lastPostedDay: string | null;
  lastPostedAt: Date | null;
  lastError: string | null;
};

/**
 * Stored options, validated on the way out.
 *
 * A row written by an older deployment can name a kind or window this build
 * no longer has. Falling back to the defaults keeps the scheduler list
 * readable instead of throwing the whole page away, and the admin can see and
 * correct the row.
 */
export function storedRecapOptions(value: unknown): AdminRecapOptions {
  const parsed = adminRecapOptionsSchema.safeParse(value);
  return parsed.success
    ? (parsed.data as AdminRecapOptions)
    : defaultAdminRecapOptions();
}

export function toAdminRecapSchedule(row: StoredSchedule): AdminRecapSchedule {
  return {
    id: row.id,
    name: row.name,
    active: row.active,
    cadence: SCHEDULE_CADENCES.find((c) => c === row.cadence) ?? "daily",
    weekday: row.weekday,
    dayOfMonth: row.dayOfMonth,
    minuteOfDayEt: row.minuteOfDayEt,
    startsOn: row.startsOn,
    endsOn: row.endsOn,
    options: storedRecapOptions(row.options),
    captionInstagram: row.captionInstagram,
    captionX: row.captionX,
    positiveOnly: row.positiveOnly,
    includeLink: row.includeLink,
    lastPostedAt: row.lastPostedAt ? row.lastPostedAt.toISOString() : null,
  };
}

export type RecapScheduleRecord = AdminRecapSchedule & {
  lastPostedDay: string | null;
  lastError: string | null;
};

/**
 * Every schedule, newest first.
 *
 * Soft-fails to an empty list: before the migration lands the Recaps tab must
 * still generate graphics, which is the part that needs no table at all.
 */
export async function getRecapSchedules(): Promise<{
  schedules: RecapScheduleRecord[];
  failed: boolean;
}> {
  try {
    const rows = await prisma.recapSchedule.findMany({
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    return {
      schedules: rows.map((row) => ({
        ...toAdminRecapSchedule(row),
        lastPostedDay: row.lastPostedDay,
        lastError: row.lastError,
      })),
      failed: false,
    };
  } catch (error) {
    console.error("[recap-schedules] list failed", error);
    return { schedules: [], failed: true };
  }
}
