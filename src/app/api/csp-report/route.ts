/**
 * Count reports through aggregate route metrics only. A report can contain
 * private document URLs, so never parse, log, store or forward the body.
 * Delivery may batch multiple violations into a single request.
 */
export function POST() {
  return new Response(null, {
    status: 204,
    headers: { "Cache-Control": "no-store" },
  });
}
