"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Plus } from "lucide-react";

// Keep the action in the sticky header so it never covers forms or receipts.
const OWN_PRIMARY_ACTION = ["/dashboard/picks/new", "/dashboard/profile"];

export function NewPickFab() {
  const pathname = usePathname();
  if (OWN_PRIMARY_ACTION.some((route) => pathname?.startsWith(route)))
    return null;
  return (
    <Link
      href="/dashboard/picks/new"
      aria-label="New Pick"
      title="New Pick"
      className="bg-primary text-primary-foreground hidden size-11 shrink-0 items-center justify-center rounded-full @min-[20rem]/header:inline-flex @min-[40rem]/header:hidden"
    >
      <Plus className="size-5" aria-hidden />
    </Link>
  );
}
