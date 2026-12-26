import Link from "next/link";
import { ArrowRight } from "lucide-react";

import { cn } from "@/lib/utils";

export function SectionHeader({
  title,
  subtitle,
  href,
  hrefLabel = "View all",
  icon: Icon,
  className,
}: {
  title: string;
  subtitle?: string;
  href?: string;
  hrefLabel?: string;
  icon?: React.ComponentType<{ className?: string }>;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-wrap items-start justify-between gap-x-3",
        className,
      )}
    >
      <div className="flex min-w-0 flex-1 basis-48 items-start gap-2.5">
        {Icon ? (
          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-[color:var(--scl-line)] bg-[color:var(--scl-ink-700)] text-[color:var(--scl-blue)]">
            <Icon className="size-4" aria-hidden />
          </span>
        ) : null}
        <div className="scl-section-mark min-w-0">
          <h2 className="scl-display text-lg leading-tight font-semibold tracking-[0.02em] normal-case">
            {title}
          </h2>
          {subtitle ? (
            <p className="text-muted-foreground mt-0.5 text-sm leading-relaxed">
              {subtitle}
            </p>
          ) : null}
        </div>
      </div>
      {href ? (
        <Link
          href={href}
          className="inline-flex min-h-11 max-w-full shrink-0 items-center gap-1 text-sm font-medium text-[color:var(--scl-muted-data)] hover:text-[color:var(--scl-text)] hover:underline"
        >
          {hrefLabel}
          <ArrowRight className="size-3.5" />
        </Link>
      ) : null}
    </div>
  );
}
