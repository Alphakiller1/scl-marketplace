/**
 * Fetch options for a provider call: live for a refresh, cached for browsing.
 *
 * `next.revalidate` is stale-while-revalidate in a route handler: an expired
 * entry is still what the caller gets, and the new response only lands for the
 * NEXT caller. A scheduled or manual refresh therefore wrote the previous run's
 * prices to the board. On 2026-12-25 the 4:54 PM ET NFL run chose its markets
 * from catalogs read at 7:46 AM, so FG Made lines posted since were never asked
 * for. A refresh has its own durable cache behind it and must skip this one.
 */
export function providerFetchInit(
  fresh: boolean | undefined,
  revalidate: number,
  tags?: string[],
): NonNullable<Parameters<typeof fetch>[1]> {
  return fresh
    ? { cache: "no-store" }
    : { next: { revalidate, ...(tags ? { tags } : {}) } };
}
