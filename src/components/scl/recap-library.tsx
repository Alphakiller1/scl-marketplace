"use client";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { EmptyState, SkeletonCard } from "@/components/scl/states";
import { downloadRecap } from "@/lib/recap-graphic";
import {
  listRecapCaptures,
  removeRecapCapture,
  saveRecapCapture,
  type RecapCapture,
} from "@/lib/recap-captures";
import {
  RecapShareDialog,
  type RecapShare,
} from "@/components/scl/recap-share-dialog";
function CaptureCard({
  capture,
  onRemove,
  onShare,
}: {
  capture: RecapCapture;
  onRemove: () => void;
  onShare: (share: RecapShare) => void;
}) {
  const preview = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const image = preview.current;
    if (!image) return;
    const url = URL.createObjectURL(capture.png);
    image.src = url;
    return () => {
      image.removeAttribute("src");
      URL.revokeObjectURL(url);
    };
  }, [capture.png]);
  return (
    <article className="border-border bg-card min-w-0 space-y-3 rounded-xl border p-4">
      {/* Local immutable snapshot, not a remotely optimizable asset. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        ref={preview}
        alt={capture.title}
        className="mx-auto max-h-96 max-w-full object-contain"
      />
      <h3 className="font-semibold">{capture.title}</h3>
      <p className="text-muted-foreground text-sm">
        {new Date(capture.createdAt).toLocaleString()}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          className="min-h-10"
          onClick={() =>
            downloadRecap(capture.png, capture.filename ?? "scl-recap.png")
          }
        >
          Download PNG
        </Button>
        <Button
          variant="outline"
          className="min-h-10"
          onClick={() =>
            onShare({
              png: capture.png,
              caption: capture.caption,
              filename: capture.filename ?? "scl-recap.png",
              target: "instagram",
            })
          }
        >
          Instagram
        </Button>
        <Button
          variant="outline"
          className="min-h-10"
          onClick={() =>
            onShare({
              png: capture.png,
              caption: capture.caption,
              filename: capture.filename ?? "scl-recap.png",
              target: "twitter",
            })
          }
        >
          X / Twitter
        </Button>
        <Button
          variant="outline"
          className="min-h-10"
          onClick={() =>
            onShare({
              png: capture.png,
              caption: capture.caption,
              filename: capture.filename ?? "scl-recap.png",
              target: "messages",
            })
          }
        >
          Messages
        </Button>
        <Button variant="destructive" className="min-h-10" onClick={onRemove}>
          Remove
        </Button>
      </div>
    </article>
  );
}
export function RecapLibrary({ userId }: { userId: string }) {
  const [items, setItems] = useState<RecapCapture[] | null>(null),
    [error, setError] = useState(""),
    [share, setShare] = useState<RecapShare | null>(null);
  useEffect(() => {
    let active = true;
    listRecapCaptures(userId)
      .then((rows) => {
        if (active) setItems(rows);
      })
      .catch(() => {
        if (active)
          setError(
            "Saved recaps are unavailable in this browser. You can still download graphics directly.",
          );
      });
    return () => {
      active = false;
    };
  }, [userId]);
  /**
   * A capture can be the only copy of a graphic, so removal is undoable
   * rather than guarded by a confirm: the row is kept in memory and written
   * back if the capper takes it back.
   */
  async function remove(capture: RecapCapture) {
    try {
      await removeRecapCapture(capture.id, userId);
      setItems((items) => items?.filter((i) => i.id !== capture.id) ?? []);
      toast.success("Capture removed", {
        action: {
          label: "Undo",
          onClick: async () => {
            try {
              await saveRecapCapture(capture);
              setItems((items) =>
                [capture, ...(items ?? [])].sort((a, b) =>
                  b.createdAt.localeCompare(a.createdAt),
                ),
              );
              toast.success("Capture restored");
            } catch {
              toast.error("Could not restore this capture.");
            }
          },
        },
      });
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Could not remove this capture.",
      );
    }
  }
  if (error)
    return (
      <EmptyState title="Couldn’t load saved recaps" description={error} />
    );
  if (!items) return <SkeletonCard />;
  return (
    <div className="space-y-4">
      <p className="text-muted-foreground text-sm">
        Saved on this device for your account. Each capture preserves the exact
        graphic and caption at the time you saved it. Download a copy to keep it
        outside this browser.
      </p>
      {!items.length ? (
        <EmptyState
          title="No captures yet"
          description="Create a recap, then choose Save capture to keep the finished graphic here."
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {items.map((c) => (
            <CaptureCard
              key={c.id}
              capture={c}
              onRemove={() => remove(c)}
              onShare={setShare}
            />
          ))}
        </div>
      )}
      {share ? (
        <RecapShareDialog share={share} onClose={() => setShare(null)} />
      ) : null}
    </div>
  );
}
