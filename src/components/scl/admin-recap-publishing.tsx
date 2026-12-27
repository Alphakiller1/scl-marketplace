import { Check, CircleAlert, Dot, Megaphone } from "lucide-react";

import { SectionHeader } from "@/components/scl/section";
import { Button } from "@/components/ui/button";
import type { RecapPublishingStatus } from "@/lib/queries/recap-publishing";
import type { RecapCallbackNotice } from "@/lib/recap-publishing-notices";
import { cn } from "@/lib/utils";

function Step({
  done,
  title,
  body,
}: {
  done: boolean;
  title: string;
  body: string;
}) {
  return (
    <li className="flex gap-2.5">
      <span
        className={cn(
          "mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border",
          done
            ? "bg-pos text-pos-foreground border-transparent"
            : "border-border text-muted-foreground",
        )}
      >
        {done ? (
          <Check className="size-3" aria-hidden />
        ) : (
          <Dot className="size-3" aria-hidden />
        )}
        <span className="sr-only">{done ? "Done" : "Not done"}</span>
      </span>
      <div className="min-w-0">
        <p className="text-sm font-semibold">{title}</p>
        <p className="text-muted-foreground text-sm">{body}</p>
      </div>
    </li>
  );
}

/**
 * Whether autoposting will actually run, and the one thing left to do.
 *
 * This panel exists because the connect route is admin-only and was reachable
 * only by typing its URL: an owner could set every environment variable
 * correctly and still have a scheduler that posts nothing, with the reason
 * buried in a schedule row's last-run line.
 */
export function AdminRecapPublishing({
  status,
  notice,
}: {
  status: RecapPublishingStatus;
  notice: RecapCallbackNotice | null;
}) {
  const { provider, credentialsSet, connection, ready, blocker } = status;
  const providerChosen = provider === "x";

  return (
    <section className="border-border bg-card space-y-5 rounded-xl border p-4 sm:p-5">
      <SectionHeader
        icon={Megaphone}
        title="Automatic posting"
        subtitle={
          ready
            ? connection?.handle
              ? `Live — scheduled recaps post as @${connection.handle}.`
              : "Live — scheduled recaps post automatically."
            : "Scheduled recaps will not post until these steps are done."
        }
      />

      {notice ? (
        <p
          role="status"
          className={cn(
            "rounded-lg border p-3 text-sm",
            notice.tone === "ok"
              ? "border-border text-foreground"
              : "border-destructive/40 text-destructive",
          )}
        >
          {notice.body}
        </p>
      ) : null}

      <ol className="space-y-3">
        <Step
          done={providerChosen}
          title="Choose X as the publishing provider"
          body={
            providerChosen
              ? "RECAP_PUBLISH_PROVIDER is set to x."
              : "Set RECAP_PUBLISH_PROVIDER=x in the production environment and redeploy. X is the only wired provider."
          }
        />
        <Step
          done={credentialsSet}
          title="Add the X app credentials"
          body={
            credentialsSet
              ? "X_CLIENT_ID and X_CLIENT_SECRET are both set."
              : "Add X_CLIENT_ID and X_CLIENT_SECRET from the X developer app (OAuth 2.0 confidential client) and redeploy."
          }
        />
        <Step
          done={Boolean(connection)}
          title="Authorize the SCL posting account"
          body={
            connection
              ? `Connected${connection.handle ? ` as @${connection.handle}` : ""}. The rotating tokens are stored server-side and refreshed automatically.`
              : "Sign into X as the SCL posting account in this browser first — the consent screen binds the token to whoever is logged in there."
          }
        />
      </ol>

      {connection ? (
        <dl className="border-border grid gap-x-6 gap-y-1 border-t pt-4 text-sm sm:grid-cols-2">
          <div className="flex gap-2">
            <dt className="text-muted-foreground">Scopes granted</dt>
            <dd className="min-w-0 break-words">{connection.scope || "—"}</dd>
          </div>
          <div className="flex gap-2">
            <dt className="text-muted-foreground">Access token renews</dt>
            <dd>{new Date(connection.expiresAt).toLocaleString()}</dd>
          </div>
          {connection.lastRefreshedAt ? (
            <div className="flex gap-2">
              <dt className="text-muted-foreground">Last refreshed</dt>
              <dd>{new Date(connection.lastRefreshedAt).toLocaleString()}</dd>
            </div>
          ) : null}
          {connection.missing.length > 0 ? (
            <div className="flex gap-2">
              <dt className="text-muted-foreground">Missing scopes</dt>
              <dd className="text-destructive">
                {connection.missing.join(", ")}
              </dd>
            </div>
          ) : null}
        </dl>
      ) : null}

      {blocker ? (
        <p className="text-muted-foreground flex gap-2 text-sm">
          <CircleAlert
            className="text-destructive mt-0.5 size-4 shrink-0"
            aria-hidden
          />
          <span>{blocker}</span>
        </p>
      ) : null}

      {credentialsSet ? (
        <div className="flex flex-wrap items-center gap-3">
          <Button
            variant={connection ? "outline" : "default"}
            className="min-h-11"
            nativeButton={false}
            render={<a href="/api/x/connect" />}
          >
            {connection ? "Reconnect X" : "Connect X"}
          </Button>
          <p className="text-muted-foreground text-sm">
            Opens X&rsquo;s consent screen. Be signed in as the SCL posting
            account before you click.
          </p>
        </div>
      ) : null}
    </section>
  );
}
