-- Ad-hoc social posts (owner's own image + caption) and a per-post link flag.
-- Additive only, and idempotent like every SCL migration: safe to re-run.
--
-- `includeLink` is a money column, not a formatting one: X bills a post whose
-- text contains a URL at $0.20 and one without at $0.015. Recap schedules keep
-- the link by default, because that is what they did before this column
-- existed and a migration must not quietly change what already-saved
-- schedules post.
ALTER TABLE "scl"."RecapSchedule"
    ADD COLUMN IF NOT EXISTS "includeLink" BOOLEAN NOT NULL DEFAULT true;

-- Hand-written captions were posted exactly as typed. Where one carries no
-- link, keep it that way: turning the toggle on would raise the price of a
-- schedule its owner already set up.
UPDATE "scl"."RecapSchedule"
    SET "includeLink" = false
    WHERE btrim("captionX") <> '' AND "captionX" !~* 'https?://';

CREATE TABLE IF NOT EXISTS "scl"."SocialPost" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "caption" TEXT NOT NULL,
    "includeLink" BOOLEAN NOT NULL DEFAULT false,
    "imageUrl" TEXT,
    "imagePath" TEXT,
    "imageType" TEXT,
    "scheduledAt" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "postedAt" TIMESTAMP(3),
    "postId" TEXT,
    "postUrl" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SocialPost_pkey" PRIMARY KEY ("id")
);

-- The runner's only query: pending posts whose time has come.
CREATE INDEX IF NOT EXISTS "SocialPost_status_scheduledAt_idx"
    ON "scl"."SocialPost"("status", "scheduledAt");

CREATE INDEX IF NOT EXISTS "SocialPost_createdAt_idx"
    ON "scl"."SocialPost"("createdAt");

-- Author is nullable and set null on delete: removing a staff account must not
-- delete the record of what the site posted.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'SocialPost_createdById_fkey'
    ) THEN
        ALTER TABLE "scl"."SocialPost"
            ADD CONSTRAINT "SocialPost_createdById_fkey"
            FOREIGN KEY ("createdById") REFERENCES "scl"."User"("id")
            ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
END $$;
