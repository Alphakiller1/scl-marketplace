"use client";
import { useState, useTransition } from "react";
import { CalendarClock, LoaderCircle, Plus, Send, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/scl/states";
import { SectionHeader } from "@/components/scl/section";
import { SPORTS } from "@/lib/constants";
import { etYmd } from "@/lib/et-day";
import { LEADERBOARD_WINDOWS, type LeaderboardWindow } from "@/lib/leaderboard";
import { sportLabel } from "@/lib/legacy-sport-records";
import { effectiveIncludesLink, formatPostCost } from "@/lib/social-posts";
import {
  ADMIN_RECAP_FORMATS,
  ADMIN_RECAP_KINDS,
  SCHEDULE_CADENCES,
  SCHEDULE_MAX_DAY_OF_MONTH,
  WEEKDAYS,
  X_CAPTION_LIMIT,
  cadenceWindow,
  defaultAdminRecapOptions,
  minuteOfDayLabel,
  ordinalDay,
  scheduleCaptionX,
  scheduleSummary,
  xCaptionLength,
  type AdminRecapKind,
  type AdminRecapOptions,
  type AdminRecapSchedule,
  type ScheduleCadence,
} from "@/lib/admin-recaps";
import {
  deleteRecapScheduleAction,
  runRecapScheduleNowAction,
  saveRecapScheduleAction,
  setRecapScheduleActiveAction,
} from "@/lib/actions/recap-schedule.action";

const field =
  "border-input bg-background focus-visible:ring-ring min-h-11 w-full min-w-0 rounded-lg border px-3 py-2 text-base focus-visible:ring-2";

export type RecapScheduleRow = AdminRecapSchedule & {
  lastPostedDay: string | null;
  lastError: string | null;
};

type Draft = {
  id?: string;
  name: string;
  active: boolean;
  cadence: ScheduleCadence;
  weekday: number;
  dayOfMonth: number;
  time: string;
  startsOn: string;
  endsOn: string;
  options: AdminRecapOptions;
  captionInstagram: string;
  captionX: string;
  positiveOnly: boolean;
  includeLink: boolean;
};

function minuteToTime(minute: number): string {
  return `${String(Math.floor(minute / 60) % 24).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
}

function newDraft(): Draft {
  return {
    name: "",
    active: true,
    cadence: "daily",
    weekday: 1,
    dayOfMonth: 1,
    time: "08:30",
    startsOn: "",
    endsOn: "",
    options: defaultAdminRecapOptions(),
    captionInstagram: "",
    captionX: "",
    positiveOnly: true,
    includeLink: true,
  };
}

function toDraft(schedule: RecapScheduleRow): Draft {
  return {
    id: schedule.id,
    name: schedule.name,
    active: schedule.active,
    cadence: schedule.cadence,
    weekday: schedule.weekday,
    dayOfMonth: schedule.dayOfMonth,
    time: minuteToTime(schedule.minuteOfDayEt),
    startsOn: schedule.startsOn ?? "",
    endsOn: schedule.endsOn ?? "",
    options: schedule.options,
    captionInstagram: schedule.captionInstagram,
    captionX: schedule.captionX,
    positiveOnly: schedule.positiveOnly,
    includeLink: schedule.includeLink,
  };
}

/**
 * What this post will actually cost, which is not always what the toggle
 * says: a link typed into the caption is billed at the link rate whether the
 * toggle is on or not, so the note reads the caption rather than the flag.
 */
function linkCostNote(captionX: string, includeLink: boolean): string {
  const effective = effectiveIncludesLink(captionX, includeLink);
  const price = formatPostCost(effective);
  if (effective && !includeLink) {
    return `Your caption already contains a link, so X bills this post at ${price}. Remove it to pay ${formatPostCost(false)}.`;
  }
  return effective
    ? `X bills a post containing a link at ${price}, against ${formatPostCost(false)} without one.`
    : `${price} a post. Adding the link would make it ${formatPostCost(true)}.`;
}

const CADENCE_LABELS: Record<ScheduleCadence, string> = {
  daily: "Every day",
  weekly: "Every week",
  monthly: "Every month",
  quarterly: "Every quarter",
};

function kindLabel(kind: AdminRecapKind): string {
  return ADMIN_RECAP_KINDS.find(([key]) => key === kind)?.[1] ?? kind;
}

export function AdminRecapSchedules({
  schedules,
  storageReady,
  publishingReady,
}: {
  schedules: RecapScheduleRow[];
  storageReady: boolean;
  /** Whether a run would reach the provider; see the Automatic posting panel. */
  publishingReady: boolean;
}) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [pending, startTransition] = useTransition();
  // Per-row, not shared: a run posts to the live account and takes seconds, so
  // the owner must be able to see which schedule is mid-flight.
  const [running, setRunning] = useState<string | null>(null);
  // A schedule that already posted today needs a second click before it posts
  // again: the first run is the one the cron would have made, and a stray
  // click should not put a duplicate recap on the live account.
  const [armed, setArmed] = useState<string | null>(null);

  function patch(next: Partial<Draft>) {
    setDraft((d) => (d ? { ...d, ...next } : d));
  }
  function patchOptions(next: Partial<AdminRecapOptions>) {
    setDraft((d) => (d ? { ...d, options: { ...d.options, ...next } } : d));
  }

  /** A monthly or quarterly post is about the period that just ended. */
  function changeCadence(cadence: ScheduleCadence) {
    patch({ cadence });
    const window = cadenceWindow(cadence);
    if (window) patchOptions({ window });
  }

  function save() {
    if (!draft) return;
    startTransition(async () => {
      const result = await saveRecapScheduleAction(draft);
      if (result.ok) {
        toast.success(draft.id ? "Schedule updated" : "Schedule created");
        setDraft(null);
      } else toast.error(result.error);
    });
  }

  function toggle(schedule: RecapScheduleRow) {
    startTransition(async () => {
      const result = await setRecapScheduleActiveAction(
        schedule.id,
        !schedule.active,
      );
      if (result.ok)
        toast.success(schedule.active ? "Schedule paused" : "Schedule resumed");
      else toast.error(result.error);
    });
  }

  function remove(schedule: RecapScheduleRow) {
    startTransition(async () => {
      const result = await deleteRecapScheduleAction(schedule.id);
      if (result.ok) toast.success("Schedule deleted");
      else toast.error(result.error);
    });
  }

  /**
   * Fire one schedule now. Deliberately not inside `startTransition`: a run
   * renders the graphic and calls the provider, and sharing the transition
   * would disable Edit, Pause and Delete on every other row while it works.
   */
  async function runNow(schedule: RecapScheduleRow) {
    if (schedule.lastPostedDay === etYmd(new Date()) && armed !== schedule.id) {
      setArmed(schedule.id);
      toast.warning("This schedule already posted today", {
        description: "Run now again to post a second recap from it.",
      });
      return;
    }
    setArmed(null);
    setRunning(schedule.id);
    try {
      const result = await runRecapScheduleNowAction(schedule.id);
      if (result.ok) {
        toast.success(`Posted — ${schedule.name}`, {
          description: result.url,
          ...(result.url
            ? {
                action: {
                  label: "View post",
                  onClick: () => window.open(result.url, "_blank", "noopener"),
                },
              }
            : {}),
        });
      } else if (result.status === "no_rows") {
        // Not a failure: an empty board is a correct decision not to post.
        toast.info("Nothing to post", { description: result.detail });
      } else {
        toast.error("Not posted", { description: result.detail });
      }
    } finally {
      setRunning(null);
    }
  }

  const xLength = draft ? xCaptionLength(scheduleCaptionX(draft)) : 0;

  return (
    <section className="border-border bg-card space-y-5 rounded-xl border p-4 sm:p-5">
      <SectionHeader icon={CalendarClock} title="Scheduled recaps" />

      {!storageReady ? (
        <p role="alert" className="text-neg text-sm">
          Recap schedule storage is unavailable. Apply the database migration,
          then reload this page.
        </p>
      ) : null}

      <p className="text-muted-foreground text-sm">
        A schedule re-renders its recap from the live leaderboard at posting
        time, so it can never publish a board the site has since corrected.{" "}
        {publishingReady ? (
          <>
            <strong className="text-foreground">
              Automatic posting to X is live.
            </strong>{" "}
            A schedule posts once at its time on each day it runs; use Run now
            to post one immediately, which also uses up that day&rsquo;s post.
          </>
        ) : (
          <>
            <strong className="text-foreground">
              Automatic posting is not connected yet.
            </strong>{" "}
            Until it is, each due schedule records what it would have posted and
            leaves itself due, so nothing is silently skipped. See Automatic
            posting above.
          </>
        )}
      </p>

      {schedules.length === 0 ? (
        <EmptyState
          title="No scheduled recaps"
          description="Schedule a daily, weekly, monthly or quarterly recap and it will be prepared for you at the time you set."
        />
      ) : (
        <ul className="space-y-3">
          {schedules.map((schedule) => (
            <li
              key={schedule.id}
              className="border-border rounded-lg border p-3 sm:p-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-semibold">
                    {schedule.name}
                    {!schedule.active ? (
                      <span className="text-muted-foreground font-normal">
                        {" "}
                        · paused
                      </span>
                    ) : null}
                  </p>
                  <p className="text-muted-foreground text-sm">
                    {kindLabel(schedule.options.kind)} ·{" "}
                    {schedule.options.sport === "ALL"
                      ? "All sports"
                      : sportLabel(schedule.options.sport)}{" "}
                    ·{" "}
                    {LEADERBOARD_WINDOWS.find(
                      (w) => w.key === schedule.options.window,
                    )?.longLabel ?? schedule.options.window}
                  </p>
                  <p className="text-muted-foreground text-sm">
                    {scheduleSummary(schedule)}
                  </p>
                  {schedule.lastPostedDay ? (
                    <p className="text-muted-foreground text-sm">
                      Last posted {schedule.lastPostedDay}
                    </p>
                  ) : null}
                  {schedule.lastError ? (
                    <p className="text-muted-foreground mt-1 text-sm">
                      Last run: {schedule.lastError}
                    </p>
                  ) : null}
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="outline"
                    className="min-h-11"
                    disabled={pending || running !== null}
                    title={
                      publishingReady
                        ? `Post ${schedule.name} now`
                        : "Automatic posting is not connected yet — a run will report what stopped it."
                    }
                    onClick={() => runNow(schedule)}
                  >
                    {running === schedule.id ? (
                      <LoaderCircle
                        className="size-4 animate-spin motion-reduce:animate-none"
                        aria-hidden
                      />
                    ) : (
                      <Send className="size-4" aria-hidden />
                    )}
                    {running === schedule.id
                      ? "Running…"
                      : armed === schedule.id
                        ? "Post again?"
                        : "Run now"}
                  </Button>
                  <Button
                    variant="outline"
                    className="min-h-11"
                    disabled={pending || running !== null}
                    onClick={() => setDraft(toDraft(schedule))}
                  >
                    Edit
                  </Button>
                  <Button
                    variant="outline"
                    className="min-h-11"
                    disabled={pending || running !== null}
                    onClick={() => toggle(schedule)}
                  >
                    {schedule.active ? "Pause" : "Resume"}
                  </Button>
                  <Button
                    variant="ghost"
                    className="min-h-11"
                    disabled={pending || running !== null}
                    aria-label={`Delete ${schedule.name}`}
                    onClick={() => remove(schedule)}
                  >
                    <Trash2 aria-hidden />
                  </Button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}

      {draft ? (
        <form
          className="border-border space-y-4 rounded-lg border p-3 sm:p-4"
          onSubmit={(event) => {
            event.preventDefault();
            save();
          }}
        >
          <h3 className="font-semibold">
            {draft.id ? "Edit schedule" : "New schedule"}
          </h3>

          <div className="space-y-2">
            <label htmlFor="schedule-name" className="text-sm font-semibold">
              Name
            </label>
            <input
              id="schedule-name"
              className={field}
              value={draft.name}
              maxLength={80}
              placeholder="Daily all-sports board"
              onChange={(e) => patch({ name: e.target.value })}
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-2">
              <label htmlFor="schedule-kind" className="text-sm font-semibold">
                Recap type
              </label>
              <select
                id="schedule-kind"
                className={field}
                value={draft.options.kind}
                onChange={(e) =>
                  patchOptions({ kind: e.target.value as AdminRecapKind })
                }
              >
                {ADMIN_RECAP_KINDS.map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-2">
              <label
                htmlFor="schedule-window"
                className="text-sm font-semibold"
              >
                Timeframe
              </label>
              <select
                id="schedule-window"
                className={field}
                value={draft.options.window}
                onChange={(e) =>
                  patchOptions({ window: e.target.value as LeaderboardWindow })
                }
              >
                {LEADERBOARD_WINDOWS.map((window) => (
                  <option key={window.key} value={window.key}>
                    {window.longLabel}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-2">
              <label htmlFor="schedule-sport" className="text-sm font-semibold">
                Sport
              </label>
              <select
                id="schedule-sport"
                className={field}
                value={draft.options.sport}
                onChange={(e) => patchOptions({ sport: e.target.value })}
              >
                <option value="ALL">All sports</option>
                {SPORTS.map((s) => (
                  <option key={s.key} value={s.key}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-2">
              <label
                htmlFor="schedule-metric"
                className="text-sm font-semibold"
              >
                Ranked by
              </label>
              <select
                id="schedule-metric"
                className={field}
                value={draft.options.metric}
                onChange={(e) =>
                  patchOptions({
                    metric: e.target.value === "roi" ? "roi" : "units",
                  })
                }
              >
                <option value="units">Units</option>
                <option value="roi">ROI %</option>
              </select>
            </div>
            <div className="space-y-2">
              <label
                htmlFor="schedule-format"
                className="text-sm font-semibold"
              >
                Graphic size
              </label>
              <select
                id="schedule-format"
                className={field}
                value={draft.options.format}
                onChange={(e) =>
                  patchOptions({
                    format: e.target.value as AdminRecapOptions["format"],
                  })
                }
              >
                {ADMIN_RECAP_FORMATS.map((format) => (
                  <option key={format} value={format}>
                    {format === "portrait"
                      ? "Portrait · 1080 × 1350"
                      : format === "square"
                        ? "Square · 1080 × 1080"
                        : "Story · 1080 × 1920"}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-2">
              <label
                htmlFor="schedule-cadence"
                className="text-sm font-semibold"
              >
                How often
              </label>
              <select
                id="schedule-cadence"
                className={field}
                value={draft.cadence}
                onChange={(e) =>
                  changeCadence(e.target.value as ScheduleCadence)
                }
              >
                {SCHEDULE_CADENCES.map((cadence) => (
                  <option key={cadence} value={cadence}>
                    {CADENCE_LABELS[cadence]}
                  </option>
                ))}
              </select>
            </div>
            {draft.cadence === "weekly" ? (
              <div className="space-y-2">
                <label
                  htmlFor="schedule-weekday"
                  className="text-sm font-semibold"
                >
                  Day
                </label>
                <select
                  id="schedule-weekday"
                  className={field}
                  value={draft.weekday}
                  onChange={(e) => patch({ weekday: Number(e.target.value) })}
                >
                  {WEEKDAYS.map((day, index) => (
                    <option key={day} value={index}>
                      {day}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}
            {draft.cadence === "monthly" || draft.cadence === "quarterly" ? (
              <div className="space-y-2">
                <label
                  htmlFor="schedule-month-day"
                  className="text-sm font-semibold"
                >
                  Day of the month
                </label>
                <select
                  id="schedule-month-day"
                  className={field}
                  value={draft.dayOfMonth}
                  aria-describedby={
                    draft.cadence === "quarterly"
                      ? "schedule-quarter-note"
                      : undefined
                  }
                  onChange={(e) =>
                    patch({ dayOfMonth: Number(e.target.value) })
                  }
                >
                  {Array.from(
                    { length: SCHEDULE_MAX_DAY_OF_MONTH },
                    (_, index) => index + 1,
                  ).map((day) => (
                    <option key={day} value={day}>
                      {ordinalDay(day)}
                    </option>
                  ))}
                </select>
                {draft.cadence === "quarterly" ? (
                  <p
                    id="schedule-quarter-note"
                    className="text-muted-foreground text-sm"
                  >
                    Posts in January, April, July and October.
                  </p>
                ) : null}
              </div>
            ) : null}
            <div className="space-y-2">
              <label htmlFor="schedule-time" className="text-sm font-semibold">
                Time (Eastern)
              </label>
              <input
                id="schedule-time"
                type="time"
                className={field}
                value={draft.time}
                onChange={(e) => patch({ time: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <label htmlFor="schedule-from" className="text-sm font-semibold">
                Runs from (optional)
              </label>
              <input
                id="schedule-from"
                type="date"
                className={field}
                value={draft.startsOn}
                onChange={(e) => patch({ startsOn: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <label htmlFor="schedule-to" className="text-sm font-semibold">
                Runs until (optional)
              </label>
              <input
                id="schedule-to"
                type="date"
                className={field}
                value={draft.endsOn}
                onChange={(e) => patch({ endsOn: e.target.value })}
              />
            </div>
          </div>
          <p className="text-muted-foreground text-sm">
            Leave the dates blank to run all year. Set both for a season, for
            example an NFL recap every Monday at {minuteOfDayLabel(510)} from
            September to January.
          </p>

          <label className="flex min-h-11 cursor-pointer items-start justify-between gap-4 text-sm">
            <span>
              Positive cappers only
              <span className="text-muted-foreground block">
                Only cappers up in both units and ROI reach the graphic.
              </span>
            </span>
            <input
              type="checkbox"
              className="accent-primary mt-1 size-5"
              checked={draft.positiveOnly}
              onChange={(e) => patch({ positiveOnly: e.target.checked })}
            />
          </label>

          <label className="flex min-h-11 cursor-pointer items-start justify-between gap-4 text-sm">
            <span>
              Include the leaderboard link
              <span className="text-muted-foreground block">
                {linkCostNote(draft.captionX, draft.includeLink)}
              </span>
            </span>
            <input
              type="checkbox"
              className="accent-primary mt-1 size-5"
              checked={draft.includeLink}
              onChange={(e) => patch({ includeLink: e.target.checked })}
            />
          </label>

          <div className="space-y-2">
            <label htmlFor="schedule-ig" className="text-sm font-semibold">
              Instagram caption for this post
            </label>
            <textarea
              id="schedule-ig"
              className={field + " min-h-32"}
              value={draft.captionInstagram}
              maxLength={2200}
              placeholder="Leave blank to use the generated caption."
              onChange={(e) => patch({ captionInstagram: e.target.value })}
            />
          </div>
          <div className="space-y-2">
            <label htmlFor="schedule-x" className="text-sm font-semibold">
              X caption for this post
            </label>
            <textarea
              id="schedule-x"
              className={field + " min-h-24"}
              value={draft.captionX}
              maxLength={2000}
              placeholder="Leave blank to use the generated caption."
              onChange={(e) => patch({ captionX: e.target.value })}
            />
            <p
              role="status"
              className={`text-sm ${xLength > X_CAPTION_LIMIT ? "text-neg" : "text-muted-foreground"}`}
            >
              {xLength} / {X_CAPTION_LIMIT} characters
              {xLength > X_CAPTION_LIMIT ? " — X will refuse this post." : ""}
            </p>
          </div>
          <p className="text-muted-foreground text-sm">
            Per-post captions are how one schedule promotes a free trial and
            another a different link. Blank falls back to the generated caption
            for the recap&apos;s own scope.
          </p>

          <label className="flex min-h-11 cursor-pointer items-center justify-between gap-4 text-sm">
            Active
            <input
              type="checkbox"
              className="accent-primary size-5"
              checked={draft.active}
              onChange={(e) => patch({ active: e.target.checked })}
            />
          </label>

          <div className="flex flex-wrap gap-2">
            <Button type="submit" className="min-h-11" disabled={pending}>
              {pending
                ? "Saving…"
                : draft.id
                  ? "Save schedule"
                  : "Create schedule"}
            </Button>
            <Button
              type="button"
              variant="ghost"
              className="min-h-11"
              disabled={pending}
              onClick={() => setDraft(null)}
            >
              Cancel
            </Button>
          </div>
        </form>
      ) : (
        <Button
          variant="outline"
          className="min-h-11"
          disabled={!storageReady}
          onClick={() => setDraft(newDraft())}
        >
          <Plus aria-hidden />
          New schedule
        </Button>
      )}
    </section>
  );
}
