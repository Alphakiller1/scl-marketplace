"use client";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { downloadRecap } from "@/lib/recap-graphic";

export type RecapShareTarget = "instagram" | "twitter" | "messages";
export type RecapShare = {
  png: Blob;
  caption: string;
  filename: string;
  target: RecapShareTarget;
};
export function RecapShareDialog({
  share,
  onClose,
  onCaptionChange,
}: {
  share: RecapShare;
  onClose: () => void;
  /** Keeps an edit made here from being lost when the dialog closes. */
  onCaptionChange?: (caption: string) => void;
}) {
  const preview = useRef<HTMLImageElement>(null);
  const [caption, setCaption] = useState(share.caption);
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    const image = preview.current;
    if (!image) return;
    const url = URL.createObjectURL(share.png);
    image.src = url;
    return () => {
      image.removeAttribute("src");
      URL.revokeObjectURL(url);
    };
  }, [share.png]);
  const label = {
    instagram: "Instagram",
    twitter: "X / Twitter",
    messages: "Messages",
  }[share.target];
  async function copy() {
    try {
      await navigator.clipboard.writeText(caption);
      toast.success("Caption copied");
    } catch {
      toast.error("Clipboard unavailable. Select and copy the caption below.");
    }
  }
  function download() {
    downloadRecap(share.png, share.filename);
    setSaved(true);
  }

  /** Every text-only handoff saves the PNG first, so "attach it" is true. */
  function keep() {
    if (!saved) download();
  }

  async function handoff() {
    if (share.target === "twitter") {
      keep();
      window.open(
        "https://twitter.com/intent/tweet?text=" + encodeURIComponent(caption),
        "_blank",
        "noopener,noreferrer",
      );
      toast.info("Graphic saved to your downloads. Attach it in the composer.");
      return;
    }
    try {
      const file = new File([share.png], share.filename, { type: "image/png" });
      if (navigator.canShare?.({ files: [file] }) && navigator.share) {
        await navigator.share({ files: [file], text: caption });
        return;
      }
      keep();
      if (share.target === "messages") {
        window.location.href = "sms:?body=" + encodeURIComponent(caption);
        toast.info("Graphic saved to your downloads. Attach it in Messages.");
      } else
        toast.info(
          "Graphic saved to your downloads. Upload it in Instagram - device file sharing is unavailable here.",
        );
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError"))
        toast.error("Sharing failed. The graphic is in your downloads.");
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <DialogTitle>Share to {label}</DialogTitle>
        <DialogDescription>
          {share.target === "twitter"
            ? "X only accepts text from a link, so the PNG is saved to your downloads to attach there."
            : "Choose the app in your device share sheet. Where that is unavailable the PNG is saved to your downloads instead."}{" "}
          No post is sent automatically.
        </DialogDescription>
        {/* Generated local blob; next/image cannot optimize browser object URLs. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          ref={preview}
          alt="Exact recap graphic to share"
          className="mx-auto max-h-80 max-w-full object-contain"
        />
        <label htmlFor="recap-share-caption" className="font-medium">
          Caption
        </label>
        <textarea
          id="recap-share-caption"
          className="border-input bg-background min-h-32 w-full rounded-lg border p-3 text-base"
          value={caption}
          onChange={(e) => {
            setCaption(e.target.value);
            onCaptionChange?.(e.target.value);
          }}
        />
        <div className="flex flex-wrap gap-2">
          <Button className="min-h-10" onClick={download}>
            {saved ? "Download again" : "Download PNG"}
          </Button>
          <Button variant="outline" className="min-h-10" onClick={copy}>
            Copy caption
          </Button>
          <Button variant="outline" className="min-h-10" onClick={handoff}>
            {share.target === "twitter"
              ? "Save PNG and open X"
              : "Open sharing"}
          </Button>
        </div>
        <p className="text-muted-foreground text-sm">
          Direct account publishing is not connected. You choose the audience
          and confirm in the social app.
        </p>
      </DialogContent>
    </Dialog>
  );
}
