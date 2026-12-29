-- Owner-requested: college basketball team totals on the pick form.
--
-- The saved control row, not the code default, is what the scheduler buys and
-- the pick form publishes, so the new default reaches nothing without this.
--
-- ADDITIVE: other keys the owner has toggled are kept. Only the featured key is
-- added. `alternate_team_totals` would take the run estimate to 1,400 credits,
-- past the saved 1,200 per-run limit, and every NCAAB run would be refused.
UPDATE scl."OddsSportControl"
SET
  "expandedMarkets" = ARRAY(
    SELECT DISTINCT market
    FROM unnest(
      COALESCE("expandedMarkets", ARRAY[]::TEXT[]) || ARRAY['team_totals']::TEXT[]
    ) AS t(market)
    ORDER BY market
  ),
  -- Migrations run during the build. Ten minutes lets the new code take over
  -- first; the old code drops a key it does not know.
  "nextExpandedRunAt" = CURRENT_TIMESTAMP + INTERVAL '10 minutes',
  "updatedAt" = CURRENT_TIMESTAMP
WHERE "sport" = 'NCAAB';
