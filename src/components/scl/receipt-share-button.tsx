"use client";

import { lazy, Suspense, useState } from "react";
import { Share2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogTrigger,
} from "@/components/ui/dialog";

const ReceiptStudio = lazy(() => import("./receipt-studio"));

export type ReceiptRef = { kind: "straight" | "parlay"; id: string };

export function ReceiptShareButton({ kind, id }: ReceiptRef) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          <Button
            type="button"
            variant="outline"
            className="h-11 gap-2 text-sm"
          />
        }
      >
        <Share2 aria-hidden /> Share receipt
      </DialogTrigger>
      {open && (
        <DialogContent className="max-h-[92dvh] grid-cols-[minmax(0,1fr)] overflow-y-auto sm:max-w-2xl">
          <div className="pr-7">
            <DialogTitle className="scl-display text-2xl">
              Share pick receipt
            </DialogTitle>
            <DialogDescription>
              Preview your PNG and edit the caption. Nothing posts
              automatically.
            </DialogDescription>
          </div>
          <Suspense fallback={<p role="status">Loading ticket…</p>}>
            <ReceiptStudio kind={kind} id={id} />
          </Suspense>
        </DialogContent>
      )}
    </Dialog>
  );
}
