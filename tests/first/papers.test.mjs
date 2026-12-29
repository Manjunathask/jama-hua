import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readPaper } from "../../public/first/papers.js";

function pages(name) {
  return JSON.parse(readFileSync(new URL("./papers/" + name + ".json", import.meta.url), "utf8"));
}

function replace(paper, before, after) {
  const word = paper.flatMap(page => page.words).find(w => w.text === before);
  assert.ok(word, before);
  word.text = after;
  return paper;
}

function refused(paper, problem) {
  const result = readPaper(paper);
  assert.equal(result.ok, false);
  assert.equal(result.problem, problem);
  return result;
}

function accepted(paper, kind, expected) {
  const result = readPaper(paper);
  assert.equal(result.kind, kind);
  assert.equal(result.ok, true, result.problem);
  assert.equal(result.problem, null);
  assert.deepEqual(result[kind], expected);
  assert.equal(result[kind === "form16" ? "payslip" : "form16"], null);
  return result;
}

const pay = { month: "2026-11", gross: 58000, cuts: 4000, net: 54000,
  tds: 2000, pf: 1800, prof_tax: 200, basic: 30000, hra: 12000 };

for (const [name, changes] of [
  ["side", {}], ["stacked", {}], ["signed", {}], ["rate", {}],
  ["earned", {}], ["current", {}], ["actual", {}],
  ["bonus", { month: "2026-10", gross: 118000, net: 106000, cuts: 12000, tds: 10000 }],
  ["loss", { gross: 52200, basic: 27000, hra: 10800, net: 48200 }],
  ["bilingual", { gross: 58001, net: 54001 }],
  ["fortnight", { gross: 29000, basic: 15000, hra: 6000, cuts: 2000, tds: 0, net: 27000 }],
  ["reimbursement", { tds: null, cuts: 2000, net: 56000 }],
]) {
  test("payslip " + name, () => {
    const paper = pages(name);
    for (const page of paper) page.words.reverse();
    accepted(paper, "payslip", { ...pay, ...changes });
  });
}

test("only the first payslip, even when a total is missing", () => {
  const pair = [...pages("side"), ...pages("bonus")];
  assert.equal(accepted(pair, "payslip", pay).details.more, true);
  replace(pair, "Total Deductions", "");
  assert.equal(refused(pair, "totals_missing").details.more, true);
});

test("only YTD balances, or only YTD is printed", () => {
  refused(replace(pages("current"), "54,000.00", "54,100.00"), "does_not_add_up");
  const paper = pages("current");
  paper[0].words = paper[0].words.filter(w => w.text !== "Current" && w.x2 !== 0.7);
  refused(paper, "unclear_column");
});

test("a split year-to-date heading is still an annual column", () => {
  const paper = pages("current");
  const words = paper[0].words.filter(w => w.text !== "Current" && w.x2 !== 0.7);
  paper[0].words = words.flatMap(w => w.text !== "YTD" ? [w] :
    ["Year", "to", "Date"].map((text, i) => ({ ...w, text, x1: 0.83 + 0.04 * i, x2: 0.86 + 0.04 * i })));
  refused(paper, "unclear_column");
});

test("a word after YTD does not create another amount column", () => {
  const paper = pages("current");
  const words = paper[0].words.filter(w => w.text !== "Current" && w.x2 !== 0.7);
  paper[0].words = words.flatMap(w => w.text !== "YTD" ? [w] :
    [{ ...w, x1: 0.88, x2: 0.9 }, { ...w, x1: 0.91, text: "Amount" }]);
  refused(paper, "unclear_column");
});

test("a deduction can take three lines beside a single amount", () => {
  const paper = pages("stacked");
  const word = paper[0].words.find(w => w.text === "TDS");
  word.text = "Tax Deducted";
  paper[0].words.push({ ...word, text: "at", y1: word.y1 + 0.012, y2: word.y2 + 0.012 },
    { ...word, text: "Source", y1: word.y1 + 0.024, y2: word.y2 + 0.024 });
  accepted(paper, "payslip", pay);
});

test("a blank current cell cannot borrow the next amount", () => {
  accepted(replace(pages("current"), "2,000.00", ""), "payslip", { ...pay, tds: null });
  refused(replace(pages("current"), "4,000.00", ""), "totals_missing");
});

test("ambiguous headings, changed digit and missing cuts", () => {
  refused(replace(pages("current"), "Current", "Previous"), "unclear_column");
  refused(replace(pages("side"), "58,000", "58,010"), "does_not_add_up");
  refused(replace(pages("side"), "Total Deductions", ""), "totals_missing");
});

test("annual figures and total payable cannot replace monthly figures", () => {
  refused(replace(pages("stacked"), "Gross Salary", ""), "totals_missing");
  refused(replace(pages("reimbursement"), "Net Pay", ""), "totals_missing");
});

test("payment month alone and invalid pay periods cannot identify the salary month", () => {
  for (const title of ["Payslip", "Salary Slip - paid in December 2026",
    "Pay Period 01-11-2026 to 99-11-2026", "Pay Period 28-10-2026 to 10-11-2026"]) {
    refused(replace(pages("side"), "Payslip for the month of November 2026", title), "month_missing");
  }
});

test("a wrapped title and a later payment month", () => {
  const paper = replace(pages("side"), "Payslip for the month of November 2026", "Salary Slip");
  paper[0].words.push({ text: "Nov'26", x1: 0.04, x2: 0.1, y1: 0.078, y2: 0.089 });
  accepted(paper, "payslip", pay);
});

test("a wrapped employer contribution cannot stand in for the employee's PF", () => {
  const paper = replace(pages("stacked"), "EPF", "");
  replace(paper, "Employer's PF (for information only)", "Employer's");
  const contribution = paper[0].words.find(w => w.text === "1,250.00");
  contribution.y1 += 0.015;
  contribution.y2 += 0.015;
  paper[0].words.push({ ...contribution, text: "PF", x1: 0.05, x2: 0.08 });
  accepted(paper, "payslip", { ...pay, pf: null });
});

test("an annual tax annex cannot fill any unprinted monthly amounts", () => {
  const paper = replace(pages("stacked"), "TDS", "");
  replace(paper, "Annual Tax Computation FY 2026-27", "Tax Worksheet for FY 2026-27");
  accepted(paper, "payslip", { ...pay, tds: null });
});

test("no readable text, unrelated pages, annual offers and certificates", () => {
  for (const empty of [null, [], [{ words: [] }]]) {
    const result = refused(empty, "no_text");
    assert.equal(result.kind, "other");
    assert.equal(result.payslip, null);
    assert.equal(result.form16, null);
  }
  for (const title of ["Offer Letter", "Salary Certificate"]) {
    const paper = replace(pages("side"), "Payslip for the month of November 2026", title + " - Annual salary");
    assert.equal(refused(paper, "not_a_paper").kind, "other");
  }
  assert.equal(refused([{ words: pages("side")[0].words.slice(0, 1) }], "not_a_paper").kind, "other");
});

const form = { year: "2025-26", from: "2025-04-01", to: "2026-03-31", salary: 900000,
  other_employer: 0, exempt: 0, hra_exempt: 0, lta_exempt: 0, prof_tax: 0, saved123: 0,
  own_nps: 0, employer_nps: 0, health: 0, interest: null, tds: 0, employer_tax: 0, new_regime: true };
const taxed = { ...form, salary: 1800000, employer_nps: 60000, interest: 15000,
  tds: 142000, employer_tax: 141440 };

const old = { ...form, salary: 1500000, new_regime: false, exempt: 220000,
  hra_exempt: 180000, lta_exempt: 30000, prof_tax: 2400, saved123: 150000,
  own_nps: 40000, employer_nps: 30000, health: 25000, tds: 114000, employer_tax: 113741 };

for (const [name, expected] of [
  ["zero", form], ["taxed", taxed], ["old", old],
  ["august", { ...form, from: "2025-08-01", salary: 600000 }],
  ["previous", { ...form, from: "2025-08-01", salary: 600000, other_employer: 300000 }],
]) {
  test("Form 16 " + name, () => {
    const paper = pages(name);
    assert.ok(paper.length >= 4 && paper.length <= 6);
    accepted(paper, "form16", expected);
  });
}

test("Part B alone has no TDS, Part A alone still reports tax deducted", () => {
  const paper = pages("taxed");
  accepted(paper.slice(2), "form16", { ...taxed, tds: null });
  const result = refused(paper.slice(0, 2), "part_b_missing");
  assert.equal(result.kind, "form16");
  assert.equal(result.form16.tds, 142000);
  assert.equal(result.form16.salary, null);
  assert.equal(result.form16.employer_tax, null);
});

test("a lost page within either part, including the last page", () => {
  for (const i of [0, 1, 2, 3, 4]) {
    refused(pages("taxed").filter((_, j) => i !== j), "page_missing");
  }
});

test("line 1(d) must balance with all three printed components", () => {
  const paper = pages("zero").slice(2);
  refused(replace(paper, "9,00,000.00", "9,01,000.00"), "does_not_add_up");
  refused(replace(pages("zero").slice(2), "6,000.00", ""), "totals_missing");
});

test("missing deductible amount stays unknown even when gross is printed", () => {
  accepted(replace(pages("old"), "25,000.00", ""), "form16", { ...old, health: null });
});

test("wrapped Form 16 labels can break inside a phrase, before or after the value", () => {
  const paper = pages("old");
  replace(paper, "(e) House rent allowance under section", "(e) House rent");
  replace(paper, "10(13A)", "allowance under section 10(13A)");
  replace(paper, "(d) Total deduction under section 80C,", "(d) Total");
  replace(paper, "80CCC and 80CCD(1)", "deduction under section 80C, 80CCC and 80CCD(1)");
  accepted(paper, "form16", old);
});

test("the regime answer can be beside the first line of the question", () => {
  const paper = pages("old");
  const question = paper[2].words.find(w => w.text.startsWith("Whether"));
  question.text = "Whether opting out of taxation";
  paper[2].words.push({ ...question, text: "u/s 115BAC(1A)?", y1: question.y1 + 0.014, y2: question.y2 + 0.014 });
  accepted(paper, "form16", { ...old, new_regime: true });
});

test("subitems can repeat the section number", () => {
  const paper = pages("old");
  replace(paper, "(d) Total", "1(d) Total");
  replace(paper, "(g) Deduction in respect of health insurance premia",
    "10(g) Deduction in respect of health insurance premia");
  accepted(paper, "form16", old);
});

test("a missing answer is not a vote for either regime", () => {
  accepted(replace(pages("old"), "No", ""), "form16", { ...old, new_regime: null });
});

test("Part B alone can retain the original page numbers of a combined file", () => {
  const paper = pages("old");
  for (const [i, page] of paper.entries()) {
    page.words.find(w => w.text.startsWith("Page ")).text = "Page " + (i + 1) + " of 5";
  }
  accepted(paper, "form16", old);
  accepted(paper.slice(2), "form16", { ...old, tds: null });
  refused(paper.slice(0, 2), "part_b_missing");
  refused([paper[2], paper[4]], "page_missing");
});

test("page numbers, certificate numbers and dates never supply salary amounts", () => {
  const paper = pages("old");
  const header = paper[4].words.find(w => w.text.startsWith("Certificate"));
  paper[4].words.push({ ...header, text: "123456", x1: 0.74, x2: 0.81 });
  const period = paper[4].words.find(w => w.text === "From");
  paper[4].words.push({ ...period, text: "123456", x1: 0.74, x2: 0.81 });
  accepted(paper, "form16", old);
});

test("diagnostics only identify labels and additional slips", () => {
  for (const name of ["side", "old", "taxed"]) {
    const { details } = readPaper(pages(name));
    assert.ok(details.labels.length);
    for (const label of details.labels) assert.ok(label in pay || label in form);
    assert.ok(Object.keys(details).every(key => key === "labels" || key === "more"));
  }
});
