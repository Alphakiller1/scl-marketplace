import Link from "next/link";

import { SCL_BRAND_NAME } from "@/lib/brand";

export function SiteFooter() {
  return (
    <footer className="border-border border-t">
      <div className="text-muted-foreground mx-auto flex max-w-[1400px] flex-col gap-4 px-4 py-10 text-sm leading-relaxed sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
        <p>
          © {new Date().getFullYear()} {SCL_BRAND_NAME}
        </p>
        <nav className="grid grid-cols-2 gap-x-2 max-[300px]:grid-cols-1 sm:flex sm:flex-wrap sm:gap-x-5 sm:gap-y-1">
          <Link
            href="/honors"
            className="hover:text-foreground border-border inline-flex min-h-11 min-w-11 items-center justify-center border-b text-center sm:border-0"
          >
            SCL Honors
          </Link>
          <Link
            href="/verification"
            className="hover:text-foreground border-border inline-flex min-h-11 min-w-11 items-center justify-center border-b text-center sm:border-0"
          >
            How verification works
          </Link>
          <Link
            href="/support"
            className="hover:text-foreground border-border inline-flex min-h-11 min-w-11 items-center justify-center border-b text-center sm:border-0"
          >
            Support
          </Link>
          <Link
            href="/terms"
            className="hover:text-foreground border-border inline-flex min-h-11 min-w-11 items-center justify-center border-b text-center sm:border-0"
          >
            Terms
          </Link>
          <Link
            href="/privacy"
            className="hover:text-foreground border-border inline-flex min-h-11 min-w-11 items-center justify-center border-b text-center sm:border-0"
          >
            Privacy
          </Link>
          <Link
            href="/responsible-gaming"
            className="hover:text-foreground border-border inline-flex min-h-11 min-w-11 items-center justify-center border-b text-center sm:border-0"
          >
            Responsible Gaming
          </Link>
          <Link
            href="/refund-policy"
            className="hover:text-foreground border-border inline-flex min-h-11 min-w-11 items-center justify-center border-b text-center sm:border-0"
          >
            Refund Policy
          </Link>
          <Link
            href="/disclaimer"
            className="hover:text-foreground border-border inline-flex min-h-11 min-w-11 items-center justify-center border-b text-center sm:border-0"
          >
            Disclaimer
          </Link>
        </nav>
      </div>
    </footer>
  );
}
