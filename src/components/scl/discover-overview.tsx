import { SclLogo } from "@/components/scl-logo";

export function DiscoverOverview() {
  return (
    <header className="scl-masthead">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div>
          <div className="scl-eyebrow flex items-center gap-2 text-[color:var(--scl-muted-data)]">
            <SclLogo className="size-7 shrink-0" />
            Public evidence directory
          </div>
          <h1 className="scl-page-title mt-1.5">Discover</h1>
          <p className="text-muted-foreground mt-2 max-w-3xl text-sm leading-snug sm:text-[0.95rem]">
            Explore cappers through evidence-based views of record,
            verification, specialization, and pricing.
          </p>
        </div>
      </div>
    </header>
  );
}
