-- Posting credentials for one social provider (currently X).
-- Additive only, and idempotent like every SCL migration: safe to re-run.
-- Lives in a table rather than env vars because OAuth 2.0 rotates the refresh
-- token on every use, and Vercel config cannot be rewritten at runtime.
CREATE TABLE IF NOT EXISTS "scl"."SocialToken" (
    "provider" TEXT NOT NULL,
    "accountId" TEXT,
    "accountHandle" TEXT,
    "accessToken" TEXT NOT NULL,
    "refreshToken" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "scope" TEXT NOT NULL,
    "lastRefreshedAt" TIMESTAMP(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SocialToken_pkey" PRIMARY KEY ("provider")
);
