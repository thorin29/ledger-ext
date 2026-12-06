import type { RunCounts } from "./types";

/**
 * The last sync in plain words: a one-word result, a sentence, a few lines that need nothing
 * explained, and the troubleshooting numbers tucked under Details.
 *   Completed · "All 7 Amazon charges were matched to their orders."
 *   Incomplete · "2 of 5 Amazon charges were matched."
 *   Nothing To Do · "No Amazon charges were waiting to be matched."
 */
export interface Summary {
  result: "Completed" | "Incomplete" | "Nothing To Do" | "Stopped" | "";
  tone: "good" | "warn" | "none";
  sentence: string;
  lines: string[];
  details: string[];
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const shortDay = (iso: string) => `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}`;
const n = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

export interface SummaryContext {
  /** False when the last sync stopped early (robot check, signed out, Ledger down). */
  finished?: boolean;
  from?: string | null;
  through?: string | null;
}

export function summarize(c: RunCounts | undefined, ctx: SummaryContext = {}): Summary {
  const empty: Summary = { result: "", tone: "none", sentence: "", lines: [], details: [] };
  if (!c) return empty;
  const todo = c.unsplit ?? -1;
  const matched = todo > 0 ? Math.min(c.split, todo) : c.split;
  const notFound = todo > 0 ? Math.max(todo - (c.found ?? 0), 0) : 0;
  const lines: string[] = [];

  let result: Summary["result"];
  let tone: Summary["tone"];
  let sentence: string;
  if (ctx.finished === false) {
    result = "Stopped";
    tone = "warn";
    sentence = matched ? `It stopped early, after matching ${n(matched, "charge", "charges")}.` : "It stopped before matching anything.";
  } else if (todo === 0) {
    result = "Nothing To Do";
    tone = "good";
    sentence = "No Amazon charges were waiting to be matched.";
  } else if (todo > 0 && matched >= todo) {
    result = "Completed";
    tone = "good";
    sentence = todo === 1 ? "The 1 Amazon charge was matched to its order." : `All ${todo} Amazon charges were matched to their orders.`;
  } else if (todo > 0) {
    result = "Incomplete";
    tone = "warn";
    sentence = `${matched} of ${n(todo, "Amazon charge was", "Amazon charges were")} matched.`;
  } else {
    // Ledger too old to say what was waiting.
    result = "Completed";
    tone = "good";
    sentence = `${n(matched, "Amazon charge was", "Amazon charges were")} matched.`;
  }

  if (notFound && ctx.finished !== false) lines.push(`${n(notFound, "charge wasn't", "charges weren't")} found on Amazon. ${notFound === 1 ? "It stays" : "They stay"} as one line in Ledger and ${notFound === 1 ? "is" : "are"} tried again next sync.`);
  const leftOver = todo > 0 ? Math.max((c.found ?? 0) - matched, 0) : 0;
  if (leftOver && ctx.finished !== false) lines.push(`${n(leftOver, "charge was", "charges were")} found on Amazon but not matched yet. ${leftOver === 1 ? "It's" : "They're"} tried again next sync.`);
  if (c.setAside) lines.push(`${n(c.setAside, "charge is", "charges are")} on hold: not found in earlier syncs, so ${c.setAside === 1 ? "it's" : "they're"} tried again in 2 weeks.`);
  if (c.waiting) lines.push(`${n(c.waiting, "order is", "orders are")} waiting for your bank to post the charge.`);
  const noCategory = c.items - c.categorized;
  if (noCategory > 0) lines.push(`${n(noCategory, "item needs", "items need")} a category in Ledger.`);

  const details: string[] = [];
  if (ctx.from && ctx.through) details.push(`Dates checked: ${shortDay(ctx.from)} – ${shortDay(ctx.through)}`);
  else if (ctx.through) details.push(`Dates checked: through ${shortDay(ctx.through)}`);
  if (todo > 0) details.push(`Charges looked for: ${todo} · found on Amazon: ${c.found ?? 0}`);
  if (c.txBackTo) details.push(`Amazon's payment history read back to: ${shortDay(c.txBackTo)}`);
  details.push(`Orders opened: ${c.read}`);
  if (c.finished) details.push(`Orders already done before: ${c.finished}`);
  const skipped = (
    [
      ["digital", c.digital],
      ["cancelled", c.cancelled],
      ["couldn't be read", c.unreadable],
    ] as Array<[string, number]>
  ).filter(([, v]) => v > 0);
  if (skipped.length) details.push(`Orders skipped: ${skipped.map(([k, v]) => `${v} ${k}`).join(", ")}`);
  if (c.noChargeList) details.push(`Orders with no payment info: ${c.noChargeList}`);
  if (c.digitsDiffer) details.push(`Matched on a different card number: ${c.digitsDiffer}`);
  if (c.items) details.push(`Items with a category: ${c.categorized} of ${c.items}`);
  if (c.usedTab) details.push("Pages read in a background tab");

  return { result, tone, sentence, lines, details };
}
