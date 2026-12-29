import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { STOREFRONT_AFFILIATE_DISCLOSURE } from "./cold-start-copy";
const read = (name: string) =>
  readFileSync("src/components/scl/" + name + ".tsx", "utf8");
test("both offer surfaces explain commission next to checkout", () => {
  assert.match(STOREFRONT_AFFILIATE_DISCLOSURE, /SCL may earn a commission/);
  for (const page of ["packages-register", "package-card"]) {
    const text = read(page);
    assert.match(
      text,
      /<PackageCheckoutLink[\s\S]{1,540}STOREFRONT_AFFILIATE_DISCLOSURE/,
    );
  }
  assert.match(read("package-checkout-link"), /prefetch=\{false\}/);
});
test("board package links lead to the whole storefront before checkout", () => {
  const text = read("leaderboard");
  assert.equal(text.split("#storefront").length - 1, 2);
  assert.doesNotMatch(text, /publicOffers\.purchasePath/);
  assert.match(read("capper-storefront"), /id="storefront"/);
});
