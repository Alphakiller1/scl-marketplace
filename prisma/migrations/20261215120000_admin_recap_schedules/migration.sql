-- Site-admin recap scheduler.
-- Additive only, and idempotent like every SCL migration: safe to re-run.

CREATE TABLE IF NOT EXISTS scl."RecapSchedule" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "cadence" TEXT NOT NULL DEFAULT 'daily',
  "weekday" INTEGER NOT NULL DEFAULT 1,
  "minuteOfDayEt" INTEGER NOT NULL DEFAULT 510,
  "startsOn" TEXT,
  "endsOn" TEXT,
  "options" JSONB NOT NULL,
  "captionInstagram" TEXT NOT NULL DEFAULT '',
  "captionX" TEXT NOT NULL DEFAULT '',
  "positiveOnly" BOOLEAN NOT NULL DEFAULT true,
  "lastPostedDay" TEXT,
  "lastPostedAt" TIMESTAMP(3),
  "lastError" TEXT,
  "createdById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "RecapSchedule_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "RecapSchedule_active_minuteOfDayEt_idx"
  ON scl."RecapSchedule" ("active", "minuteOfDayEt");
CREATE INDEX IF NOT EXISTS "RecapSchedule_createdAt_idx"
  ON scl."RecapSchedule" ("createdAt");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint c
    JOIN pg_namespace n ON n.oid = c.connamespace
    WHERE c.conname = 'RecapSchedule_createdById_fkey' AND n.nspname = 'scl'
  ) THEN
    ALTER TABLE scl."RecapSchedule"
      ADD CONSTRAINT "RecapSchedule_createdById_fkey"
      FOREIGN KEY ("createdById") REFERENCES scl."User"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
