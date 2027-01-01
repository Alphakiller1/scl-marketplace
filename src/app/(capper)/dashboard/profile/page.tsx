import Link from "next/link";
import { KeyRound, UserCog } from "lucide-react";

import { getCurrentUser } from "@/lib/session";
import { ensureCapperProfileByUserId } from "@/lib/queries/profile";
import { SectionHeader } from "@/components/scl/section";
import { Button } from "@/components/ui/button";
import { ProfileForm } from "./profile-form";

export const metadata = { title: "Profile" };

export default async function ProfileSettingsPage() {
  // Layout already ran requireCapperAccess — reuse cached session user.
  const user = await getCurrentUser();
  if (!user) return null;
  const profile = await ensureCapperProfileByUserId(user.id);

  return (
    <div className="@container/main space-y-6">
      <SectionHeader
        page
        icon={UserCog}
        title="Capper Identity"
        subtitle="Shape how your record appears across SCL"
      />

      {profile ? (
        <ProfileForm
          key={profile.user.username ?? "no-handle"}
          profile={profile}
        />
      ) : (
        <div className="border-border bg-card text-muted-foreground rounded-xl border p-6 text-sm">
          Couldn&apos;t load your capper profile. Refresh and try again.
        </div>
      )}

      {/* Security is a different job from shaping a public profile. It sat
          above the form, between the page title and the account standing,
          which is what made this page feel unordered. */}
      <div className="border-border bg-card flex flex-col gap-3 rounded-xl border p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <p className="text-sm font-semibold">Account &amp; security</p>
          <p className="text-muted-foreground mt-0.5 text-sm">
            Change your password or delete your account.
          </p>
        </div>
        <Button
          size="sm"
          variant="outline"
          className="min-h-11 shrink-0"
          render={<Link href="/dashboard/security" />}
          nativeButton={false}
        >
          <KeyRound className="size-4" aria-hidden />
          Manage account
        </Button>
      </div>
    </div>
  );
}
