import type { Metadata } from "next";

import { CapperProfileView } from "./profile-view";
import { buildCapperHandleMetadata } from "@/lib/capper-profile-seo";

type ProfileParams = { params: Promise<{ handle: string }> };

/**
 * Cached per capper and refreshed behind the visitor. Reading `searchParams`
 * here would switch that off; `?window=` is rewritten to `./window/[window]`
 * in next.config.ts instead.
 */
export const revalidate = 60;

/** Built on first visit: the build has no reason to read every capper. */
export function generateStaticParams() {
  return [];
}

export async function generateMetadata({
  params,
}: ProfileParams): Promise<Metadata> {
  return buildCapperHandleMetadata((await params).handle);
}

export default async function CapperProfilePage({ params }: ProfileParams) {
  return <CapperProfileView handle={(await params).handle} />;
}
