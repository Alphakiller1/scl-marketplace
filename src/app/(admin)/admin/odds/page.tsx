import {
  Activity,
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  CircleDollarSign,
  Gauge,
  History,
  ListChecks,
  PauseCircle,
  Power,
  Settings2,
  SlidersHorizontal,
} from "lucide-react";

import { AdminActiveConfiguration } from "@/components/scl/admin-active-configuration";
import { AdminLeaguePickDemand } from "@/components/scl/admin-league-pick-demand";
import { AdminOddsControlEditor } from "@/components/scl/admin-odds-control-editor";
import { AdminOddsUsageChart } from "@/components/scl/admin-odds-usage-chart";
import { AdminVerificationSchedules } from "@/components/scl/admin-verification-schedules";
import { SectionHeader } from "@/components/scl/section";
import { EmptyState } from "@/components/scl/states";
import { StatBlock } from "@/components/scl/stat";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { creditLimitState } from "@/lib/odds-control";
import { activeConfiguration } from "@/lib/odds-control-configuration";
import { formatEasternDateTime } from "@/lib/odds-control-reporting";
import { nextOddsCreditResetAt } from "@/lib/odds-provider-balance";
import {
  getLeaguePickDemand,
  getOddsCreditDashboard,
  getVerificationSchedules,
  type OddsRunRow,
} from "@/lib/queries/odds-control";
import { cn } from "@/lib/utils";

export const metadata = { title: "API credits" };
export const maxDuration = 300;

/**
 * The screen is organised by the two scopes a setting can have, because that is
 * the only thing that decides what a change affects: universal settings apply
 * to every league, and a league setting replaces one of them for that league
 * alone. Configuration is stated before it is edited, and both come before the
 * usage that measures them.
 */
const SECTIONS = [
  ["Configuration", "#configuration"],
  ["Universal", "#universal"],
  ["Leagues", "#leagues"],
  ["Verify schedule", "#verification-schedules"],
  ["Usage", "#usage"],
  ["Activity", "#activity"],
] as const;

function credits(value: number): string {
  return Math.round(value).toLocaleString();
}

function marketLabel(value: string): string {
  return value
    .replace(/_/g, " ")
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

function BudgetMeter({
  label,
  used,
  limit,
  warningPercent,
}: {
  label: string;
  used: number;
  limit: number;
  warningPercent: number;
}) {
  const state = creditLimitState(used, limit, warningPercent);
  const percent = limit > 0 ? Math.min((used / limit) * 100, 100) : 0;

  return (
    <div className="space-y-2">
      <div className="flex items-end justify-between gap-3 text-sm">
        <span className="font-medium">{label}</span>
        <span className="nums text-muted-foreground text-xs">
          {credits(used)} / {credits(limit)}
        </span>
      </div>
      <div
        className="bg-surface-2 h-2 overflow-hidden rounded-full"
        role="progressbar"
        aria-label={`${label} API credit usage`}
        aria-valuemin={0}
        aria-valuemax={limit}
        aria-valuenow={Math.min(used, limit)}
      >
        <div
          className={cn(
            "h-full rounded-full transition-[width]",
            state === "blocked"
              ? "bg-neg"
              : state === "warning"
                ? "bg-primary"
                : "bg-live",
          )}
          style={{ width: `${percent}%` }}
        />
      </div>
    </div>
  );
}

function RunStatus({ status }: { status: string }) {
  const normalized = status.toLowerCase();
  const successful = normalized === "completed" || normalized === "success";
  const failed = normalized === "failed" || normalized === "error";
  const blocked = normalized === "blocked";

  return (
    <Badge
      variant="outline"
      className={cn(
        successful && "border-live/30 bg-live/10 text-foreground",
        failed && "border-neg/30 bg-neg/10 text-neg",
        blocked &&
          "border-primary/30 bg-primary/10 text-[color:var(--scl-pink-text)]",
      )}
    >
      {marketLabel(status)}
    </Badge>
  );
}

function runDuration(run: OddsRunRow): string {
  if (!run.completedAt) return run.status === "RUNNING" ? "Running" : "—";
  const ms = Date.parse(run.completedAt) - Date.parse(run.startedAt);
  if (!Number.isFinite(ms) || ms < 0) return "—";
  return ms < 60_000
    ? `${Math.max(1, Math.round(ms / 1000))}s`
    : `${Math.round(ms / 60_000)}m`;
}

/**
 * One tier's run log. Standard and expanded runs are listed apart because a
 * mixed list was dominated by the half-hourly catch-up passes, and a six-hourly
 * football pass fell off it before anyone could find it.
 */
function RunLogCard({
  title,
  description,
  runs,
}: {
  title: string;
  description: string;
  runs: OddsRunRow[];
}) {
  return (
    <Card className="space-y-4 p-4 sm:p-5">
      <div>
        <h3 className="font-semibold">{title}</h3>
        <p className="text-muted-foreground text-xs">{description}</p>
      </div>
      {runs.length ? (
        <div className="divide-border max-h-[40rem] divide-y overflow-y-auto">
          {runs.map((run) => (
            <article key={run.id} className="space-y-2 py-3 text-sm">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="font-medium">
                    {run.sport} · {marketLabel(run.tier)}
                  </p>
                  <p className="text-muted-foreground text-xs">
                    {marketLabel(run.trigger)}
                  </p>
                </div>
                <RunStatus status={run.status} />
              </div>
              <dl className="grid grid-cols-3 gap-2 text-xs">
                <div>
                  <dt className="text-muted-foreground">Started</dt>
                  <dd className="nums font-semibold">
                    <time dateTime={run.startedAt}>
                      {formatEasternDateTime(run.startedAt)}
                    </time>
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Finished</dt>
                  <dd className="nums font-semibold">
                    {run.completedAt ? (
                      <time dateTime={run.completedAt}>
                        {formatEasternDateTime(run.completedAt)}
                      </time>
                    ) : (
                      "—"
                    )}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Duration</dt>
                  <dd className="nums font-semibold">{runDuration(run)}</dd>
                </div>
              </dl>
              <div className="grid grid-cols-3 gap-2 text-xs">
                <span className="text-muted-foreground">Estimated</span>
                <span className="text-muted-foreground">Actual</span>
                <span className="text-muted-foreground">Variance</span>
                <span className="nums font-semibold">
                  {credits(run.estimatedCredits)}
                </span>
                <span className="nums font-semibold">
                  {credits(run.credits)}
                </span>
                <span className="nums font-semibold">
                  {run.credits - run.estimatedCredits > 0 ? "+" : ""}
                  {credits(run.credits - run.estimatedCredits)}
                </span>
              </div>
              <details className="border-border rounded-lg border p-2 text-xs">
                <summary className="cursor-pointer font-medium">
                  Run detail
                </summary>
                <div className="text-muted-foreground mt-2 space-y-1">
                  <p>
                    Markets:{" "}
                    {run.markets.length
                      ? run.markets.map(marketLabel).join(", ")
                      : "None"}
                  </p>
                  <p>
                    Leagues:{" "}
                    {run.leagues.length ? run.leagues.join(", ") : "Automatic"}
                  </p>
                  <p>
                    Events {run.details.events} · fetched {run.details.fetched}{" "}
                    · populated {run.details.populated} · skipped fresh{" "}
                    {run.details.skipped}
                  </p>
                  <p>
                    Held {run.details.held} · stale {run.details.stale} ·
                    unpriced {run.details.unpriced}
                  </p>
                  {run.tier === "expanded" ? (
                    <p>
                      {run.details.events === 0
                        ? "No games were inside the buy window on this pass."
                        : `First kickoff ${formatEasternDateTime(run.details.firstKickoff)}`}
                      {run.details.early > 0
                        ? ` · ${run.details.early} early (bought once ahead of their window)`
                        : ""}
                    </p>
                  ) : null}
                  {run.remaining != null ? (
                    <p>Provider remaining: {credits(run.remaining)}</p>
                  ) : null}
                  {run.details.blockedReason ? (
                    <p className="text-neg">{run.details.blockedReason}</p>
                  ) : null}
                </div>
              </details>
              {run.error ? (
                <p className="text-neg text-xs">{run.error}</p>
              ) : null}
            </article>
          ))}
        </div>
      ) : (
        <EmptyState
          icon={Activity}
          title="No runs recorded"
          description="Runs appear here as soon as the scheduler or Run now starts one."
          headingLevel="h3"
        />
      )}
    </Card>
  );
}

export default async function AdminOddsPage() {
  const [data, leagueDemand, verificationSchedules] = await Promise.all([
    getOddsCreditDashboard(),
    getLeaguePickDemand(),
    getVerificationSchedules(),
  ]);
  const { settings } = data;
  const configuration = activeConfiguration(settings.config, settings.sports);
  const controlState = !settings.config.managedSchedulingEnabled
    ? "inactive"
    : settings.config.paused
      ? "paused"
      : "active";
  const limitWarnings = [
    {
      label: "Per day",
      used: data.summary.today,
      limit: settings.config.dailyCreditLimit,
    },
    {
      label: "Per 7 days",
      used: data.summary.week,
      limit: settings.config.weeklyCreditLimit,
    },
    {
      label: "Per 30 days",
      used: data.summary.month,
      limit: settings.config.monthlyCreditLimit,
    },
  ].filter(
    (window) =>
      creditLimitState(
        window.used,
        window.limit,
        settings.config.warningPercent,
      ) !== "ok",
  );
  const spikes = data.history.filter((point) => point.spike);
  // Everything on this screen counts from the day the 100,000 plan started; the
  // spent 20,000 key before it is excluded rather than averaged in.
  const planStart = new Date(
    `${data.summary.planStartIso}T00:00:00.000Z`,
  ).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
  const windowNote =
    data.summary.observedDays > 0 && data.summary.observedDays < 30
      ? `${data.summary.observedDays} days on plan`
      : "last 30 days";

  return (
    <div className="space-y-10">
      <header className="space-y-2">
        <p className="text-muted-foreground text-xs font-semibold tracking-[0.16em] uppercase">
          Admin operations
        </p>
        <h1 className="scl-display text-3xl font-semibold tracking-tight sm:text-4xl">
          API Credit Control
        </h1>
        <p className="text-muted-foreground max-w-3xl text-sm sm:text-base">
          Decide what SCL pulls, how often it refreshes, and how much it can
          spend—without changing backend code. Settings are either universal, or
          held by one league that overrides the universal value for itself.
        </p>
      </header>

      <nav
        aria-label="API credit dashboard sections"
        className="border-border bg-card sticky top-[calc(4rem+env(safe-area-inset-top))] z-20 flex [scrollbar-width:none] gap-1 overflow-x-auto rounded-xl border px-2 py-2 [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden"
      >
        {SECTIONS.map(([label, href]) => (
          <a
            key={href}
            href={href}
            className="hover:bg-surface-2 focus-visible:ring-ring inline-flex min-h-11 shrink-0 items-center rounded-lg px-3 py-2 text-sm font-medium focus-visible:ring-2 focus-visible:outline-none"
          >
            {label}
          </a>
        ))}
      </nav>

      <section aria-labelledby="control-status-heading">
        <Card className="overflow-hidden p-0">
          <div className="grid lg:grid-cols-[minmax(18rem,0.9fr)_minmax(0,1.5fr)]">
            <div className="border-border space-y-4 border-b p-5 sm:p-6 lg:border-r lg:border-b-0">
              <div className="flex items-start justify-between gap-4">
                <div className="space-y-2">
                  <p className="text-muted-foreground text-xs font-semibold tracking-wide uppercase">
                    Scheduling authority
                  </p>
                  <h2
                    id="control-status-heading"
                    className="text-xl font-semibold"
                  >
                    {controlState === "active"
                      ? "Owner controls are active"
                      : controlState === "paused"
                        ? "API pulls are paused"
                        : "Production cadence is unchanged"}
                  </h2>
                </div>
                <span
                  className={cn(
                    "grid size-10 shrink-0 place-items-center rounded-full",
                    controlState === "active" && "bg-live/10 text-foreground",
                    controlState === "paused" &&
                      "bg-primary/10 text-[color:var(--scl-pink-text)]",
                    controlState === "inactive" &&
                      "bg-surface-2 text-muted-foreground",
                  )}
                  aria-hidden="true"
                >
                  {controlState === "active" ? (
                    <CheckCircle2 className="size-5" />
                  ) : controlState === "paused" ? (
                    <PauseCircle className="size-5" />
                  ) : (
                    <Power className="size-5" />
                  )}
                </span>
              </div>
              <p className="text-muted-foreground text-sm leading-6">
                {controlState === "active"
                  ? "The dispatcher is enforcing the universal limits and the per-league coverage configured below."
                  : controlState === "paused"
                    ? "Owner-managed scheduling remains enabled, but new managed API runs are stopped for every league."
                    : "Saved settings are in preview only. Enable owner-managed scheduling when the strategy is ready."}
              </p>
              <Badge
                variant={controlState === "active" ? "default" : "outline"}
                className="uppercase"
              >
                {controlState}
              </Badge>
            </div>

            <div className="grid sm:grid-cols-2">
              {[
                {
                  label: "Provider remaining",
                  value:
                    data.summary.remaining == null
                      ? "Unknown"
                      : credits(data.summary.remaining),
                  sub: `${marketLabel(data.summary.provider.state)}${
                    data.summary.provider.capacity != null
                      ? ` · ${credits(data.summary.provider.capacity)} observed capacity`
                      : ""
                  } · Refills ${formatEasternDateTime(nextOddsCreditResetAt())}, not on the payment date`,
                },
                {
                  label: "Provider checked",
                  value:
                    data.summary.provider.ageMinutes != null
                      ? data.summary.provider.ageMinutes < 1
                        ? "Just now"
                        : `${data.summary.provider.ageMinutes} min ago`
                      : "Never",
                  sub: data.summary.provider.updatedAt
                    ? data.summary.provider.source === "live"
                      ? `${formatEasternDateTime(data.summary.provider.updatedAt)} · live, free quota check`
                      : `${formatEasternDateTime(data.summary.provider.updatedAt)} · stored provider response`
                    : "No provider observation",
                },
                {
                  label: "Leagues enabled",
                  value: `${configuration.counts.leaguesEnabled} / ${configuration.counts.leaguesTotal}`,
                  sub: `${configuration.counts.overrides} league override${
                    configuration.counts.overrides === 1 ? "" : "s"
                  }`,
                },
                {
                  label: "Projected 30 days",
                  value: credits(data.summary.projectedMonth),
                  sub: `since ${planStart} · limit ${credits(settings.config.monthlyCreditLimit)}`,
                },
              ].map((fact) => (
                <article
                  key={fact.label}
                  className="border-border border-b p-5 last:border-b-0 sm:[&:nth-child(odd)]:border-r sm:[&:nth-last-child(-n+2)]:border-b-0"
                >
                  <StatBlock
                    label={fact.label}
                    value={fact.value}
                    sub={fact.sub}
                  />
                </article>
              ))}
            </div>
          </div>
        </Card>
      </section>

      {limitWarnings.length ? (
        <div
          className="border-primary/30 bg-primary/10 rounded-xl border p-4 text-sm"
          role="alert"
        >
          <div className="flex gap-3">
            <AlertTriangle
              className="mt-0.5 size-5 shrink-0 text-[color:var(--scl-pink-text)]"
              aria-hidden
            />
            <div>
              <p className="font-semibold">Credit limit needs attention</p>
              <p className="text-muted-foreground mt-1">
                {limitWarnings
                  .map(
                    (window) =>
                      `${window.label}: ${credits(window.used)} of ${credits(window.limit)}`,
                  )
                  .join(" · ")}
              </p>
            </div>
          </div>
        </div>
      ) : null}

      {data.summary.provider.state !== "healthy" ? (
        <div
          className="border-primary/30 bg-primary/10 rounded-xl border p-4 text-sm"
          role="status"
        >
          <p className="font-semibold">
            Provider status: {marketLabel(data.summary.provider.state)}
          </p>
          <p className="text-muted-foreground mt-1">
            {data.summary.provider.state === "stale"
              ? "The provider balance is over 24 hours old. The dashboard will treat it as unknown until the next response."
              : data.summary.provider.state === "reserve"
                ? "Remaining provider credits are at or below the protected reserve; optional runs will stop."
                : data.summary.provider.state === "exhausted"
                  ? "The provider reports no credits remaining; optional runs are stopped."
                  : "No provider response has been recorded yet."}
          </p>
        </div>
      ) : null}

      <section id="configuration" className="scroll-mt-36 space-y-5">
        <SectionHeader
          icon={ListChecks}
          title="Active configuration"
          subtitle="Every setting in force right now, and whether it applies to all leagues or to one"
        />
        <AdminActiveConfiguration configuration={configuration} />
        <AdminLeaguePickDemand {...leagueDemand} />
      </section>

      <section className="scroll-mt-36 space-y-5">
        <SectionHeader
          icon={Settings2}
          title="Change settings"
          subtitle="Universal settings first, then the leagues that override them"
        />
        <AdminOddsControlEditor
          initialConfig={settings.config}
          initialSports={settings.sports}
          verificationUsage={data.verification}
          storageReady={settings.storageReady}
          lastRuns={data.lastRuns}
        />
      </section>

      <section className="scroll-mt-36 space-y-5">
        <SectionHeader
          icon={CalendarClock}
          title="Slate & league verification"
          subtitle="One-off and repeating verification runs, scoped to a whole sport or a single league"
        />
        <AdminVerificationSchedules
          sports={settings.sports}
          schedules={verificationSchedules}
          verificationLimits={{
            dailyCredits: settings.config.verificationDailyCreditLimit,
            maxCreditsPerRequest:
              settings.config.verificationMaxCreditsPerRequest,
          }}
          storageReady={settings.storageReady}
        />
      </section>

      <section id="usage" className="scroll-mt-36 space-y-5">
        <SectionHeader
          icon={Gauge}
          title="Usage & budget"
          subtitle={`What the configuration above has actually spent, counted from the start of the 100,000-credit plan on ${planStart}`}
        />

        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Card className="p-4">
            <StatBlock
              label="Used today"
              value={credits(data.summary.today)}
              sub="credits"
            />
          </Card>
          <Card className="p-4">
            <StatBlock
              label="Used, last 7 days"
              value={credits(data.summary.week)}
              sub="rolling window"
            />
          </Card>
          <Card className="p-4">
            <StatBlock
              label={`Used, ${windowNote}`}
              value={credits(data.summary.month)}
              sub={`${data.summary.percentUsed.toFixed(1)}% of limit`}
            />
          </Card>
          <Card className="p-4">
            <StatBlock
              label="Projected 30 days"
              value={credits(data.summary.projectedMonth)}
              sub={`at the ${windowNote} rate · limit ${credits(settings.config.monthlyCreditLimit)}`}
            />
          </Card>
        </div>

        <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(20rem,0.55fr)]">
          <Card className="space-y-5 p-4 sm:p-5">
            <SectionHeader
              icon={Activity}
              title="Usage on this plan"
              subtitle={`Board, verification, results and CLV calls since ${planStart}`}
            />
            <AdminOddsUsageChart history={data.history} />
            {spikes.length ? (
              <div className="border-primary/30 bg-primary/10 rounded-lg border p-3 text-xs">
                <p className="font-semibold">Usage spikes detected</p>
                <p className="text-muted-foreground mt-1">
                  {spikes
                    .slice(-5)
                    .map(
                      (point) =>
                        `${point.date}: ${credits(point.credits)} credits (${credits(point.trailingAverage)} prior average)`,
                    )
                    .join(" · ")}
                </p>
              </div>
            ) : (
              <p className="text-muted-foreground text-xs">
                No usage spikes detected against the trailing seven-day
                baseline.
              </p>
            )}
          </Card>

          <Card className="space-y-5 p-4 sm:p-5">
            <div>
              <h3 className="font-semibold">Budget guardrails</h3>
              <p className="text-muted-foreground mt-1 text-xs">
                Universal, shared by every league, and both windows roll. The
                dispatcher blocks new managed runs at 100%.
              </p>
            </div>
            <BudgetMeter
              label="Per day"
              used={data.summary.today}
              limit={settings.config.dailyCreditLimit}
              warningPercent={settings.config.warningPercent}
            />
            <BudgetMeter
              label="Per 7 days"
              used={data.summary.week}
              limit={settings.config.weeklyCreditLimit}
              warningPercent={settings.config.warningPercent}
            />
            <BudgetMeter
              label="Per 30 days"
              used={data.summary.month}
              limit={settings.config.monthlyCreditLimit}
              warningPercent={settings.config.warningPercent}
            />
          </Card>
        </div>

        <div className="grid gap-4 lg:grid-cols-3">
          <Card className="space-y-4 p-4 sm:p-5">
            <div>
              <h3 className="font-semibold">Credits by league</h3>
              <p className="text-muted-foreground text-xs">Since {planStart}</p>
            </div>
            {data.bySport.length ? (
              <div className="divide-border divide-y">
                {data.bySport.map((row) => (
                  <div
                    key={row.sport}
                    className="flex items-center justify-between gap-3 py-3 text-sm"
                  >
                    <span>{row.sport}</span>
                    <span className="nums font-semibold">
                      {credits(row.credits)}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState
                icon={CircleDollarSign}
                title="No league usage yet"
                description="Credit usage will appear after API runs are recorded."
                headingLevel="h3"
              />
            )}
          </Card>

          <Card className="space-y-4 p-4 sm:p-5">
            <div>
              <h3 className="font-semibold">Credits by purpose</h3>
              <p className="text-muted-foreground text-xs">Since {planStart}</p>
              <p className="text-muted-foreground mt-1 text-xs leading-relaxed">
                After this control release, Verification contains only live
                per-event checks. Earlier entries may include expanded-board
                population that was previously categorized as verification.
              </p>
            </div>
            {data.byPurpose.length ? (
              <div className="divide-border divide-y">
                {data.byPurpose.map((row) => (
                  <div
                    key={row.purpose}
                    className="flex items-center justify-between gap-3 py-3 text-sm"
                  >
                    <span>{marketLabel(row.purpose)}</span>
                    <span className="text-right">
                      <span className="nums block font-semibold">
                        {credits(row.credits)}
                      </span>
                      <span className="text-muted-foreground text-xs">
                        {row.calls.toLocaleString()} calls
                      </span>
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState
                icon={Activity}
                title="No purpose usage yet"
                description="Board, verification, results, and CLV use will appear here."
                headingLevel="h3"
              />
            )}
          </Card>

          <Card className="space-y-4 p-4 sm:p-5">
            <div>
              <h3 className="font-semibold">Credits by market</h3>
              <p className="text-muted-foreground text-xs">
                Last 30 days, for calls recorded since market attribution
                shipped
              </p>
            </div>
            {data.byMarket.length ? (
              <div className="divide-border max-h-80 divide-y overflow-y-auto">
                {data.byMarket.slice(0, 12).map((row) => (
                  <div
                    key={row.market}
                    className="flex items-center justify-between gap-3 py-3 text-sm"
                  >
                    <span className="truncate">{marketLabel(row.market)}</span>
                    <span className="shrink-0 text-right">
                      <span className="nums block font-semibold">
                        {credits(row.credits)}
                      </span>
                      <span className="text-muted-foreground text-xs">
                        {row.calls.toLocaleString()} calls
                      </span>
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState
                icon={SlidersHorizontal}
                title="No market attribution yet"
                description="Exact market-level attribution begins after the credit-control migration."
                headingLevel="h3"
              />
            )}
          </Card>
        </div>

        <Card className="space-y-3 p-4 sm:p-5">
          <h3 className="font-semibold">Board and provider health</h3>
          <div className="grid gap-3 text-sm sm:grid-cols-3">
            <div className="border-border bg-surface-2 rounded-lg border p-3">
              <p className="text-muted-foreground text-xs">Last managed run</p>
              <p className="mt-1 font-medium">
                {formatEasternDateTime(data.summary.provider.lastRunAt)}
              </p>
            </div>
            <div className="border-border bg-surface-2 rounded-lg border p-3">
              <p className="text-muted-foreground text-xs">Leagues refreshed</p>
              <p className="nums mt-1 font-semibold">
                {data.summary.provider.refreshedSports}
              </p>
            </div>
            <div className="border-border bg-surface-2 rounded-lg border p-3">
              <p className="text-muted-foreground text-xs">Stale boards</p>
              <p className="mt-1 font-medium">
                {data.summary.provider.staleSports.length
                  ? data.summary.provider.staleSports.join(", ")
                  : "None reported"}
              </p>
            </div>
          </div>
        </Card>
      </section>

      <section id="activity" className="scroll-mt-36 space-y-5">
        <SectionHeader
          icon={History}
          title="Activity & change history"
          subtitle="Confirm what ran, what it cost, and who changed the strategy"
        />
        <div className="grid gap-4 lg:grid-cols-2">
          <RunLogCard
            title="Expanded runs"
            description="Props and alternate lines — when each pass started, finished, and what it found"
            runs={data.runLog.expanded}
          />
          <RunLogCard
            title="Standard runs"
            description="Moneyline, spread and total refreshes — start and finish times with credit cost"
            runs={data.runLog.surface}
          />
          <Card className="space-y-4 p-4 sm:p-5">
            <div>
              <h3 className="font-semibold">Strategy changes</h3>
              <p className="text-muted-foreground text-xs">
                Audit trail for API control updates
              </p>
            </div>
            {data.audit.length ? (
              <div className="divide-border divide-y">
                {data.audit.slice(0, 12).map((event) => (
                  <article key={event.id} className="py-3 text-sm">
                    <p className="font-medium">{marketLabel(event.action)}</p>
                    <p className="text-muted-foreground mt-1 text-xs">
                      {event.target} · {event.actor} ·{" "}
                      {formatEasternDateTime(event.createdAt)}
                    </p>
                    <ul className="text-muted-foreground mt-2 list-disc space-y-1 pl-4 text-xs">
                      {event.changes.slice(0, 12).map((change) => (
                        <li key={change}>{change}</li>
                      ))}
                    </ul>
                  </article>
                ))}
              </div>
            ) : (
              <EmptyState
                icon={History}
                title="No strategy changes"
                description="Saved API control updates will appear here."
                headingLevel="h3"
              />
            )}
          </Card>
        </div>
      </section>
    </div>
  );
}
