"use client";

import { useEffect, useState } from "react";
import { Copy, Download, Share2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import type { ReceiptRef } from "./receipt-share-button";
import { getSocialReceipt } from "@/lib/actions/receipt.action";
import {
  receiptDetails,
  receiptSlides,
  type SocialReceipt,
} from "@/lib/social-receipt";
import { renderReceipt } from "@/lib/receipt-graphic";
import {
  canvasPng,
  downloadRecap,
  RECAP_DIMENSIONS,
} from "@/lib/recap-graphic";
import type { RecapOptions } from "@/lib/recaps";

export default function ReceiptStudio({ kind, id }: ReceiptRef) {
  const [ticket, setTicket] = useState<SocialReceipt | null>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    getSocialReceipt({ kind, id })
      .then((data) => {
        if (active) setTicket(data);
      })
      .catch(() => {
        if (active) setTicket(null);
      });
    return () => {
      active = false;
    };
  }, [kind, id, attempt]);
  if (ticket === undefined) return <p role="status">Loading ticket…</p>;
  if (!ticket)
    return (
      <div role="alert">
        This receipt is unavailable.{" "}
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            setTicket(undefined);
            setAttempt((a) => a + 1);
          }}
        >
          Retry
        </Button>
      </div>
    );
  return <ReceiptEditor ticket={ticket} />;
}

function ReceiptEditor({ ticket }: { ticket: SocialReceipt }) {
  const [format, setFormat] = useState<RecapOptions["format"]>("portrait");
  const [page, setPage] = useState(0);
  const slides = receiptSlides(ticket.legs.length);
  const [caption, setCaption] = useState(() => receiptDetails(ticket).caption);
  const [preview, setPreview] = useState<{ file: File; url: string } | null>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    let url: string | undefined;
    const canvas = document.createElement("canvas");
    renderReceipt(canvas, ticket, format, page)
      .then(() => canvasPng(canvas))
      .then((blob) => {
        if (!active) return;
        const name = `SCL-${ticket.handle || "capper"}-receipt-${ticket.createdAt.getTime()}-${format}-${page + 1}.png`;
        const file = new File([blob], name, { type: "image/png" });
        url = URL.createObjectURL(file);
        setPreview({ file, url });
      })
      .catch(() => {
        if (active) setPreview(null);
      });
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [ticket, format, page, attempt]);
  function save() {
    if (preview) downloadRecap(preview.file, preview.file.name);
  }
  async function share() {
    if (!preview) return;
    const files = [preview.file];
    try {
      if (navigator.canShare?.({ files }) && navigator.share) {
        await navigator.share({ files, text: caption });
        return;
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
    }
    save();
    toast.info(
      "PNG downloaded. Copy your caption and attach the image in your social app.",
    );
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(caption);
      toast.success("Caption copied");
    } catch {
      toast.error("Select and copy the caption manually.");
    }
  }
  return (
    <div className="grid min-w-0 gap-4 sm:grid-cols-2 sm:items-start">
      <div className="min-w-0 space-y-2">
        <label className="block text-sm font-semibold">
          Graphic size
          <select
            className="bg-background mt-1 block h-11 w-full rounded-lg border px-2 text-base"
            value={format}
            onChange={(e) => {
              if (format === e.target.value) return;
              setPreview(undefined);
              setFormat(e.target.value as RecapOptions["format"]);
            }}
          >
            {(["portrait", "square", "story"] as const).map((key) => (
              <option value={key} key={key}>
                {key[0]!.toUpperCase() + key.slice(1)} ·{" "}
                {RECAP_DIMENSIONS[key].join(" × ")}
              </option>
            ))}
          </select>
        </label>
        {slides.length > 1 && (
          <div className="flex gap-1" role="group" aria-label="Receipt image">
            {slides.map(({ start, end }, i) => (
              <Button
                key={i}
                type="button"
                variant={page === i ? "default" : "outline"}
                className="h-11 flex-1"
                aria-pressed={page === i}
                onClick={() => {
                  if (page !== i) {
                    setPreview(undefined);
                    setPage(i);
                  }
                }}
              >
                Legs {start + 1}–{end}
              </Button>
            ))}
          </div>
        )}
        <div className="bg-background grid min-h-48 place-items-center rounded-xl border">
          {preview ? (
            // Generated locally. The preview and downloaded file share the same bytes.
            // eslint-disable-next-line @next/next/no-img-element
            <img
              className="max-h-[44dvh] w-full rounded-xl object-contain sm:max-h-[62dvh]"
              src={preview.url}
              alt={`${ticket.outcome} receipt for ${ticket.legs
                .slice(slides[page]!.start, slides[page]!.end)
                .map((l) => l.selection)
                .join(", ")}`}
            />
          ) : preview === null ? (
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setPreview(undefined);
                setAttempt((a) => a + 1);
              }}
            >
              Retry graphic
            </Button>
          ) : (
            <p role="status">Preparing graphic…</p>
          )}
        </div>
      </div>
      <div className="min-w-0 space-y-3">
        {ticket.outcome === "PENDING" && (
          <p className="bg-surface-2 rounded-lg border p-3 text-sm">
            This pick is pending. Sharing reveals the selections to your
            audience.
          </p>
        )}
        {slides.length > 1 && (
          <p className="text-muted-foreground text-sm">
            Save each image separately. The caption covers all legs.
          </p>
        )}
        <div className="grid gap-2">
          <Button
            type="button"
            className="scl-cta-brand h-11"
            disabled={!preview}
            onClick={save}
          >
            <Download aria-hidden />
            Download PNG
          </Button>
          <Button
            type="button"
            className="h-11"
            variant="outline"
            disabled={!preview}
            onClick={share}
          >
            <Share2 aria-hidden />
            Share graphic
          </Button>
        </div>
        <label className="block font-semibold">
          Post caption
          <textarea
            className="bg-background mt-1 block min-h-32 w-full rounded-lg border p-2 text-base font-normal"
            rows={6}
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
          />
        </label>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            className="min-h-11"
            variant="outline"
            onClick={copy}
          >
            <Copy aria-hidden /> Copy caption
          </Button>
          <Button
            type="button"
            className="min-h-11"
            variant="ghost"
            onClick={() => setCaption(receiptDetails(ticket).caption)}
          >
            Reset
          </Button>
        </div>
        <p className="text-muted-foreground text-sm">
          Choose Instagram, X or Messages in your device’s share menu. If file
          sharing is unavailable, the PNG downloads instead.
        </p>
      </div>
    </div>
  );
}
