// src/ledger/api.ts
var LedgerError = class extends Error {
  constructor(kind, code, message, status = 0) {
    super(message);
    this.kind = kind;
    this.code = code;
    this.status = status;
    this.name = "LedgerError";
  }
};
function normalizeAddress(raw) {
  let text = raw.trim();
  if (!/^[a-z]+:\/\//i.test(text)) text = `https://${text}`;
  let url;
  try {
    url = new URL(text);
  } catch {
    throw new LedgerError("refused", "bad_address", "That doesn't look like an address");
  }
  if (url.protocol !== "https:") throw new LedgerError("refused", "not_https", "Ledger's address must start with https://");
  if (url.username || url.password) throw new LedgerError("refused", "bad_address", "Leave the username out of the address");
  return url.origin + url.pathname.replace(/\/+$/, "");
}
var originPattern = (base) => `${new URL(base).origin}/*`;

// src/storage.ts
var KEYS = [
  "ledger",
  "token",
  "tokenExpiresAt",
  "autoSync",
  "accent",
  "lastRunAt",
  "lastStatus",
  "failedSection",
  "localProblem",
  "waitingSince",
  "ordersWaiting",
  "chargesSplitThisMonth",
  "syncedThrough",
  "syncFrom",
  "running",
  "runStartedAt",
  "lastCounts",
  "ledgerFrom"
];
async function load() {
  return await chrome.storage.local.get(KEYS);
}
async function save(patch) {
  await chrome.storage.local.set(patch);
}

// src/counts.ts
var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
var shortDay = (iso) => `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}`;
var n = (count, one, many) => `${count} ${count === 1 ? one : many}`;
function summarize(c, ctx = {}) {
  const empty = { result: "", tone: "none", sentence: "", lines: [], details: [] };
  if (!c) return empty;
  const todo = c.unsplit ?? -1;
  const matched = todo > 0 ? Math.min(c.split, todo) : c.split;
  const notFound = todo > 0 ? Math.max(todo - (c.found ?? 0), 0) : 0;
  const lines = [];
  let result;
  let tone;
  let sentence;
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
  const details = [];
  if (ctx.from && ctx.through) details.push(`Dates checked: ${shortDay(ctx.from)} \u2013 ${shortDay(ctx.through)}`);
  else if (ctx.through) details.push(`Dates checked: through ${shortDay(ctx.through)}`);
  if (todo > 0) details.push(`Charges looked for: ${todo} \xB7 found on Amazon: ${c.found ?? 0}`);
  if (c.txBackTo) details.push(`Amazon's payment history read back to: ${shortDay(c.txBackTo)}`);
  details.push(`Orders opened: ${c.read}`);
  if (c.finished) details.push(`Orders already done before: ${c.finished}`);
  const skipped = [
    ["digital", c.digital],
    ["cancelled", c.cancelled],
    ["couldn't be read", c.unreadable]
  ].filter(([, v]) => v > 0);
  if (skipped.length) details.push(`Orders skipped: ${skipped.map(([k, v]) => `${v} ${k}`).join(", ")}`);
  if (c.noChargeList) details.push(`Orders with no payment info: ${c.noChargeList}`);
  if (c.digitsDiffer) details.push(`Matched on a different card number: ${c.digitsDiffer}`);
  if (c.items) details.push(`Items with a category: ${c.categorized} of ${c.items}`);
  if (c.usedTab) details.push("Pages read in a background tab");
  return { result, tone, sentence, lines, details };
}

// src/popup/popup.ts
var $ = (id) => document.getElementById(id);
var ACCENTS = [
  ["Cobalt", "#2851d6"],
  ["Violet", "#6d3fd1"],
  ["Graphite", "#1f2937"],
  ["Forest", "#2f6b3b"],
  ["Plum", "#86307a"]
];
var PROBLEMS = {
  amazon_signed_out: { title: "Sign in to Amazon", body: "Amazon signed you out. Sign in and sync picks back up.", action: "amazon" },
  captcha: { title: "Amazon wants a quick check", body: "Open Amazon and finish it.", action: "amazon" },
  parse_failed: { title: "Amazon changed its pages", body: "Update the extension", action: "outline" },
  ledger_error: { title: "Ledger couldn't save the orders", body: "It'll try again next sync.", action: "sync" },
  ledger_unreachable: { title: "Ledger can't be reached", body: "Check that it's running.", action: "sync" },
  reconnect: { title: "Reconnect to Ledger", body: "This extension was signed out.", action: "reconnect" },
  tab_closed: { title: "Sync stopped", body: "It'll try again next sync.", action: "sync" },
  amazon_error: { title: "Couldn't open Amazon", body: "It'll try again next sync.", action: "sync" }
};
var ACTION_LABEL = { amazon: "Open Amazon", outline: "Copy Page Outline", sync: "Sync Now", reconnect: "Reconnect", stop: "Stop Sync" };
function when(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  const today = (/* @__PURE__ */ new Date()).toDateString() === d.toDateString();
  return today ? d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : d.toLocaleDateString([], { month: "short", day: "numeric" });
}
function nextLabel(ms) {
  const d = new Date(ms);
  const time = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  return d.toDateString() === (/* @__PURE__ */ new Date()).toDateString() ? `About ${time}` : `Tomorrow about ${time}`;
}
function send(msg) {
  return chrome.runtime.sendMessage(msg);
}
function setAccent(color) {
  document.documentElement.style.setProperty("--accent", color);
}
var currentAction = "sync";
async function render() {
  const s = await load();
  setAccent(s.accent ?? ACCENTS[0][1]);
  const connected = !!s.token && s.localProblem !== "reconnect";
  $("setup").hidden = connected;
  $("connected").hidden = !connected;
  $("title").textContent = connected ? "Ledger for Amazon" : "Connect to Ledger";
  if (!connected) {
    if (s.ledger && !$("ledger").value) $("ledger").value = s.ledger;
    return;
  }
  const running = !!s.running && !!s.runStartedAt && Date.now() - Date.parse(s.runStartedAt) < 30 * 6e4;
  const problemKey = running ? null : s.localProblem ?? (s.lastStatus && s.lastStatus !== "ok" ? s.lastStatus : null);
  const problem = problemKey ? PROBLEMS[problemKey] : null;
  $("problem").hidden = !problem;
  $("dot").style.background = problem ? "var(--amber)" : "var(--good)";
  $("status-word").textContent = running ? "Syncing" : problem ? "Sync paused" : "Connected";
  $("status-when").textContent = s.lastRunAt && !running ? `\xB7 last sync ${when(s.lastRunAt)}` : "";
  if (problem) {
    $("problem-title").textContent = problem.title;
    const unavailable = problemKey === "parse_failed" && s.failedSection === "order_unavailable";
    $("problem-title").textContent = unavailable ? "Amazon wouldn't show order details" : problem.title;
    $("problem-body").textContent = unavailable ? "It'll try again next sync." : problemKey === "parse_failed" && s.failedSection ? `${problem.body} \xB7 ${s.failedSection.replace(/_/g, " ")}` : problem.body;
  }
  currentAction = running ? "stop" : problem?.action ?? "sync";
  $("main-action").classList.toggle("no-icon", currentAction !== "sync");
  $("main-label").textContent = ACTION_LABEL[currentAction];
  $("main-action").disabled = false;
  $("retry").hidden = currentAction === "sync" || running;
  $("split").textContent = String(s.chargesSplitThisMonth ?? 0);
  $("waiting").textContent = String(s.ordersWaiting ?? 0);
  const auto = s.autoSync !== false;
  $("auto").setAttribute("aria-checked", String(auto));
  const alarm = auto ? await chrome.alarms.get("sync") : void 0;
  $("next").textContent = !auto ? "Off" : alarm ? nextLabel(alarm.scheduledTime) : "Soon";
  const sum = summarize(s.lastCounts, { finished: !s.lastStatus || s.lastStatus === "ok", from: s.syncFrom, through: s.syncedThrough });
  $("last-run").hidden = running || !sum.result;
  $("run-result").textContent = sum.result;
  $("run-result").className = `run-result ${sum.tone}`;
  $("run-sentence").textContent = sum.sentence;
  const items = (lines) => lines.map((line) => {
    const li = document.createElement("li");
    li.textContent = line;
    return li;
  });
  $("run-lines").replaceChildren(...items(sum.lines));
  $("run-lines").hidden = !sum.lines.length;
  $("detail-lines").replaceChildren(...items(sum.details));
  const c = s.lastCounts;
  $("outline-link").hidden = !c || currentAction === "outline" || !(c.unreadable > 0 || c.noChargeList > 0 || (c.unsplit ?? -1) > (c.found ?? 0) || c.unsplit !== 0 && c.listed <= 1);
  const swatches = $("swatches");
  swatches.replaceChildren(
    ...ACCENTS.map(([name, color]) => {
      const b = document.createElement("button");
      b.className = "swatch";
      b.style.background = color;
      b.setAttribute("aria-label", name);
      b.setAttribute("aria-pressed", String((s.accent ?? ACCENTS[0][1]) === color));
      b.addEventListener("click", () => void save({ accent: color }));
      return b;
    })
  );
}
$("version").textContent = `v${"0.5.6"}`;
$("setup-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const err = $("setup-error");
  err.hidden = true;
  const button = $("connect");
  const password = $("password");
  try {
    const ledger = normalizeAddress($("ledger").value);
    const granted = await chrome.permissions.request({ origins: [originPattern(ledger)] });
    if (!granted) throw new Error("Chrome needs permission to reach Ledger");
    button.disabled = true;
    button.textContent = "Connecting\u2026";
    const r = await send({ type: "connect", ledger, username: $("username").value, password: password.value, code: $("code").value });
    if (r.error) throw new Error(r.message ?? "Couldn't connect");
    $("code").value = "";
  } catch (error) {
    err.textContent = error instanceof LedgerError || error instanceof Error ? error.message : "Couldn't connect";
    err.hidden = false;
  } finally {
    password.value = "";
    button.disabled = false;
    button.textContent = "Connect";
    void render();
  }
});
$("main-action").addEventListener("click", async () => {
  switch (currentAction) {
    case "amazon":
      await chrome.tabs.create({ url: "https://www.amazon.com/your-orders/orders" });
      return;
    case "reconnect":
      await save({ token: void 0, localProblem: null });
      await chrome.storage.local.remove("token");
      return;
    case "outline":
      await copyOutline($("main-label"), ACTION_LABEL.outline);
      return;
    case "stop":
      $("main-label").textContent = "Stopping\u2026";
      await send({ type: "stop" });
      return;
    default:
      await send({ type: "sync" });
  }
});
async function copyOutline(label, restore) {
  label.textContent = "Reading the page\u2026";
  const r = await send({ type: "outline" });
  if (r.outline) {
    await navigator.clipboard.writeText(r.outline);
    label.textContent = "Copied";
  } else {
    label.textContent = "Couldn't read it";
  }
  setTimeout(() => {
    label.textContent = restore;
    void render();
  }, 2e3);
}
$("outline-link").addEventListener("click", () => void copyOutline($("outline-link"), "Copy Page Outline"));
$("auto").addEventListener("click", async () => {
  const on = $("auto").getAttribute("aria-checked") !== "true";
  await send({ type: "auto", on });
});
$("retry").addEventListener("click", async () => {
  await send({ type: "sync" });
});
$("open-ledger").addEventListener("click", async () => {
  const s = await load();
  if (s.ledger) await chrome.tabs.create({ url: s.ledger });
});
$("disconnect").addEventListener("click", async () => {
  await send({ type: "disconnect" });
});
chrome.storage.onChanged.addListener(() => void render());
void render();
