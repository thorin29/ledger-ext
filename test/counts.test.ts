import { summarize } from "../src/counts";
import { emptyCounts } from "../src/sync";

describe("sync summary", () => {
  it("says Completed when every charge was matched", () => {
    const s = summarize({ ...emptyCounts(), unsplit: 7, found: 7, split: 7, read: 7, waiting: 1, items: 16, categorized: 15, usedTab: 1 }, { from: "2026-11-24", through: "2026-12-01" });
    expect(s.result).toBe("Completed");
    expect(s.tone).toBe("good");
    expect(s.sentence).toBe("All 7 Amazon charges were matched to their orders.");
    expect(s.lines).toEqual(["1 order is waiting for your bank to post the charge.", "1 item needs a category in Ledger."]);
    expect(s.details).toEqual([
      "Dates checked: Nov 24 – Dec 1",
      "Charges looked for: 7 · found on Amazon: 7",
      "Orders opened: 7",
      "Items with a category: 15 of 16",
      "Pages read in a background tab",
    ]);
  });

  it("says Incomplete and names what wasn't found and what's on hold", () => {
    const s = summarize({ ...emptyCounts(), unsplit: 5, found: 0, setAside: 2, txBackTo: "2026-12-01", usedTab: 1 });
    expect(s.result).toBe("Incomplete");
    expect(s.tone).toBe("warn");
    expect(s.sentence).toBe("0 of 5 Amazon charges were matched.");
    expect(s.lines).toEqual([
      "5 charges weren't found on Amazon. They stay as one line in Ledger and are tried again next sync.",
      "2 charges are on hold: not found in earlier syncs, so they're tried again in 2 weeks.",
    ]);
    expect(s.details).toContain("Amazon's payment history read back to: Dec 1");
  });

  it("says Nothing To Do when nothing was waiting", () => {
    const s = summarize({ ...emptyCounts(), unsplit: 0 });
    expect(s.result).toBe("Nothing To Do");
    expect(s.sentence).toBe("No Amazon charges were waiting to be matched.");
  });

  it("says Stopped when the sync didn't finish", () => {
    const s = summarize({ ...emptyCounts(), unsplit: 4, found: 1, split: 1 }, { finished: false });
    expect(s.result).toBe("Stopped");
    expect(s.sentence).toBe("It stopped early, after matching 1 charge.");
    expect(s.lines).toEqual([]);
  });

  it("uses singular wording for one", () => {
    const s = summarize({ ...emptyCounts(), unsplit: 1, found: 0, setAside: 1 });
    expect(s.sentence).toBe("0 of 1 Amazon charge was matched.");
    expect(s.lines[0]).toBe("1 charge wasn't found on Amazon. It stays as one line in Ledger and is tried again next sync.");
    expect(s.lines[1]).toBe("1 charge is on hold: not found in earlier syncs, so it's tried again in 2 weeks.");
  });

  it("shows nothing before the first sync", () => {
    expect(summarize(undefined).result).toBe("");
  });
});
