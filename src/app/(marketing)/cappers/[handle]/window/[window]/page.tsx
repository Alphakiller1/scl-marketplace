import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { CapperProfileView } from "../../profile-view";
import { buildCapperHandleMetadata } from "@/lib/capper-profile-seo";
import { isProfilePerfWindow } from "@/lib/profile-performance-windows";

type WindowParams = { params: Promise<{ handle: string; window: string }> };

/** `/cappers/<handle>?window=30d`, as recap captions link it (next.config.ts). */
export const revalidate = 60;

export function generateStaticParams() {
  return [];
}

export async function generateMetadata({
  params,
}: WindowParams): Promise<Metadata> {
  const { handle, window } = await params;
  return buildCapperHandleMetadata(handle, window);
}

export default async function CapperProfileWindowPage({
  params,
}: WindowParams) {
  const { handle, window } = await params;
  if (!isProfilePerfWindow(window)) notFound();
  return <CapperProfileView handle={handle} requestedWindow={window} />;
}
