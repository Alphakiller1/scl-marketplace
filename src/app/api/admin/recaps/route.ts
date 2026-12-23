import { NextResponse } from "next/server";

import {
  type AdminRecapMetric,
  LEADERBOARD_RECAP_ROWS,
} from "@/lib/admin-recaps";
import { SPORT_KEYS } from "@/lib/constants";
import { emailVerificationEnforced } from "@/lib/email-verification-policy";
import { LEADERBOARD_WINDOWS, type LeaderboardWindow } from "@/lib/leaderboard";
import { getAdminRecapPayload } from "@/lib/queries/admin-recaps";
import { getCurrentAccount } from "@/lib/session";

export const dynamic = "force-dynamic";

/**
 * The board behind a recap graphic, for the admin studio's filter changes.
 *
 * Admin-gated the same way every other admin route is: the leaderboard is
 * public, but a window the public board does not currently expose should not
 * become readable just because the recap studio asks for it.
 */
export async function GET(request: Request) {
  const account = await getCurrentAccount();
  if (!account) return new NextResponse(null, { status: 401 });
  if (
    account.role !== "ADMIN" ||
    account.accountStatus !== "ACTIVE" ||
    !account.legalAcceptance ||
    (emailVerificationEnforced() && !account.emailVerified)
  ) {
    return new NextResponse(null, { status: 403 });
  }

  const search = new URL(request.url).searchParams;
  const requested = search.get("window") ?? "30d";
  const window = (
    LEADERBOARD_WINDOWS.some((w) => w.key === requested) ? requested : "30d"
  ) as LeaderboardWindow;
  const sportParam = search.get("sport") ?? "ALL";
  const sport = (SPORT_KEYS as string[]).includes(sportParam)
    ? sportParam
    : "ALL";
  const metric: AdminRecapMetric =
    search.get("metric") === "roi" ? "roi" : "units";

  const payload = await getAdminRecapPayload({
    window,
    sport,
    metric,
    honorsPeriodKey: search.get("period") ?? "",
  });
  return NextResponse.json(
    { ...payload, limit: LEADERBOARD_RECAP_ROWS },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
