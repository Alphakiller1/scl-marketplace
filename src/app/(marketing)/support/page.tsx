import { SclLogo } from "@/components/scl-logo";
import type { Metadata } from "next";
import { LifeBuoy, Mail } from "lucide-react";

import { SupportForm } from "@/components/scl/support-form";
import { SCL_BRAND_NAME } from "@/lib/brand";

export const metadata: Metadata = {
  title: "Support",
  description: `Contact ${SCL_BRAND_NAME} support.`,
};

export default function SupportPage() {
  return (
    <div className="mx-auto max-w-3xl px-4 py-10 sm:px-6 sm:py-14 lg:px-8">
      <header className="scl-masthead">
        <div className="flex items-center gap-2">
          <LifeBuoy
            className="size-5 text-[color:var(--scl-pink)]"
            aria-hidden
          />
          <p className="scl-eyebrow text-[color:var(--scl-muted-label)]">
            <SclLogo className="mr-1 inline-block size-7 align-middle" />
            Support
          </p>
        </div>
        <h1 className="scl-page-title mt-3">How can we help?</h1>
        <p className="text-muted-foreground mt-3 max-w-2xl leading-relaxed">
          Send account, profile, grading, package-link, or technical questions
          to the SCL team. Include the affected page when possible.
        </p>
      </header>

      <section className="border-border bg-card mt-8 rounded-2xl border p-5 max-[320px]:p-2.5 sm:p-7">
        <SupportForm />
      </section>

      <p className="text-muted-foreground mt-6 flex min-w-0 flex-wrap items-center gap-x-2 text-sm">
        <Mail className="size-4" aria-hidden />
        Prefer email? Write to{" "}
        <a
          className="scl-link inline-flex min-h-11 min-w-0 items-center [overflow-wrap:anywhere]"
          href="mailto:support@scl.com"
        >
          support@scl.com
        </a>
      </p>
    </div>
  );
}
