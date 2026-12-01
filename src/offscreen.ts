/**
 * Parses Amazon pages for the service worker, which has no DOM. DOMParser builds an inert
 * document: Amazon's scripts don't run and nothing loads. Only the parsed fields go back.
 */

import { blockedWhy, chargesIn, isCancelled, outline, ParseError, parseOrderDetails, parseOrderList, parseProductCategory, parseTransactions } from "./amazon/parse";

type Msg = { target: "offscreen"; kind: "list" | "order" | "charges" | "category" | "transactions" | "outline"; html: string; url: string; orderId?: string };

function handle(msg: Msg): unknown {
  const doc = new DOMParser().parseFromString(msg.html, "text/html");
  const why = blockedWhy(doc, msg.url);
  // The outline is for troubleshooting: always give it, saying if the page looked like a check.
  if (msg.kind === "outline") return { outline: (why ? `(looks like a ${why.kind} page: ${why.rule})\n` : "") + outline(doc) };
  const stop = why?.kind ?? null;
  if (stop) return { blocked: stop };
  try {
    switch (msg.kind) {
      case "list":
        return { ok: parseOrderList(doc, msg.url) };
      case "order":
        if (isCancelled(doc)) return { skip: true };
        return { ok: parseOrderDetails(doc, msg.orderId ?? "") };
      case "charges":
        return { ok: chargesIn(doc) };
      case "transactions":
        return { ok: parseTransactions(doc) };
      case "category":
        return { ok: parseProductCategory(doc) };
    }
  } catch (e) {
    if (e instanceof ParseError) return { failed: e.section };
    return { failed: msg.kind === "list" ? "orders_list" : "order_items" };
  }
}

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (sender.id !== chrome.runtime.id || msg?.target !== "offscreen") return false;
  reply(handle(msg as Msg));
  return false;
});
