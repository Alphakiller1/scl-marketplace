"use client";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/scl/states";
export default function RecapsError({ reset }: { reset: () => void }) {
  return (
    <EmptyState
      headingLevel="h1"
      title="Couldn’t load your recaps"
      description="Your results were not changed. Try loading the studio again."
      action={<Button onClick={reset}>Try again</Button>}
    />
  );
}
