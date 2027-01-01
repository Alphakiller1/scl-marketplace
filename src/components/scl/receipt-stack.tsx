import { ReceiptShareButton } from "@/components/scl/receipt-share-button";
import { BettingTitle } from "@/components/scl/betting-title";
import { PickReceiptTicket } from "@/components/scl/pick-receipt-ticket";
import {
  submissionReceiptCopy,
  type BulkSinglesReceipt,
} from "@/lib/verification";

export function ReceiptStack({ receipt }: { receipt: BulkSinglesReceipt }) {
  const copy = submissionReceiptCopy(receipt);
  const issues = [...receipt.failed, ...receipt.suspended];
  return (
    <>
      {issues.length > 0 && (
        <section
          role="status"
          className="bg-card space-y-2 rounded-xl border p-4 text-sm [overflow-wrap:anywhere]"
        >
          <h2 className="font-semibold">{copy.statusLine}</h2>
          <ul className="divide-y">
            {issues.map((issue, i) => (
              <li key={i} className="py-2">
                <BettingTitle
                  text={issue.selection}
                  className="font-semibold"
                />
                <p className="text-muted-foreground">
                  {issue.kind === "suspended" ? "Suspended" : "Couldn’t log"}
                  {issue.market && " · " + issue.market} — {issue.reason}
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}
      {receipt.picks.length > 0 && (
        <>
          <ul className="space-y-3">
            {receipt.picks.map((pick, i) => (
              <li key={i}>
                <PickReceiptTicket receipt={pick} compact />
                {pick.receiptId && (
                  <ReceiptShareButton kind="straight" id={pick.receiptId} />
                )}
              </li>
            ))}
          </ul>
          <p className="text-muted-foreground text-sm">{copy.gradingLine}.</p>
        </>
      )}
    </>
  );
}
