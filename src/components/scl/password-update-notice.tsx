import Link from "next/link";
import { ShieldAlert } from "lucide-react";

import { Button } from "@/components/ui/button";
import { PASSWORD_POLICY_SUMMARY } from "@/lib/password-policy";

/**
 * Prompt shown to a capper who signed in with a password carried over from the
 * previous platform that no longer meets the current requirements. Deliberately
 * a prompt and not a wall — the account works normally until they change it, and
 * the emailed notice says the same thing.
 */
export function PasswordUpdateNotice() {
  return (
    <div className="border-border bg-surface-2 mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2">
      <div className="flex min-w-0 flex-1 basis-48 items-start gap-2">
        <ShieldAlert
          className="mt-0.5 size-5 shrink-0 text-[color:var(--scl-blue)]"
          aria-hidden
        />
        <div className="min-w-0">
          <p className="text-muted-foreground text-sm leading-relaxed">
            Your previous SCL password is too short. Use{" "}
            {PASSWORD_POLICY_SUMMARY} when you update it.
          </p>
        </div>
      </div>
      <Button
        size="sm"
        variant="outline"
        className="min-h-11 shrink-0"
        render={<Link href="/dashboard/security" />}
        nativeButton={false}
      >
        Update password
      </Button>
    </div>
  );
}
