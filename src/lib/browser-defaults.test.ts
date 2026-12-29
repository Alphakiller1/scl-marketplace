import assert from "node:assert/strict";
import test from "node:test";
import config from "../../next.config";
test("site response defaults include a report-only policy", async () => {
  const rules = await config.headers?.();
  const headers = new Headers(
    rules
      ?.find((rule) => rule.source === "/:path*")
      ?.headers.map(({ key, value }) => [key, value] as [string, string]),
  );
  assert.equal(headers.get("x-content-type-options"), "nosniff");
  assert.equal(headers.get("x-frame-options"), "SAMEORIGIN");
  assert.equal(
    headers.get("referrer-policy"),
    "strict-origin-when-cross-origin",
  );
  assert.match(headers.get("permissions-policy") ?? "", /geolocation=\(\)/);
  assert.equal(headers.has("content-security-policy"), false);
  assert.match(
    headers.get("content-security-policy-report-only") ?? "",
    /report-uri \/api\/csp-report/,
  );
  assert.match(
    headers.get("content-security-policy-report-only") ?? "",
    /report-to scl-policy/,
  );
  assert.equal(
    headers.get("reporting-endpoints"),
    'scl-policy="/api/csp-report"',
  );
});
test("report delivery returns an empty, uncacheable acknowledgment", async () => {
  const { POST } = await import("../app/api/csp-report/route");
  const response = POST();
  assert.equal(response.status, 204);
  assert.equal(response.body, null);
  assert.equal(response.headers.get("cache-control"), "no-store");
});
