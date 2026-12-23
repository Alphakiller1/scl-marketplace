import "server-only";

import { revalidatePath, revalidateTag } from "next/cache";

/**
 * Bust every surface that embeds package / storefront data.
 *
 * Profile package cards are queried live, but the capper shell (stats,
 * storefront copy, leaderboard buy CTAs) is cached under the `leaderboard`
 * tag for 60s. Commerce writes must invalidate the tag and profile ISR.
 *
 * `freshness` picks how the shared `leaderboard` tag is invalidated, and the
 * difference is load-bearing:
 *
 * - `"immediate"` (`{ expire: 0 }`) makes the next request a blocking cache
 *   miss. A capper who just edited a storefront has to see the change, so
 *   their own Server Action pays that rebuild.
 * - `"background"` (`"max"`) marks the tag stale instead, so the next visitor
 *   is served the previous board at once and the refresh happens behind them.
 *
 * Machine callers take `"background"`. `/api/cron/whop-sync` runs every five
 * minutes, and while it only fires on a real import or update, the Whop
 * headline retry loop makes "a real update" a near-constant condition — so on
 * `"immediate"` it was handing a blocking full-board rebuild to a public
 * visitor every few minutes. Nobody is waiting on read-your-writes for a
 * storefront sync, and the `revalidatePath` calls below still refresh the
 * pages themselves either way.
 */
export function revalidateCommerceSurfaces(input?: {
  username?: string | null;
  capperUserId?: string | null;
  freshness?: "immediate" | "background";
}) {
  if (input?.freshness === "background") {
    revalidateTag("leaderboard", "max");
  } else {
    revalidateTag("leaderboard", { expire: 0 });
  }

  revalidatePath("/dashboard/monetization");
  revalidatePath("/admin/store-setup");
  revalidatePath("/admin/cappers");
  revalidatePath("/packages");
  revalidatePath("/leaderboard");
  revalidatePath("/discover");
  revalidatePath("/cappers/[handle]", "page");

  if (input?.capperUserId) {
    revalidatePath(`/admin/cappers/${input.capperUserId}`);
  }

  const handle = input?.username?.replace(/^@+/, "").trim();
  if (handle) {
    revalidatePath(`/cappers/${handle}`);
  }
}
