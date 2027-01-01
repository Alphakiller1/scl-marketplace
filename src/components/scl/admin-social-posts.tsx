"use client";
import { useRef, useState, useTransition } from "react";
import { ImagePlus, Loader2, Plus, Send, Trash2, X } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/scl/states";
import { SectionHeader } from "@/components/scl/section";
import {
  cancelSocialPostAction,
  deleteSocialPostAction,
  saveSocialPostAction,
} from "@/lib/actions/social-post.action";
import { formatEtInstant, fromEtInput, toEtInput } from "@/lib/et-day";
import type { SocialPostInput } from "@/lib/schemas/social-post.schema";
import { prepareSocialImage } from "@/lib/social-image-client";
import {
  effectiveIncludesLink,
  formatPostCost,
  SOCIAL_IMAGE_TYPES,
  SOCIAL_POST_NAME_MAX,
  socialPostRemaining,
  type SocialPostStatus,
} from "@/lib/social-posts";

const field =
  "border-input bg-background focus-visible:ring-ring min-h-11 w-full min-w-0 rounded-lg border px-3 py-2 text-base focus-visible:ring-2";

export type SocialPostRow = {
  id: string;
  name: string;
  caption: string;
  includeLink: boolean;
  imageUrl: string | null;
  imageType: string | null;
  scheduledAt: string | null;
  status: SocialPostStatus;
  postedAt: string | null;
  postUrl: string | null;
  attempts: number;
  lastError: string | null;
};

type Draft = {
  id?: string;
  name: string;
  caption: string;
  includeLink: boolean;
  imageUrl: string;
  imagePath: string;
  imageType: string;
  /** `YYYY-MM-DDTHH:MM` on the Eastern clock, or blank for now. */
  scheduledLocal: string;
};

function newDraft(): Draft {
  return {
    name: "",
    caption: "",
    includeLink: false,
    imageUrl: "",
    imagePath: "",
    imageType: "",
    scheduledLocal: "",
  };
}

function toDraft(post: SocialPostRow): Draft {
  return {
    id: post.id,
    name: post.name,
    caption: post.caption,
    includeLink: post.includeLink,
    imageUrl: post.imageUrl ?? "",
    imagePath: "",
    imageType: post.imageType ?? "",
    scheduledLocal: post.scheduledAt
      ? toEtInput(new Date(post.scheduledAt))
      : "",
  };
}

function statusLabel(post: SocialPostRow): string {
  switch (post.status) {
    case "POSTED":
      return post.postedAt
        ? `Posted ${formatEtInstant(post.postedAt)}`
        : "Posted";
    case "CANCELED":
      return "Canceled";
    case "FAILED":
      return "Failed";
    default:
      return post.scheduledAt
        ? `Scheduled for ${formatEtInstant(post.scheduledAt)}`
        : "Posting at the next run";
  }
}

export function AdminSocialPosts({
  posts,
  storageReady,
}: {
  posts: SocialPostRow[];
  storageReady: boolean;
}) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [uploading, setUploading] = useState(false);
  const [pending, start] = useTransition();
  const fileInput = useRef<HTMLInputElement>(null);

  function patch(next: Partial<Draft>) {
    setDraft((current) => (current ? { ...current, ...next } : current));
  }

  async function upload(file: File) {
    setUploading(true);
    try {
      const body = new FormData();
      body.append("file", await prepareSocialImage(file));
      const response = await fetch("/api/admin/social-posts/image", {
        method: "POST",
        body,
      });
      const payload = (await response.json().catch(() => null)) as {
        url?: string;
        path?: string;
        contentType?: string;
        error?: string;
      } | null;
      if (!response.ok || !payload?.url) {
        toast.error(payload?.error ?? "That image could not be uploaded.");
        return;
      }
      patch({
        imageUrl: payload.url,
        imagePath: payload.path ?? "",
        imageType: payload.contentType ?? "",
      });
      toast.success("Image ready.");
    } catch {
      toast.error("That image could not be uploaded.");
    } finally {
      setUploading(false);
      if (fileInput.current) fileInput.current.value = "";
    }
  }

  function save() {
    if (!draft) return;
    const scheduledAt = draft.scheduledLocal
      ? fromEtInput(draft.scheduledLocal)
      : null;
    if (draft.scheduledLocal && !scheduledAt) {
      toast.error("Choose a valid date and time.");
      return;
    }
    start(async () => {
      const result = await saveSocialPostAction({
        ...(draft.id ? { id: draft.id } : {}),
        name: draft.name,
        caption: draft.caption,
        includeLink: draft.includeLink,
        imageUrl: draft.imageUrl,
        imagePath: draft.imagePath,
        imageType: draft.imageType as SocialPostInput["imageType"],
        scheduledAt: scheduledAt ? scheduledAt.toISOString() : "",
      });
      if (result.ok) {
        toast.success(
          draft.scheduledLocal ? "Post scheduled." : "Queued for the next run.",
        );
        setDraft(null);
      } else {
        toast.error(result.error);
      }
    });
  }

  function cancel(post: SocialPostRow) {
    start(async () => {
      const result = await cancelSocialPostAction(post.id);
      if (result.ok) toast.success("Canceled.");
      else toast.error(result.error);
    });
  }

  function remove(post: SocialPostRow) {
    start(async () => {
      const result = await deleteSocialPostAction(post.id);
      if (result.ok) toast.success("Removed.");
      else toast.error(result.error);
    });
  }

  const remaining = draft
    ? socialPostRemaining(draft.caption, draft.includeLink)
    : 0;
  const billed = draft
    ? effectiveIncludesLink(draft.caption, draft.includeLink)
    : false;

  return (
    <section className="space-y-4">
      <SectionHeader
        icon={Send}
        title="Ad-hoc posts"
        subtitle="Your own photo and caption, posted now or at a time you choose."
      />

      {!storageReady ? (
        <p role="alert" className="text-neg text-sm">
          Ad-hoc post storage is unavailable. Apply the database migration, then
          reload this page.
        </p>
      ) : null}

      {storageReady && !draft ? (
        <Button size="sm" onClick={() => setDraft(newDraft())}>
          <Plus className="size-4" aria-hidden /> New post
        </Button>
      ) : null}

      {draft ? (
        <div className="border-border bg-card space-y-4 rounded-xl border p-4">
          <div className="space-y-2">
            <label htmlFor="post-name" className="text-sm font-semibold">
              Name
              <span className="text-muted-foreground block font-normal">
                For your list only — never posted.
              </span>
            </label>
            <input
              id="post-name"
              className={field}
              value={draft.name}
              maxLength={SOCIAL_POST_NAME_MAX}
              placeholder="Week 17 promo"
              onChange={(e) => patch({ name: e.target.value })}
            />
          </div>

          <div className="space-y-2">
            <span className="text-sm font-semibold">Image</span>
            {draft.imageUrl ? (
              <div className="flex items-start gap-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={draft.imageUrl}
                  alt="The image this post will carry"
                  className="border-border max-h-40 rounded-lg border object-contain"
                />
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    patch({ imageUrl: "", imagePath: "", imageType: "" })
                  }
                >
                  <X className="size-4" aria-hidden /> Remove
                </Button>
              </div>
            ) : (
              <div>
                <input
                  ref={fileInput}
                  id="post-image"
                  type="file"
                  className="sr-only"
                  accept={[...SOCIAL_IMAGE_TYPES, ".heic", ".heif"].join(",")}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void upload(file);
                  }}
                />
                <Button
                  size="sm"
                  variant="outline"
                  disabled={uploading}
                  onClick={() => fileInput.current?.click()}
                >
                  {uploading ? (
                    <Loader2 className="size-4 animate-spin" aria-hidden />
                  ) : (
                    <ImagePlus className="size-4" aria-hidden />
                  )}
                  {uploading ? "Uploading…" : "Choose a photo"}
                </Button>
                <p className="text-muted-foreground mt-2 text-sm">
                  PNG, JPEG, WebP or an iPhone photo. Large photos are resized
                  for you.
                </p>
              </div>
            )}
          </div>

          <div className="space-y-2">
            <label htmlFor="post-caption" className="text-sm font-semibold">
              Caption
            </label>
            <textarea
              id="post-caption"
              className={field + " min-h-32"}
              value={draft.caption}
              maxLength={2000}
              onChange={(e) => patch({ caption: e.target.value })}
            />
            <p
              className={
                remaining < 0
                  ? "text-destructive text-sm"
                  : "text-muted-foreground text-sm"
              }
            >
              {remaining < 0
                ? `${Math.abs(remaining)} characters over X's limit.`
                : `${remaining} characters left.`}
            </p>
          </div>

          <label className="flex min-h-11 cursor-pointer items-start justify-between gap-4 text-sm">
            <span>
              Include the leaderboard link
              <span className="text-muted-foreground block">
                {billed && !draft.includeLink
                  ? `Your caption already contains a link, so X bills this at ${formatPostCost(true)}.`
                  : `This post will cost ${formatPostCost(billed)}. X charges ${formatPostCost(true)} for a post with a link and ${formatPostCost(false)} without.`}
              </span>
            </span>
            <input
              type="checkbox"
              className="accent-primary mt-1 size-5"
              checked={draft.includeLink}
              onChange={(e) => patch({ includeLink: e.target.checked })}
            />
          </label>

          <div className="space-y-2">
            <label htmlFor="post-when" className="text-sm font-semibold">
              When (Eastern time)
              <span className="text-muted-foreground block font-normal">
                Leave blank to go out at the next run, within 15 minutes.
              </span>
            </label>
            <input
              id="post-when"
              type="datetime-local"
              className={field}
              value={draft.scheduledLocal}
              onChange={(e) => patch({ scheduledLocal: e.target.value })}
            />
          </div>

          <div className="flex flex-wrap gap-2">
            <Button onClick={save} disabled={pending || uploading}>
              <Send className="size-4" aria-hidden />
              {draft.scheduledLocal ? "Schedule post" : "Publish"}
            </Button>
            <Button
              variant="ghost"
              onClick={() => setDraft(null)}
              disabled={pending}
            >
              Cancel
            </Button>
          </div>
        </div>
      ) : null}

      {storageReady && posts.length === 0 && !draft ? (
        <EmptyState
          title="No ad-hoc posts yet"
          description="Compose one to post your own image and caption to X."
        />
      ) : null}

      {posts.length > 0 ? (
        <ul className="space-y-3">
          {posts.map((post) => (
            <li
              key={post.id}
              className="border-border bg-card flex flex-wrap items-start justify-between gap-3 rounded-xl border p-4"
            >
              <div className="min-w-0 flex-1">
                <p className="font-semibold">{post.name}</p>
                <p className="text-muted-foreground text-sm">
                  {statusLabel(post)} ·{" "}
                  {formatPostCost(
                    effectiveIncludesLink(post.caption, post.includeLink),
                  )}
                </p>
                {post.caption ? (
                  <p className="text-muted-foreground mt-1 line-clamp-2 text-sm">
                    {post.caption}
                  </p>
                ) : null}
                {post.lastError ? (
                  <p className="text-destructive mt-1 text-sm">
                    {post.lastError}
                  </p>
                ) : null}
                {post.postUrl ? (
                  <a
                    href={post.postUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-primary mt-1 inline-block text-sm underline"
                  >
                    View on X
                  </a>
                ) : null}
              </div>
              <div className="flex gap-2">
                {post.status === "PENDING" || post.status === "FAILED" ? (
                  <>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setDraft(toDraft(post))}
                      disabled={pending}
                    >
                      Edit
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => cancel(post)}
                      disabled={pending}
                    >
                      Cancel
                    </Button>
                  </>
                ) : null}
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={`Remove ${post.name}`}
                  onClick={() => remove(post)}
                  disabled={pending}
                >
                  <Trash2 className="size-4" aria-hidden />
                </Button>
              </div>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
