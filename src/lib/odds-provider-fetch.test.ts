import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import { providerFetchInit } from "@/lib/odds-provider-fetch";

const read = (file: string) =>
  fs.readFileSync(path.join(process.cwd(), file), "utf8");

test("browsing keeps the response cache; a refresh skips it", () => {
  assert.deepEqual(providerFetchInit(true, 60), { cache: "no-store" });
  assert.deepEqual(providerFetchInit(false, 60, ["t"]), {
    next: { revalidate: 60, tags: ["t"] },
  });
});

test("populate and event-board buys go to the provider live", () => {
  const api = read("src/lib/odds-api.ts");
  assert.match(api, /providerFetchInit\(purpose === "board"/);
  const catalog = api.slice(
    api.indexOf("async function fetchEventMarketCatalog"),
  );
  assert.match(catalog, /cache: "no-store"/);
  assert.match(
    read("src/app/api/cron/odds-populate/route.ts"),
    /fetchUpcomingOdds\(sport, \{\s*\.\.\.options,\s*fresh: true/,
  );
});
