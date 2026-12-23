/**
 * Seed the X posting connection from a portal-generated token pair.
 *
 * X's developer portal mints an OAuth 2.0 access token and refresh token for
 * the app's own account, which is why there is no browser authorization step
 * here. After this runs once, the app refreshes and rotates on its own.
 *
 * Tokens are read from the environment, never from argv: a command line is
 * visible in shell history and in the process list.
 *
 *   X_SEED_ACCESS_TOKEN=... X_SEED_REFRESH_TOKEN=... \
 *     npx tsx --tsconfig scripts/tsconfig.scripts.json scripts/seed-x-connection.ts
 */
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const accessToken = process.env.X_SEED_ACCESS_TOKEN?.trim();
  const refreshToken = process.env.X_SEED_REFRESH_TOKEN?.trim();
  if (!accessToken || !refreshToken) {
    throw Error(
      "Set X_SEED_ACCESS_TOKEN and X_SEED_REFRESH_TOKEN in the environment.",
    );
  }

  // Confirm the token before storing it, and record which account it posts
  // as: the owners must be able to see that recaps go out as @SportsCappersLB
  // and not some other handle that happened to own the app.
  const who = await fetch(
    "https://api.x.com/2/users/me?user.fields=username,name",
    { headers: { Authorization: `Bearer ${accessToken}` } },
  );
  const payload = (await who.json().catch(() => null)) as {
    data?: { id?: string; username?: string; name?: string };
    detail?: string;
  } | null;
  if (!who.ok || !payload?.data?.id) {
    throw Error(
      `The access token was rejected (${who.status}): ${payload?.detail ?? "unknown"}`,
    );
  }

  const row = await prisma.socialToken.upsert({
    where: { provider: "X" },
    create: {
      provider: "X",
      accountId: payload.data.id,
      accountHandle: payload.data.username ?? null,
      accessToken,
      refreshToken,
      // The portal does not state a lifetime, and these are ~2h. Treating the
      // seeded token as already expired makes the first post refresh, which
      // proves the rotation path works instead of deferring that discovery.
      expiresAt: new Date(0),
      scope: process.env.X_SEED_SCOPE?.trim() ?? "unknown",
    },
    update: {
      accountId: payload.data.id,
      accountHandle: payload.data.username ?? null,
      accessToken,
      refreshToken,
      expiresAt: new Date(0),
      lastError: null,
      ...(process.env.X_SEED_SCOPE?.trim()
        ? { scope: process.env.X_SEED_SCOPE.trim() }
        : {}),
    },
  });
  console.log(
    `X connection stored for @${row.accountHandle} (${row.accountId}).`,
  );
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
