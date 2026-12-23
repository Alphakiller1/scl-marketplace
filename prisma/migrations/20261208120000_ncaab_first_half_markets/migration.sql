-- Owner-requested: college basketball first-half lines on the pick form.
--
-- The code change adds `h2h_h1` / `spreads_h1` / `totals_h1` to what NCAAB
-- asks for, but a saved control row is what the scheduler and the pick-entry
-- board actually read: `getManagedOddsSportControl` returns the row's
-- `expandedMarkets` verbatim, and a key missing from it is filtered out of
-- both the buy and the selections a capper is shown. A new default therefore
-- reaches nothing while NCAAB already has a row — which it has had since the
-- 2026-10-31 launch migration.
--
-- ADDITIVE on purpose: the owner may have enabled other keys from Admin → API
-- Credits since launch, and replacing the array would silently switch them off.
-- Re-running is harmless; DISTINCT keeps the list clean either way.
--
-- The alternate first-half ladders (`alternate_spreads_h1`,
-- `alternate_totals_h1`) are deliberately NOT added. They are registered so the
-- dashboard can offer a toggle, but college basketball runs to two hundred
-- fixtures a day and the request list sits under the catalog-read threshold, so
-- every key is billed whether a book prices it or not.
UPDATE scl."OddsSportControl"
SET
  "expandedMarkets" = ARRAY(
    SELECT DISTINCT market
    FROM unnest(
      COALESCE("expandedMarkets", ARRAY[]::TEXT[])
      || ARRAY['h2h_h1', 'spreads_h1', 'totals_h1']::TEXT[]
    ) AS t(market)
    ORDER BY market
  ),
  -- Pull the lines on the next dispatch tick rather than up to a cadence later.
  -- The pass stays bounded by the per-event daily buy cap, the credit reserve
  -- and the circuit breaker; this only moves it earlier, it does not uncap it.
  "nextExpandedRunAt" = CURRENT_TIMESTAMP,
  "updatedAt" = CURRENT_TIMESTAMP
WHERE "sport" = 'NCAAB';
