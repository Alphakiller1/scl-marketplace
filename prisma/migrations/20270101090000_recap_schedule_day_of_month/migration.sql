-- Monthly and quarterly recap schedules: the day of the month they post on.
-- Additive and safe to re-run. Daily and weekly schedules never read it.
ALTER TABLE "scl"."RecapSchedule"
    ADD COLUMN IF NOT EXISTS "dayOfMonth" INTEGER NOT NULL DEFAULT 1;
