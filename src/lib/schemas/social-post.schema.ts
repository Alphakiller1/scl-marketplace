import { z } from "zod";

import {
  SOCIAL_IMAGE_TYPES,
  SOCIAL_POST_NAME_MAX,
  socialPostText,
} from "@/lib/social-posts";
import { X_CAPTION_LIMIT, xCaptionLength } from "@/lib/admin-recaps";

/**
 * One ad-hoc post, as the composer submits it.
 *
 * The image is referenced by the URL the upload route returned, not uploaded
 * through this action: a multi-megabyte photo does not belong in a server
 * action payload.
 */
export const socialPostInputSchema = z
  .object({
    id: z.string().trim().min(1).max(64).optional(),
    name: z.string().trim().min(1).max(SOCIAL_POST_NAME_MAX),
    caption: z.string().max(2000).default(""),
    includeLink: z.boolean().default(false),
    imageUrl: z.string().trim().url().max(1000).or(z.literal("")).default(""),
    imagePath: z.string().trim().max(500).default(""),
    imageType: z.enum(SOCIAL_IMAGE_TYPES).or(z.literal("")).default(""),
    /**
     * ISO instant, or blank to post at the next run. The composer converts
     * the owner's Eastern wall-clock choice into this.
     */
    scheduledAt: z.string().trim().default(""),
  })
  .superRefine((value, context) => {
    const caption = value.caption.trim();
    if (!caption && !value.imageUrl) {
      context.addIssue({
        code: "custom",
        path: ["caption"],
        message: "Add a caption, an image, or both — a post cannot be empty.",
      });
    }
    // Measured against the text that actually posts, link included, because
    // X counts the appended link too.
    const length = xCaptionLength(socialPostText(caption, value.includeLink));
    if (length > X_CAPTION_LIMIT) {
      context.addIssue({
        code: "custom",
        path: ["caption"],
        message: `That caption is ${length} characters with the link counted. X allows ${X_CAPTION_LIMIT}.`,
      });
    }
    if (value.scheduledAt && Number.isNaN(Date.parse(value.scheduledAt))) {
      context.addIssue({
        code: "custom",
        path: ["scheduledAt"],
        message: "Choose a valid date and time.",
      });
    }
  });

export type SocialPostInput = z.input<typeof socialPostInputSchema>;
export type SocialPostParsed = z.output<typeof socialPostInputSchema>;
