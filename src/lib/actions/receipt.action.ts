"use server";

import { z } from "zod";
import { requireCapperAccess } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { stakeFromStored } from "@/lib/extreme-stake";
import { bareHandle } from "@/lib/identity";
import { recapDay } from "@/lib/recaps";
import {
  PARLAY_LEG_SCAN,
  PARLAY_LEG_LIMIT,
  allLegsVerified,
  isVerifiedTier,
} from "@/lib/verification";
import type { SocialReceipt } from "@/lib/social-receipt";

const ticket = z.object({
  kind: z.enum(["straight", "parlay"]),
  id: z.string().min(1).max(128),
});
const legFields = {
  sport: true,
  league: true,
  market: true,
  selection: true,
  side: true,
  oddsAmerican: true,
  eventLabel: true,
  homeTeam: true,
  awayTeam: true,
  eventStartsAt: true,
  book: true,
  verificationTier: true,
} as const;
const resultFields = {
  outcome: true,
  units: true,
  profitUnits: true,
  createdAt: true,
} as const;

/** Read the saved ticket at preview time. The browser never supplies prices, grades or identity. */
export async function getSocialReceipt(
  input: z.infer<typeof ticket>,
): Promise<SocialReceipt | null> {
  const user = await requireCapperAccess();
  const parsed = ticket.safeParse(input);
  if (!parsed.success) return null;
  const profile = await prisma.capperProfile.findUnique({
    where: { userId: user.id },
    select: { id: true, avatarUrl: true, user: { select: { username: true } } },
  });
  if (!profile) return null;
  const { id, kind } = parsed.data;
  const where = { id, capperId: profile.id };
  const handle = bareHandle(profile.user.username) ?? "";
  const common = {
    name: handle || "SCL capper",
    handle,
    avatarUrl: profile.avatarUrl,
    today: recapDay(new Date()),
  };
  if (kind === "straight") {
    const play = await prisma.play.findFirst({
      where: { ...where, parlayId: null, status: "COMMITTED" },
      select: { ...resultFields, ...legFields },
    });
    if (!play) return null;
    const { units, profitUnits, createdAt, outcome, ...leg } = play;
    return {
      ...common,
      ...stakeFromStored(units, profitUnits),
      createdAt,
      outcome,
      verified: isVerifiedTier(leg.verificationTier),
      odds: leg.oddsAmerican,
      legs: [leg],
    };
  }
  const parlay = await prisma.parlay.findFirst({
    where,
    select: {
      ...resultFields,
      combinedOddsAmerican: true,
      legs: {
        select: { ...legFields, status: true, capperId: true },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        take: PARLAY_LEG_SCAN,
      },
    },
  });
  if (
    !parlay ||
    parlay.legs.length < 2 ||
    parlay.legs.length > PARLAY_LEG_LIMIT ||
    parlay.legs.some(
      (l) => l.status !== "COMMITTED" || l.capperId !== profile.id,
    )
  )
    return null;
  const { units, profitUnits, createdAt, outcome } = parlay;
  return {
    ...common,
    ...stakeFromStored(units, profitUnits),
    createdAt,
    outcome,
    verified: allLegsVerified(parlay),
    odds: parlay.combinedOddsAmerican,
    legs: parlay.legs.map(({ capperId, status, ...leg }) => leg),
  };
}
