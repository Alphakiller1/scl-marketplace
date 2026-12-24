/**
 * The email a capper receives when SCL closes their regrade or
 * injury-protection request.
 *
 * Pure — rendered separately from the sender so the wording, the escaping and
 * the result line are tested. The counterpart of `grade-request-email.ts`,
 * which tells SCL a request arrived; this one tells the capper what SCL
 * decided. Until now nothing did: a request was closed in the admin queue, or
 * auto-closed by a correction, and the capper learned about it only by looking
 * at their own picks page.
 */
import type { GradeRequestType, Outcome } from "@prisma/client";

import { escapeHtml } from "@/lib/email-escape";
import {
  postalAddressHtml,
  postalAddressText,
} from "@/lib/email-postal-address";
import {
  clipForSubject,
  GRADE_REQUEST_SUBJECT,
  resultLabel,
} from "@/lib/grade-requests";

/** What SCL decided. `RESOLVED` means the request was acted on. */
export type GradeRequestDecision = "RESOLVED" | "DECLINED";

export type GradeRequestDecisionEmailInput = {
  requestId: string;
  type: GradeRequestType;
  decision: GradeRequestDecision;
  capper: { handle: string | null; displayName: string | null; email: string };
  /** The pick as the capper logged it. */
  pickSummary: string;
  /** SCL's note on the decision. Shown verbatim; may be empty. */
  resolutionNote: string | null;
  /** The result now on record, after any correction. */
  outcome: Outcome | null;
  profitUnits: number | null;
  decidedAt: Date;
};

const HEADLINE: Record<GradeRequestDecision, string> = {
  RESOLVED: "has been applied",
  DECLINED: "was reviewed — the result stands",
};

const MY_PICKS_PATH = "/dashboard/picks";

function greetingName(
  capper: GradeRequestDecisionEmailInput["capper"],
): string {
  const handle = capper.handle?.trim().replace(/^@/, "");
  if (handle) return `@${handle}`;
  return capper.displayName?.trim() || "there";
}

export function renderGradeRequestDecisionEmail(
  input: GradeRequestDecisionEmailInput,
  appUrl: string,
) {
  const kind = GRADE_REQUEST_SUBJECT[input.type];
  const decided = input.decision === "RESOLVED";
  const subject = `${kind} ${decided ? "applied" : "declined"} — ${clipForSubject(input.pickSummary, 70)}`;
  const picksUrl = `${appUrl}${MY_PICKS_PATH}`;
  const who = greetingName(input.capper);

  // Only shown once the pick has a settled result to report. A request closed
  // before the pick settles would otherwise claim "Pending" as an outcome.
  const result =
    input.outcome && input.outcome !== "PENDING"
      ? resultLabel(input.outcome, input.profitUnits)
      : null;

  const rows: [string, string][] = [
    ["Request", kind],
    ["Pick", input.pickSummary],
    ["Decision", decided ? "Applied" : "Declined — result stands"],
    ...(result ? ([["Result on record", result]] as [string, string][]) : []),
  ];

  const noteHtml = input.resolutionNote?.trim()
    ? `<p style="margin:20px 0 4px;color:#666">What SCL found</p>
       <blockquote style="margin:0 0 20px;padding:12px 16px;border-left:3px solid #5b4bdb;background:#f6f5ff;white-space:pre-wrap">${escapeHtml(input.resolutionNote.trim())}</blockquote>`
    : "";

  const html = `
    <div style="font-family:system-ui,sans-serif;max-width:560px;margin:auto">
      <h2 style="margin-bottom:4px">Your ${escapeHtml(kind.toLowerCase())} ${escapeHtml(HEADLINE[input.decision])}</h2>
      <p style="margin-top:0;color:#666">Hi ${escapeHtml(who)} — SCL has finished reviewing this pick.</p>
      <table style="border-collapse:collapse;width:100%;margin:16px 0">
        ${rows
          .map(
            ([label, value]) =>
              `<tr><td style="padding:6px 12px 6px 0;color:#666;vertical-align:top;white-space:nowrap">${escapeHtml(label)}</td><td style="padding:6px 0">${escapeHtml(value)}</td></tr>`,
          )
          .join("")}
      </table>
      ${noteHtml}
      <p>
        <a href="${escapeHtml(picksUrl)}" style="display:inline-block;padding:10px 18px;border-radius:8px;text-decoration:none;background:#5b4bdb;color:#fff">View my picks</a>
      </p>
      <p style="color:#666;font-size:13px">
        Your public record already reflects this. If you think the decision is wrong, reply to this email and tell us what we missed.
      </p>
      ${postalAddressHtml({ rule: true })}
    </div>
  `;

  const text = [
    `Your ${kind.toLowerCase()} ${HEADLINE[input.decision]}`,
    `Hi ${who} — SCL has finished reviewing this pick.`,
    "",
    ...rows.map(([label, value]) => `${label}: ${value}`),
    ...(input.resolutionNote?.trim()
      ? ["", "What SCL found:", input.resolutionNote.trim()]
      : []),
    "",
    `View my picks: ${picksUrl}`,
    "",
    "Your public record already reflects this. If you think the decision is wrong, reply to this email and tell us what we missed.",
    "",
    postalAddressText(),
  ].join("\n");

  return { subject, html, text, picksUrl };
}
