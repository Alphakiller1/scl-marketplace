import { z } from "zod";

import {
  ADMIN_RECAP_FORMATS,
  ADMIN_RECAP_KINDS,
  SCHEDULE_CADENCES,
  SCHEDULE_MAX_DAY_OF_MONTH,
  X_CAPTION_LIMIT,
  scheduleCaptionX,
  xCaptionLength,
  type AdminRecapOptions,
} from "@/lib/admin-recaps";
import { LEADERBOARD_WINDOWS } from "@/lib/leaderboard";
import { SPORT_KEYS } from "@/lib/constants";

const ET_DAY = /^\d{4}-\d{2}-\d{2}$/;

const kinds = ADMIN_RECAP_KINDS.map(([key]) => key) as [string, ...string[]];
const windows = LEADERBOARD_WINDOWS.map((w) => w.key) as [string, ...string[]];

export const adminRecapOptionsSchema = z.object({
  kind: z.enum(kinds),
  window: z.enum(windows),
  sport: z
    .string()
    .refine((s) => s === "ALL" || (SPORT_KEYS as string[]).includes(s), {
      message: "Choose a sport the leaderboard tracks.",
    }),
  metric: z.enum(["units", "roi"]),
  honorsPeriodKey: z.string().trim().max(20).default(""),
  format: z.enum(ADMIN_RECAP_FORMATS),
});

export const recapScheduleInputSchema = z
  .object({
    /** Present when editing; absent when creating. */
    id: z.string().trim().min(1).max(64).optional(),
    name: z.string().trim().min(3).max(80),
    active: z.boolean(),
    cadence: z.enum(SCHEDULE_CADENCES),
    weekday: z.number().int().min(0).max(6),
    dayOfMonth: z
      .number()
      .int()
      .min(1)
      .max(SCHEDULE_MAX_DAY_OF_MONTH)
      .default(1),
    /** `HH:MM` Eastern, as the time input produces it. */
    time: z.string().regex(/^\d{2}:\d{2}$/, "Choose a posting time."),
    startsOn: z.string().trim().default(""),
    endsOn: z.string().trim().default(""),
    options: adminRecapOptionsSchema,
    captionInstagram: z.string().max(2200).default(""),
    captionX: z.string().max(2000).default(""),
    positiveOnly: z.boolean(),
    /** Whether the caption carries the leaderboard link ($0.20 vs $0.015). */
    includeLink: z.boolean().default(true),
  })
  .superRefine((value, context) => {
    for (const field of ["startsOn", "endsOn"] as const) {
      if (value[field] && !ET_DAY.test(value[field])) {
        context.addIssue({
          code: "custom",
          path: [field],
          message: "Use a calendar date, or leave it blank for no limit.",
        });
      }
    }
    if (
      value.startsOn &&
      value.endsOn &&
      ET_DAY.test(value.startsOn) &&
      ET_DAY.test(value.endsOn) &&
      value.endsOn < value.startsOn
    ) {
      context.addIssue({
        code: "custom",
        path: ["endsOn"],
        message: "The end date cannot fall before the start date.",
      });
    }
    // Refuse a caption X would truncate at post time rather than discover it
    // when nobody is watching: a cut-off caption posts a half sentence.
    // Measured with the link the toggle will append.
    const length = xCaptionLength(
      scheduleCaptionX({
        captionX: value.captionX,
        includeLink: value.includeLink,
        options: value.options as AdminRecapOptions,
      }),
    );
    if (length > X_CAPTION_LIMIT) {
      context.addIssue({
        code: "custom",
        path: ["captionX"],
        message: `The X caption is ${length} characters with any link counted. X allows ${X_CAPTION_LIMIT}.`,
      });
    }
  });

export type RecapScheduleInput = z.input<typeof recapScheduleInputSchema>;
export type RecapScheduleParsed = z.output<typeof recapScheduleInputSchema>;
