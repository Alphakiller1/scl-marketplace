import { notFound } from "next/navigation";

import { AdminRecapPublishing } from "@/components/scl/admin-recap-publishing";
import {
  AdminRecapSchedules,
  type RecapScheduleRow,
} from "@/components/scl/admin-recap-schedules";
import { AdminSocialPosts } from "@/components/scl/admin-social-posts";
import { defaultAdminRecapOptions } from "@/lib/admin-recaps";
import { etYmd } from "@/lib/et-day";
import type { RecapPublishingStatus } from "@/lib/queries/recap-publishing";
import { recapCallbackNotice } from "@/lib/recap-publishing-notices";

/** Development-only fixture for the autoposting panel. Production always 404s. */
const STATES: { label: string; status: RecapPublishingStatus }[] = [
  {
    label: "1 — No provider chosen",
    status: {
      provider: "none",
      credentialsSet: false,
      connection: null,
      ready: false,
      blocker:
        "Set RECAP_PUBLISH_PROVIDER=x in the production environment, then redeploy. Until then every due schedule records what it would have posted and posts nothing.",
    },
  },
  {
    label: "2 — Provider chosen, credentials missing",
    status: {
      provider: "x",
      credentialsSet: false,
      connection: null,
      ready: false,
      blocker:
        "X is selected but X_CLIENT_ID / X_CLIENT_SECRET are not set in the production environment. Add both from the X developer app, then redeploy.",
    },
  },
  {
    label: "3 — Credentials set, not yet authorized",
    status: {
      provider: "x",
      credentialsSet: true,
      connection: null,
      ready: false,
      blocker:
        "No X connection is stored. Sign into X as the SCL posting account in this browser, then use Connect X below — the consent screen binds the token to whoever is logged in there.",
    },
  },
  {
    label: "4 — Connected but missing the media scope",
    status: {
      provider: "x",
      credentialsSet: true,
      connection: {
        handle: "SportsCappersLB",
        scope: "tweet.read tweet.write users.read offline.access",
        missing: ["media"],
        expiresAt: new Date(Date.now() + 7_200_000).toISOString(),
        lastRefreshedAt: new Date(Date.now() - 600_000).toISOString(),
        lastError: null,
      },
      ready: false,
      blocker:
        "The connection is missing the `media` scope, so recap graphics cannot be uploaded. Reconnect below and approve every scope.",
    },
  },
  {
    label: "5 — Live",
    status: {
      provider: "x",
      credentialsSet: true,
      connection: {
        handle: "SportsCappersLB",
        scope: "tweet.read tweet.write users.read media offline.access",
        missing: [],
        expiresAt: new Date(Date.now() + 7_200_000).toISOString(),
        lastRefreshedAt: new Date(Date.now() - 600_000).toISOString(),
        lastError: null,
      },
      ready: true,
      blocker: null,
    },
  },
];

const SCHEDULES: RecapScheduleRow[] = [
  {
    id: "qa-1",
    name: "Daily all-sports board",
    active: true,
    cadence: "daily",
    weekday: 1,
    dayOfMonth: 1,
    minuteOfDayEt: 510,
    startsOn: null,
    endsOn: null,
    options: defaultAdminRecapOptions(),
    captionInstagram: "",
    captionX: "",
    positiveOnly: true,
    includeLink: true,
    lastPostedAt: null,
    lastPostedDay: etYmd(new Date()),
    lastError: "Posted.",
  },
  {
    id: "qa-2",
    name: "Weekly NBA podium",
    active: false,
    cadence: "weekly",
    weekday: 1,
    dayOfMonth: 1,
    minuteOfDayEt: 1140,
    startsOn: null,
    endsOn: null,
    options: { ...defaultAdminRecapOptions(), kind: "podium", sport: "NBA" },
    captionInstagram: "",
    captionX: "",
    positiveOnly: true,
    includeLink: true,
    lastPostedAt: null,
    lastPostedDay: null,
    lastError:
      "No capper on this board is positive in both units and ROI, so there was nothing to post.",
  },
];

export default async function RecapPublishingQaPage({
  searchParams,
}: {
  searchParams: Promise<{ x?: string; handle?: string }>;
}) {
  if (process.env.NODE_ENV !== "development") notFound();
  const { x, handle } = await searchParams;

  return (
    <div className="mx-auto max-w-3xl space-y-8 p-4 sm:p-8">
      <h1 className="scl-display text-2xl font-bold uppercase">
        QA · Autoposting panel
      </h1>
      {STATES.map((state) => (
        <div key={state.label} className="space-y-2">
          <p className="text-muted-foreground text-sm font-semibold">
            {state.label}
          </p>
          <AdminRecapPublishing
            status={state.status}
            notice={recapCallbackNotice(x, handle, undefined)}
          />
        </div>
      ))}
      <div className="space-y-2">
        <p className="text-muted-foreground text-sm font-semibold">
          6 — Schedule rows with Run now (live provider)
        </p>
        <AdminRecapSchedules
          schedules={SCHEDULES}
          storageReady
          publishingReady
        />
      </div>
      <div className="space-y-2">
        <p className="text-muted-foreground text-sm font-semibold">
          7 — Schedule rows with Run now (provider not connected)
        </p>
        <AdminRecapSchedules
          schedules={SCHEDULES}
          storageReady
          publishingReady={false}
        />
      </div>
      <div className="space-y-2">
        <p className="text-muted-foreground text-sm font-semibold">
          8 — Ad-hoc posts
        </p>
        <AdminSocialPosts
          storageReady
          posts={[
            {
              id: "qa-post",
              name: "New Year promo",
              caption: "Happy New Year from SCL",
              includeLink: false,
              imageUrl: null,
              imageType: null,
              scheduledAt: "2027-01-02T00:30:00.000Z",
              status: "PENDING",
              postedAt: null,
              postUrl: null,
              attempts: 0,
              lastError: null,
            },
          ]}
        />
      </div>
    </div>
  );
}
