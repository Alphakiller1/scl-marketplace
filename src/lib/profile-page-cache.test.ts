import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { PROFILE_PERF_WINDOWS } from "@/lib/profile-performance-windows";

const ROOT = "src/app/(marketing)/cappers/[handle]";
const read = (path: string) => readFileSync(path, "utf8");
/** Comments explain what must not be used; only the code is checked. */
const code = (path: string) =>
  read(path)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");

const ROUTES = [`${ROOT}/page.tsx`, `${ROOT}/window/[window]/page.tsx`];

test("both profile routes stay cached pages", () => {
  for (const path of ROUTES) {
    assert.match(code(path), /export const revalidate = 60/, path);
    assert.match(code(path), /export function generateStaticParams/, path);
  }
  for (const path of [...ROUTES, `${ROOT}/profile-view.tsx`]) {
    // Any of these makes every visitor wait for a full rebuild.
    assert.doesNotMatch(
      code(path),
      /searchParams|next\/headers|no-store|force-dynamic|whop-sync/,
      path,
    );
  }
});

test("every profile window has a rewrite", () => {
  const listed = read("next.config.ts").match(/\(\?<window>([^)]+)\)/)?.[1];
  assert.deepEqual(
    listed?.split("|").sort(),
    PROFILE_PERF_WINDOWS.map((entry) => entry.key).sort(),
  );
});

test("functions run beside the us-west-2 database", () => {
  const config = JSON.parse(read("vercel.json")) as { regions?: string[] };
  assert.deepEqual(config.regions, ["pdx1"]);
});
