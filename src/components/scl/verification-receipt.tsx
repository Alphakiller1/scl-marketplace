"use client";
import { ReceiptShareButton } from "@/components/scl/receipt-share-button";
import { useEffect, useRef } from "react";
import Link from "next/link";
import { ArrowRight, CircleCheck } from "lucide-react";
import {
  PickReceiptTicket,
  type LegPreview,
} from "@/components/scl/pick-receipt-ticket";
import { ReceiptStack } from "@/components/scl/receipt-stack";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  submissionReceiptCopy,
  type SubmissionReceipt,
} from "@/lib/verification";

export function VerificationReceipt({
  receipt,
  legs,
  picksHref = "/dashboard/picks",
  onMakeAnotherSelection,
  className,
}: {
  receipt: SubmissionReceipt;
  legs?: LegPreview[];
  picksHref?: string;
  onMakeAnotherSelection?: () => void;
  className?: string;
}) {
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    title.current?.focus();
  }, []);
  const copy = submissionReceiptCopy(receipt);
  return (
    <div className={cn("mx-auto max-w-md space-y-4", className)}>
      <header>
        <p className="text-muted-foreground flex items-center gap-2 text-sm font-semibold">
          {(receipt.kind !== "bulk" || receipt.submittedCount > 0) && (
            <CircleCheck className="size-4" aria-hidden />
          )}
          Pick receipt
        </p>
        <h1
          ref={title}
          tabIndex={-1}
          className="scl-display scroll-mt-24 text-3xl font-bold outline-none sm:text-4xl"
        >
          {copy.headline}
        </h1>
      </header>
      {receipt.kind === "bulk" ? (
        <ReceiptStack receipt={receipt} />
      ) : (
        <>
          <PickReceiptTicket receipt={receipt} legs={legs} />
          {receipt.receiptId && (
            <ReceiptShareButton kind={receipt.kind} id={receipt.receiptId} />
          )}
        </>
      )}
      <div className="space-y-2">
        <Button
          className="scl-cta-brand scl-pick-action h-auto min-h-12 w-full"
          render={<Link href={picksHref} />}
          nativeButton={false}
        >
          View my picks <ArrowRight aria-hidden />
        </Button>
        {onMakeAnotherSelection && (
          <Button
            type="button"
            variant="ghost"
            className="h-auto min-h-12 w-full text-base whitespace-normal"
            onClick={onMakeAnotherSelection}
          >
            Make Another Selection
          </Button>
        )}
      </div>
    </div>
  );
}
