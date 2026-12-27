import "server-only";

import { prisma } from "@/lib/prisma";
import {
  recapPublishProvider,
  type RecapPublishProvider,
} from "@/lib/recap-publisher";
import { X_PROVIDER, xConfigured } from "@/lib/x-client";
import { missingScopes } from "@/lib/x-oauth";

export type RecapPublishingConnection = {
  /** The handle recaps would post as, confirmed at connect time. */
  handle: string | null;
  scope: string;
  /** Scopes asked for but never granted. `media` here means no graphics. */
  missing: string[];
  expiresAt: string;
  lastRefreshedAt: string | null;
  lastError: string | null;
};

export type RecapPublishingStatus = {
  provider: RecapPublishProvider;
  /** `X_CLIENT_ID` / `X_CLIENT_SECRET` are both present. */
  credentialsSet: boolean;
  connection: RecapPublishingConnection | null;
  /** True only when a due schedule would actually reach the provider. */
  ready: boolean;
  /** The one thing an owner must do next, or null when nothing is missing. */
  blocker: string | null;
};

/**
 * What the Recaps tab needs to tell an owner whether autoposting will run.
 *
 * The three failure modes are deliberately reported apart rather than as one
 * "not connected": the fix for each is different, and an owner staring at a
 * silent scheduler should not have to read `lastError` on a schedule row to
 * learn which one they are in.
 *
 * Soft-fails to "no connection" if the `SocialToken` table is not there yet,
 * for the same reason the schedule list does: the studio half of this page
 * needs no table at all.
 */
export async function getRecapPublishingStatus(): Promise<RecapPublishingStatus> {
  const provider = recapPublishProvider();
  const credentialsSet = xConfigured();

  if (provider !== "x") {
    return {
      provider,
      credentialsSet,
      connection: null,
      ready: false,
      blocker:
        provider === "none"
          ? "Set RECAP_PUBLISH_PROVIDER=x in the production environment, then redeploy. Until then every due schedule records what it would have posted and posts nothing."
          : `${provider} was never wired — it needs an account token the platform does not hold. Set RECAP_PUBLISH_PROVIDER=x instead.`,
    };
  }

  if (!credentialsSet) {
    return {
      provider,
      credentialsSet,
      connection: null,
      ready: false,
      blocker:
        "X is selected but X_CLIENT_ID / X_CLIENT_SECRET are not set in the production environment. Add both from the X developer app, then redeploy.",
    };
  }

  let row: Awaited<ReturnType<typeof prisma.socialToken.findUnique>> | null =
    null;
  try {
    row = await prisma.socialToken.findUnique({
      where: { provider: X_PROVIDER },
    });
  } catch (error) {
    console.error("[recap-publishing] token read failed", error);
  }

  if (!row) {
    return {
      provider,
      credentialsSet,
      connection: null,
      ready: false,
      blocker:
        "No X connection is stored. Sign into X as the SCL posting account in this browser, then use Connect X below — the consent screen binds the token to whoever is logged in there.",
    };
  }

  const missing = missingScopes(row.scope);
  const connection: RecapPublishingConnection = {
    handle: row.accountHandle,
    scope: row.scope,
    missing,
    expiresAt: row.expiresAt.toISOString(),
    lastRefreshedAt: row.lastRefreshedAt?.toISOString() ?? null,
    lastError: row.lastError,
  };

  // A refresh failure is the only state that needs a human in the X portal, so
  // it outranks a scope gap: re-authorizing fixes both at once.
  const blocker = row.lastError
    ? "The stored X connection reported an error on its last use. Reconnect below to re-authorize it."
    : missing.includes("media")
      ? "The connection is missing the `media` scope, so recap graphics cannot be uploaded. Reconnect below and approve every scope."
      : missing.length > 0
        ? `The connection is missing ${missing.join(", ")}. Reconnect below if posts start failing.`
        : null;

  return {
    provider,
    credentialsSet,
    connection,
    // A scope gap outside `media` still posts, so it is a warning, not a stop.
    ready: !row.lastError && !missing.includes("media"),
    blocker,
  };
}
