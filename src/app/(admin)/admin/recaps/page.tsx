import { AdminRecapPublishing } from "@/components/scl/admin-recap-publishing";
import { AdminRecapSchedules } from "@/components/scl/admin-recap-schedules";
import { AdminSocialPosts } from "@/components/scl/admin-social-posts";
import { AdminRecapStudio } from "@/components/scl/admin-recap-studio";
import {
  ADMIN_RECAP_FORMATS,
  ADMIN_RECAP_KINDS,
  defaultAdminRecapOptions,
  type AdminRecapKind,
  type AdminRecapOptions,
} from "@/lib/admin-recaps";
import { SPORT_KEYS } from "@/lib/constants";
import { LEADERBOARD_WINDOWS, type LeaderboardWindow } from "@/lib/leaderboard";
import { getAdminRecapPayload } from "@/lib/queries/admin-recaps";
import { getRecapPublishingStatus } from "@/lib/queries/recap-publishing";
import { getRecapSchedules } from "@/lib/queries/recap-schedules";
import { getSocialPosts } from "@/lib/queries/social-posts";
import { recapCallbackNotice } from "@/lib/recap-publishing-notices";

export const metadata = { title: "Recaps" };

/**
 * Options from the query string, so a schedule's "open this recap" link
 * reproduces exactly the graphic it would post.
 */
function optionsFromParams(
  params: Record<string, string | string[] | undefined>,
): { options: AdminRecapOptions; positiveOnly: boolean } {
  const read = (key: string) =>
    typeof params[key] === "string" ? params[key] : "";
  const base = defaultAdminRecapOptions();
  const kind = read("kind");
  const window = read("window");
  const sport = read("sport");
  const format = read("format");
  return {
    options: {
      kind: ADMIN_RECAP_KINDS.some(([key]) => key === kind)
        ? (kind as AdminRecapKind)
        : base.kind,
      window: LEADERBOARD_WINDOWS.some((w) => w.key === window)
        ? (window as LeaderboardWindow)
        : base.window,
      sport: (SPORT_KEYS as string[]).includes(sport) ? sport : base.sport,
      metric: read("metric") === "roi" ? "roi" : base.metric,
      honorsPeriodKey: read("period"),
      format: (ADMIN_RECAP_FORMATS as readonly string[]).includes(format)
        ? (format as AdminRecapOptions["format"])
        : base.format,
    },
    // Default on: the owners' standing rule is that a recap promoting losing
    // records promotes nothing.
    positiveOnly: read("positive") !== "0",
  };
}

export default async function AdminRecapsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const { options, positiveOnly } = optionsFromParams(params);

  const [payload, scheduleList, publishing, postList] = await Promise.all([
    getAdminRecapPayload({
      window: options.window,
      sport: options.sport,
      metric: options.metric,
      honorsPeriodKey: options.honorsPeriodKey,
    }),
    getRecapSchedules(),
    getRecapPublishingStatus(),
    getSocialPosts(),
  ]);

  const read = (key: string) =>
    typeof params[key] === "string" ? params[key] : undefined;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="scl-display text-3xl font-bold tracking-wide uppercase">
          Recaps
        </h1>
        <p className="text-muted-foreground mt-2 text-base">
          Site-wide performance boards, top-three cards and monthly honors —
          generated from the public leaderboard, with captions for Instagram and
          X.
        </p>
      </div>

      <AdminRecapStudio
        initial={payload}
        initialOptions={options}
        initialPositiveOnly={positiveOnly}
      />

      <AdminRecapPublishing
        status={publishing}
        notice={recapCallbackNotice(read("x"), read("handle"), read("reason"))}
      />

      <AdminRecapSchedules
        schedules={scheduleList.schedules}
        storageReady={!scheduleList.failed}
        publishingReady={publishing.ready}
      />

      <AdminSocialPosts
        posts={postList.posts.map((post) => ({
          id: post.id,
          name: post.name,
          caption: post.caption,
          includeLink: post.includeLink,
          imageUrl: post.imageUrl,
          imageType: post.imageType,
          scheduledAt: post.scheduledAt ? post.scheduledAt.toISOString() : null,
          status: post.status,
          postedAt: post.postedAt ? post.postedAt.toISOString() : null,
          postUrl: post.postUrl,
          attempts: post.attempts,
          lastError: post.lastError,
        }))}
        storageReady={!postList.failed}
      />
    </div>
  );
}
