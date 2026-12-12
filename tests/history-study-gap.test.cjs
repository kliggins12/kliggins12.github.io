const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const source = fs.readFileSync("dashboard.js", "utf8");
const start = source.indexOf("function historyStudyComboGapBuild(");
const end = source.indexOf("\nfunction historyStudyBuild(", start);
assert(start >= 0 && end > start, "combo occurrence gap calculator must exist");

const context = {
  allowsRepeatedMainNumbers: config => config.key === "pick3" || config.key === "daily4",
};
vm.createContext(context);
vm.runInContext(source.slice(start, end), context);
const build = context.historyStudyComboGapBuild;

const pick3 = {
  config: { key: "pick3", count: 3 },
  draws: [
    { date: "2026-01-01", originalSession: "morning", numbers: [1,2,3] },
    { date: "2026-01-01", originalSession: "day", numbers: [4,5,6] },
    { date: "2026-01-01", originalSession: "evening", numbers: [3,2,1] },
    { date: "2026-01-02", originalSession: "morning", numbers: [1,2,3] },
    { date: "2026-01-02", originalSession: "day", numbers: [7,8,9] },
    { date: "2026-01-03", originalSession: "morning", numbers: [3,2,1] },
  ],
};

let result = build(pick3, 3, "combo_gap:exact", "all");
assert.equal(result.occurrenceCount, 2, "exact-order Pick 3 should match two appearances");
assert.equal(result.intervalCount, 1);
assert.equal(result.rows.find(row => row.isAnchor).index, 3);
assert.equal(result.rows[1].drawsBetween, 2, "two drawings are between exact matches");
assert.equal(result.rows[1].calendarDays, 1, "exact matches are one calendar day apart");

result = build(pick3, 3, "combo_gap:normalized", "all");
assert.equal(result.occurrenceCount, 4, "normalized Pick 3 should include permutations");
assert.equal(result.intervalCount, 3);
assert.equal(result.distribution.find(row => row.gap === 0).count, 1);
assert.equal(result.distribution.find(row => row.gap === 1).count, 2);
assert.equal(result.meanGap, 2/3);
assert.equal(build(pick3, 3, "combo_gap:normalized", "before").rows.length, 3);
assert.equal(build(pick3, 3, "combo_gap:normalized", "after").rows.length, 2);

const cashFive = {
  config: { key: "cashfive", count: 5 },
  draws: [
    { date: "2026-02-01", numbers: [1,2,3,4,5] },
    { date: "2026-02-02", numbers: [6,7,8,9,10] },
    { date: "2026-02-04", numbers: [5,4,3,2,1] },
  ],
};
result = build(cashFive, 2, "combo_gap:exact", "all");
assert.equal(result.occurrenceCount, 2, "set games compare exact combinations without order");
assert.equal(result.rows[1].drawsBetween, 1);
assert.equal(result.rows[1].calendarDays, 3);

console.log("PASS: exact Pick 3 gaps, normalized Pick 3 permutation gaps, before/after filters, gap distribution, calendar-day gaps, and unordered Cash Five combo gaps.");
