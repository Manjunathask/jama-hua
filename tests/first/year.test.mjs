import assert from "node:assert/strict";
import { test } from "node:test";
import { fromPapers, monthsLeft, withMore } from "../../public/first/year.js";

const slip = (month, change = {}) => ({ month, gross: 52000, cuts: 2000, net: 50000, tds: 0, pf: 1800, prof_tax: 200, basic: 26000, hra: 13000, ...change });
const form = (change = {}) => ({
  year: "2025-26", salary: 650000, other_employer: 0, exempt: 0, hra_exempt: null, lta_exempt: null, prof_tax: 2400, saved123: null, own_nps: null,
  employer_nps: null, health: null, interest: null, tds: 0, employer_tax: 0, new_regime: true, ...change,
});

test("three payslips are three months, not a year", () => {
  const papers = fromPapers({ payslips: [slip("2026-06"), slip("2026-04"), slip("2026-05")] }, "2026-27");
  assert.equal(papers.salary, 156000);
  assert.deepEqual(papers.months, ["2026-04", "2026-05", "2026-06"]);
  assert.equal(monthsLeft(papers), 9);
});

test("a bonus counts once and is not taken for a usual month", () => {
  const payslips = [slip("2026-10"), slip("2026-11"), slip("2026-12", { gross: 152000, net: 135000, tds: 15000 })];
  const papers = fromPapers({ payslips }, "2026-27");
  assert.equal(papers.usual, 52000);
  assert.equal(withMore(papers, 9).salary, 256000 + 9 * 52000);
});

test("tax that was cut in months without a paper is unknown", () => {
  const papers = fromPapers({ payslips: [slip("2026-11", { tds: 1200 })] }, "2026-27");
  assert.deepEqual(withMore(papers, 11), { salary: 624000, tds: null });
  assert.deepEqual(withMore(papers, 0), { salary: 52000, tds: 1200 });
  assert.equal(withMore(papers, 2, 60000).salary, 172000);
});

test("the year runs from April to March", () => {
  assert.equal(fromPapers({ payslips: [slip("2026-03")] }, "2025-26").salary, 52000);
  assert.deepEqual(fromPapers({ payslips: [slip("2026-03")] }, "2026-27"), { source: null, elsewhere: ["2025-26"] });
  assert.equal(fromPapers({ payslips: [slip("2027-03")] }, "2026-27").salary, 52000);
});

test("papers of another year are named, not counted", () => {
  const papers = fromPapers({ payslips: [slip("2026-02"), slip("2026-11")] }, "2026-27");
  assert.equal(papers.salary, 52000);
  assert.deepEqual(papers.elsewhere, ["2025-26"]);
});

test("the same payslip twice counts once, two jobs in one month count both", () => {
  const twice = fromPapers({ payslips: [slip("2026-11"), slip("2026-11")] }, "2026-27");
  assert.deepEqual([twice.salary, twice.twice, twice.both], [52000, ["2026-11"], []]);
  const both = fromPapers({ payslips: [slip("2026-11"), slip("2026-11", { gross: 20000, net: 19000 })] }, "2026-27");
  assert.deepEqual([both.salary, both.twice, both.both, both.months.length], [72000, [], ["2026-11"], 1]);
});

test("Form 16 decides, and payslips of that year are not added to it", () => {
  const papers = fromPapers({ payslips: [slip("2025-11")], forms: [form({ tds: 4000, employer_tax: 4000 })] }, "2025-26");
  assert.deepEqual([papers.source, papers.salary, papers.tds, papers.employer_tax], ["form16", 650000, 4000, 4000]);
});

test("two employers are added up, and their own tax sums prove nothing any more", () => {
  const papers = fromPapers({ forms: [form({ salary: 200000, tds: 0 }), form({ salary: 450000, tds: 9000, other_employer: 200000 })] }, "2025-26");
  assert.deepEqual([papers.salary, papers.tds, papers.employer_tax, papers.other_employer], [650000, 9000, null, false]);
});

test("one Form 16 that names another employer is not the whole story", () => {
  const papers = fromPapers({ forms: [form({ other_employer: 200000, employer_tax: 7000 })] }, "2025-26");
  assert.deepEqual([papers.other_employer, papers.employer_tax], [true, null]);
});

test("what an old-regime paper leaves out counts only under the old regime", () => {
  const papers = fromPapers({ forms: [form({ exempt: 150000, hra_exempt: null, lta_exempt: null, employer_nps: 20000, new_regime: false })] }, "2025-26");
  assert.deepEqual([papers.exempt, papers.old_exempt], [20000, 150000]);
});

test("what a new-regime paper leaves out counts under both", () => {
  const papers = fromPapers({ forms: [form({ exempt: 12000, new_regime: true })] }, "2025-26");
  assert.deepEqual([papers.exempt, papers.old_exempt], [12000, 0]);
  assert.deepEqual(fromPapers({ forms: [form({ exempt: 12000, new_regime: null })] }, "2025-26").exempt, 0);
});

test("the tax of one employer is not the tax of two", () => {
  const papers = fromPapers({ forms: [form({ salary: 700000, tds: 30000 }), form({ salary: 700000, tds: null })] }, "2025-26");
  assert.equal(papers.tds, null);
});

test("what no paper prints stays unknown", () => {
  const papers = fromPapers({ forms: [form({ tds: null, prof_tax: null })] }, "2025-26");
  assert.deepEqual([papers.tds, papers.prof_tax, papers.saved123], [null, null, null]);
  assert.equal(fromPapers({}, "2025-26"), null);
});

test("a cut that nobody can name might be tax", () => {
  assert.equal(fromPapers({ payslips: [slip("2026-11", { tds: null })] }, "2026-27").tds, 0);
  assert.equal(fromPapers({ payslips: [slip("2026-11", { tds: null, cuts: 5000, net: 47000 })] }, "2026-27").tds, null);
  assert.equal(fromPapers({ payslips: [slip("2026-11"), slip("2026-12", { tds: null, prof_tax: null })] }, "2026-27").tds, null);
});
