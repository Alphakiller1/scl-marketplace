import assert from "node:assert/strict";
import test from "node:test";
import {
  INLINE_NAV_MAX_ITEMS,
  inlineNavClass,
  navIsCompact,
  navIsCrowded,
  navSheetTriggerClass,
} from "@/lib/app-nav-breakpoint";
import { CAPPER_NAV } from "@/lib/capper-navigation";

const nav = (count: number) =>
  Array.from({ length: count }, (_, i) => ({ href: `/n${i}`, label: `N${i}` }));

test("navs up to five labels go inline from 40rem", () => {
  for (let count = 1; count <= INLINE_NAV_MAX_ITEMS; count++) {
    assert.equal(navIsCompact(nav(count)), false, `${count} items`);
    assert.equal(inlineNavClass(nav(count)), "@min-[40rem]/header:flex");
    assert.equal(
      navSheetTriggerClass(nav(count)),
      "@min-[40rem]/header:hidden",
    );
  }
});

test("a sixth label moves the inline nav to 62rem and the sheet with it", () => {
  const six = nav(6);
  assert.equal(navIsCompact(six), true);
  assert.equal(inlineNavClass(six), "@min-[62rem]/header:flex");
  assert.equal(navSheetTriggerClass(six), "@min-[62rem]/header:hidden");
});

test("a crowded nav waits for the uncapped header", () => {
  const nine = nav(9);
  assert.equal(navIsCrowded(nine), true);
  assert.equal(navIsCrowded(nav(7)), false);
  assert.equal(inlineNavClass(nine), "@min-[76rem]/header:flex");
  assert.equal(navSheetTriggerClass(nine), "@min-[76rem]/header:hidden");
});

test("the inline nav and the sheet trigger never both hide or both show", () => {
  for (const count of [3, 5, 6, 9]) {
    const breakpoint = (value: string) =>
      value.slice(0, value.lastIndexOf(":"));
    assert.equal(
      breakpoint(inlineNavClass(nav(count))),
      breakpoint(navSheetTriggerClass(nav(count))),
      `${count} items`,
    );
  }
});

test("capper navigation is the compact case and keeps Recaps after Profile", () => {
  assert.equal(navIsCompact(CAPPER_NAV), true);
  const labels = CAPPER_NAV.map((item) => item.label);
  assert.equal(labels.indexOf("Recaps"), labels.indexOf("Profile") + 1);
  assert.equal(labels.at(-1), "Recaps");
});
