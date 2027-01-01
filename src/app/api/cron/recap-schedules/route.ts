import { NextRequest, NextResponse } from "next/server";

import { runRecapSchedules } from "@/lib/recap-schedule-runner";
import { runSocialPosts } from "@/lib/social-post-runner";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

function authorized(request: NextRequest): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  const authorization = request.headers.get("authorization");
  return Boolean(
    secret &&
    (authorization === secret || authorization === `Bearer ${secret}`),
  );
}

export async function GET(request: NextRequest) {
  if (!authorized(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    // Sequential, not Promise.all: both post to the same account through the
    // same rotating token, and two refreshes racing would leave one holding a
    // refresh token the other just invalidated.
    const result = await runRecapSchedules();
    const adHoc = await runSocialPosts();
    return NextResponse.json(
      { ...result, adHoc },
      { status: result.ok && adHoc.ok ? 200 : 503 },
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Run failed";
    console.error("[cron/recap-schedules] failed", error);
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
