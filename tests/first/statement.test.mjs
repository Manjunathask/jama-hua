import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { readStatement } from "../../public/first/statement.js";
import { sortRow } from "../../public/first/sort.js";

function page(...lines) {
  const words = lines.flatMap((line, i) => line.flatMap((text, j) => {
    if (!text) return [];
    const x1 = [0.02, 0.17, 0.49, 0.66, 0.83][j];
    const y1 = 0.1 + i * 0.04;
    return [{ text, x1, y1, x2: x1 + text.length * 0.008, y2: y1 + 0.015 }];
  }));
  return { words: words.reverse() };
}

const header = ["Txn Date", "Particulars", "Debit", "Credit", "Balance"];
const opening = ["", "Opening Balance", "", "", "500.00"];
const tea = ["01/12/26", "Tea", "20.00", "-", "480.00"];
const pay = ["02 Dec 2026", "Salary", "", "1,23,456.00", "1,23,936.00 Cr"];

function rejected(pages) {
  const r = readStatement(pages);
  assert.equal(r.ok, false);
  assert.match(r.problem, /^[a-z_]+$/);
  assert.deepEqual(r.rows, []);
  assert.equal(r.opening, null);
  assert.equal(r.closing, null);
}

test("shuffled cells, split date and amount suffix, narration above and below", () => {
  const p = page(header, opening, ["", "UPI/DR/"], tea, pay, ["", "Namoona Software"],
    ["", "Page Total", "20", "123456"], ["", "Closing Balance", "", "", "123936"]);
  const date = p.words.find(w => w.text === pay[0]);
  date.text = "02";
  date.x2 = 0.036;
  p.words.push({ ...date, text: "Dec", x1: 0.043, x2: 0.067 },
    { ...date, text: "2026", x1: 0.075, x2: 0.107, y1: date.y1 + 0.002 });
  const bal = p.words.find(w => w.text.endsWith(" Cr"));
  bal.text = "1,23,936.00";
  bal.x2 = 0.92;
  p.words.push({ ...bal, text: "Cr", x1: 0.93, x2: 0.95 });
  const result = readStatement([p]);
  assert.equal(result.ok, true, result.problem);
  assert.equal(result.opening_derived, false);
  assert.equal(result.opening, 500);
  assert.equal(result.closing, 123936);
  assert.deepEqual(result.rows, [
    { date: "2026-12-01", text: "UPI/DR/ Tea", out: 20, in: 0, balance: 480, page: 1 },
    { date: "2026-12-02", text: "Salary Namoona Software", out: 0, in: 123456, balance: 123936, page: 1 },
  ]);
});

test("same-day newest first with overdraft and no printed opening", () => {
  const r = readStatement([page(["Date", "Remarks", "", "Amount", "Balance"],
    ["01-Dec-26", "Deposit", "", "1000.00 CR", "500 Cr"],
    ["01-12-2026", "Purchase", "", "550 (Dr)", "500.00 Dr"])]);
  assert.equal(r.ok, true, r.problem);
  assert.equal(r.opening_derived, true);
  assert.equal(r.opening, 50);
  assert.deepEqual(r.rows.map(row => row.balance), [-500, 500]);
});

test("page balances carried forward are checkpoints", () => {
  const first = page(header, opening, tea, ["", "C/F", "", "", "480"]);
  const second = n => page(header, ["", "B/F", "", "", n], pay);
  assert.equal(readStatement([first, second("480")]).ok, true);
  rejected([first, second("481")]);
});

test("check paise before rounding to rupees", () => {
  const pages = value => [page(header, opening,
    ["29/02/24", "A", "10.50", "", "489.50"],
    ["01/03/24", "B", "10.50", "", value])];
  const r = readStatement(pages("479.00"));
  assert.equal(r.ok, true);
  assert.equal(r.rows[0].out, 11);
  assert.equal(r.closing, 479);
  rejected(pages("479.01"));
});

test("invalid dates, double entry, broken totals and layouts fail closed", () => {
  for (const row of [
    ["29/02/26", ...tea.slice(1)], ["", ...tea.slice(1)],
    [tea[0], "Tea", "30", "10", "480"],
    [tea[0], "Tea", "2,0", "", "480"], [...tea.slice(0, 4), "479"],
  ]) rejected([page(header, opening, row, pay)]);
  rejected([page(header, opening, tea, ["", "Total", "21", "0"])]);
  rejected([page(header, opening, tea, ["", "Closing Balance", "", "", "481"])]);
  rejected([page(header, opening, tea, ["", "Summary"],
    ["Opening Balance", "Total Debits", "Total Credits", "", "Closing Balance"],
    ["500", "19", "0", "", "480"])]);
  rejected([page(["Date", "Name", "One", "Two", "Three"], opening, tea)]);
  rejected([page(header, opening, tea), page(["Date", "Unknown"], pay)]);
  rejected([page(header, opening)]);
  rejected([]);
  rejected([{ words: [] }]);
});

const folder = new URL("./pages/", import.meta.url);
const files = () => readdirSync(folder).filter(f => f.endsWith(".json"));
const load = file => JSON.parse(readFileSync(new URL(file, folder), "utf8"));

test("splitting cells into individual words does not change the result", () => {
  for (const file of files()) {
    const pages = load(file);
    const original = readStatement(pages);
    for (const p of pages) {
      p.words = p.words.flatMap(w => {
        const width = (w.x2 - w.x1) / w.text.length;
        return [...w.text.matchAll(/\S+/g)].map(m => ({
          ...w, text: m[0], x1: w.x1 + width * m.index, x2: w.x1 + width * (m.index + m[0].length),
        }));
      });
    }
    const parsed = readStatement(pages);
    assert.equal(parsed.ok, true, file + " " + parsed.problem);
    assert.deepEqual(parsed, original);
  }
});

test("printed opening above the table, and a brought forward opening", () => {
  const r = readStatement([page(opening, header, tea)]);
  assert.equal(r.ok, true);
  assert.equal(r.opening_derived, false);
  rejected([page(["", "Opening Balance", "", "", "501"], header, tea)]);
  const bf = readStatement([page(header, ["", "B/F", "", "", "500"], tea)]);
  assert.equal(bf.opening_derived, false);
});

test("summary figures printed next to labels and balances on totals must agree", () => {
  const pages = (debit, end) => [page(header, opening, tea,
    ["", "Total", "20", "0", end], ["Summary"],
    ["Total Debits", debit, "Total Credits", "0"])];
  assert.equal(readStatement(pages("20", "480")).ok, true);
  rejected(pages("21", "480"));
  rejected(pages("20", "479"));
  rejected([page(header, opening, tea, ["Summary: Total Debits 21 Total Credits 0"])]);
});

test("direction column and overdraft, opening and closing in summary", () => {
  const pages = dr => [page(["Date", "Narration", "Amount", "Dr/Cr", "Balance"],
    ["01-12-26", "Tea", "20", dr, "10 Dr"], ["Summary"],
    ["Opening Balance", "10"], ["Closing Balance", "10 Dr"])];
  assert.equal(readStatement(pages("DR")).ok, true);
  for (const marker of ["CR", ""]) {
    assert.equal(readStatement(pages(marker)).rows[0].out, 20);
  }
});

test("a second date cannot replace the transaction date", () => {
  const p = page(["Value Date", "Txn Date", "Description", "Amount", "Balance"],
    ["02/12/26", "01/12/26", "Tea", "20 (Dr)", "480"]);
  const r = readStatement([p]);
  assert.equal(r.ok, true);
  assert.equal(r.rows[0].date, "2026-12-01");
});

test("a block of wrapped lines stays together on either side of its date", () => {
  for (const above of [true, false]) {
    const p = page(header, opening, tea, ["", "first line"], ["", "second line"], pay);
    for (const w of p.words) {
      if (w.text === "first line" || w.text === "second line") {
        const offset = (above ? 0.009 : -0.009) + (w.text === "first line" ? 0.007 : -0.007);
        w.y1 += offset;
        w.y2 += offset;
      }
    }
    const r = readStatement([p]);
    assert.equal(r.ok, true);
    assert.deepEqual(r.rows.map(row => row.text), above ?
      ["Tea", "first line second line Salary"] : ["Tea first line second line", "Salary"]);
  }
});

test("summary checks both counts and amounts", () => {
  const pages = n => [page(header, opening, tea, pay, ["Statement Summary"],
    ["Dr Count", "Cr Count", "Debits", "Credits", "Closing Bal."],
    [n, "1", "20", "1,23,456", "1,23,936"])];
  assert.equal(readStatement(pages("1")).ok, true);
  rejected(pages("2"));
});

test("unlabelled repeated pages fail even if their net change is zero", () => {
  const p = page(header, tea, ["01/12/26", "Refund", "", "20", "500"]);
  rejected([p, structuredClone(p)]);
});

test("only the first amount needs a sign or column when the opening is unknown", () => {
  const single = ["Date", "Narration", "", "Amount", "Balance"];
  const first = [tea[0], "Tea", "", "20.00", "480.00"];
  const next = [pay[0], "Salary", "", "INR 1,23,456", "₹1,23,936 Cr."];
  rejected([page(single, first, next)]);
  const parsed = readStatement([page(single, opening, first, next)]);
  assert.equal(parsed.ok, true, parsed.problem);
  assert.equal(parsed.rows[0].out, 20);
  assert.equal(parsed.rows[1].in, 123456);
  const wrong = readStatement([page(header, opening,
    [tea[0], "Tea", "", "20", "480"], [pay[0], "Salary", "123456", "", "123936"])]);
  assert.deepEqual(wrong.rows, parsed.rows);
});

test("an unknown layout on a page cannot be hidden by a valid table farther down", () => {
  rejected([page(["Date", "Movement", "Money"], tea, header, pay)]);
});

test("all five statements give the same transactions and running balances", () => {
  const originals = files().filter(f => !f.startsWith("format_"));
  assert.equal(originals.length, 5);
  const layouts = new Set();
  let original;
  for (const file of originals) {
    const pages = load(file);
    for (const p of pages) {
      assert.ok(p.words.some(w => w.text === "SAMPLE - MADE UP - NOT A REAL DOCUMENT"));
      for (const w of p.words) {
        assert.ok(0 <= w.x1 && w.x1 < w.x2 && w.x2 <= 1);
        assert.ok(0 <= w.y1 && w.y1 < w.y2 && w.y2 <= 1);
      }
    }
    const r = readStatement(pages);
    assert.equal(r.ok, true, file + " " + r.problem);
    layouts.add(r.layout);
    assert.equal(r.rows.length, 192);
    assert.equal(r.rows[0].date, "2026-07-01");
    assert.equal(r.rows.at(-1).date, "2026-12-31");
    let balance = r.opening;
    for (const row of r.rows) {
      balance += row.in - row.out;
      assert.equal(row.balance, balance);
    }
    assert.equal(balance, r.closing);
    const rows = r.rows.map(({ page, ...row }) => row);
    original ??= rows;
    assert.deepEqual(rows, original);
    const categories = rows.map(row => sortRow(row));
    assert.equal(categories.filter(c => c === "salary").length, 6);
    assert.equal(categories.filter(c => c === "refund").length, 1);
    for (const c of ["rent", "home", "food_out", "snacks", "groceries", "travel", "bills",
      "subscriptions", "fees", "cash", "to_people", "interest"]) assert.ok(categories.includes(c), c);
  }
  assert.equal(layouts.size, 5);
});

test("a lost page, duplicate, missing row, changed digit or false summary invalidates everything", () => {
  for (const file of files()) {
    const pages = load(file);
    rejected(pages.slice(1));
    rejected(pages.slice(0, -1));
    rejected([pages[0], ...pages]);
    rejected([pages[0], ...pages.slice(2)]);
    const p = pages[1];
    const amount = p.words.find(w => /50,000\.00/.test(w.text)) ??
      p.words.find(w => /\d+\.00/.test(w.text) && w.y1 > 0.25);
    rejected([pages[0], { words: p.words.filter(w => w.y1 !== amount.y1) }, ...pages.slice(2)]);
    const changed = structuredClone(pages);
    changed[1].words[p.words.indexOf(amount)].text = amount.text.replace(".00", ".01");
    rejected(changed);
    rejected([pages[1], pages[0], ...pages.slice(2)]);
    if (file.startsWith("format_")) continue;
    const last = pages.at(-1).words.findLast(w => /\d+\.00/.test(w.text));
    last.text = last.text.replace(".00", ".01");
    rejected(pages);
  }
});

test("formats A through L reproduce the same three months including wrapped narrations", () => {
  const expected = readStatement(load("debit.json")).rows.slice(0, 96).map(({ page, ...row }) => row);
  for (const id of "abcdefghijkl") {
    const pages = load("format_" + id + ".json");
    for (const p of pages) {
      const text = p.words.map(w => w.text).join(" ");
      assert.match(text, /Namoona Bank/);
      assert.match(text, /SAMPLE - MADE UP - NOT A REAL DOCUMENT/);
      let previous;
      for (const w of p.words.toSorted((a, b) => a.y1 - b.y1 || a.x1 - b.x1)) {
        if (previous?.y1 === w.y1) assert.ok(previous.x2 <= w.x1, id + " " + w.text);
        previous = w;
        assert.ok(0 <= w.x1 && w.x1 < w.x2 && w.x2 <= 1);
        assert.ok(0 <= w.y1 && w.y1 < w.y2 && w.y2 <= 1);
      }
    }
    const r = readStatement(pages);
    assert.equal(r.ok, true, id + " " + r.problem);
    assert.equal(r.opening, 12600);
    assert.equal(r.opening_derived, !"acf".includes(id), id);
    assert.equal(r.closing, expected.at(-1).balance);
    assert.equal(r.details.rows_seen, expected.length);
    assert.deepEqual(r.rows.map(({ page, ...row }) => row), expected, id);
  }
});

test("a cover, headerless continuation, footer, odd summary and terms page", () => {
  const pages = [
    page(["Savings account"], ["Registered Office 123 Main Road"]),
    page(header, opening, tea, ["", "This is a computer generated statement"]),
    page(["GST No. 12345"], pay, ["", "*Closing balance includes funds earmarked for hold"],
      ["", "Statement summary :-"], ["Closing Balance", "as above"]),
    page(["Terms"], ["Legends"], ["Reward points", "", "456"]),
  ];
  const r = readStatement(pages);
  assert.equal(r.ok, true, r.problem);
  assert.deepEqual(r.rows.map(row => [row.page, row.text]), [[2, "Tea"], [3, "Salary"]]);
  assert.deepEqual(r.details, { page: 4, pages: 4, rows_seen: 2, headings: ["date", "text", "out", "in", "balance"] });
  pages[2].words.find(w => w.text === pay[4]).text = "999.00";
  rejected(pages);
  const bad = readStatement(pages);
  assert.deepEqual(bad.details, { ...r.details, page: 3 });
});

test("time on the date, font changes, distance and the narration limit", () => {
  const p = page(header, ["01 Jul 2026 10:45 AM", "Tea", "20", "", "480"],
    ["", "small print"], [], [], ["", "advert"]);
  const small = p.words.find(w => w.text === "small print");
  small.y2 = small.y1 + 0.007;
  assert.equal(readStatement([p]).rows[0].text, "Tea");
  const long = "Long ".repeat(50);
  assert.equal(readStatement([page(header, [tea[0], long, "20", "", "480"])]).rows[0].text.length, 200);
});

test("a separate balance marker applies to overdrafts", () => {
  const p = page(["Date", "Remarks", "Amount", "Balance", "DR/CR"],
    [tea[0], "Tea", "-20", "10.00", "DR"], [pay[0], "Pay", "+50", "40", "CR"]);
  const r = readStatement([p]);
  assert.equal(r.ok, true, r.problem);
  assert.deepEqual(r.rows.map(row => row.balance), [-10, 40]);
  assert.equal(r.opening, 10);
});

test("continuation pages without numbers still have to connect", () => {
  for (const id of "abcdefghijkl") {
    const pages = load("format_" + id + ".json").map(p => ({ words: p.words.filter(w => w.y1 > 0.09) }));
    assert.equal(readStatement(pages).ok, true, id);
    rejected([pages[0], ...pages.slice(2)]);
    rejected([pages[0], pages[2], pages[1], ...pages.slice(3)]);
  }
});

test("each readable figure in summaries and transaction totals is checked", () => {
  for (const id of "acf") {
    const pages = load("format_" + id + ".json");
    const last = pages.at(id === "f" ? -2 : -1);
    const figures = last.words.filter(w => w.y1 > 0.83 && /^\d/.test(w.text));
    assert.equal(figures.length, id === "a" ? 6 : 3);
    for (const word of figures) {
      const original = word.text;
      word.text = original.replace(/\d$/, d => String((+d + 1) % 10));
      rejected(pages);
      word.text = original;
    }
  }
});

test("a serial before a split date, with amounts beside the year", () => {
  const p = page(header, opening, ["1. 1 Jul", "UPI/DR"], ["2026", "Ravi", "20", "", "480"]);
  const r = readStatement([p]);
  assert.equal(r.ok, true, r.problem);
  assert.deepEqual(r.rows, [{ date: "2026-07-01", text: "UPI/DR Ravi", out: 20, in: 0, balance: 480, page: 1 }]);
});

test("a dated transaction can have a shop name starting with Total", () => {
  const p = page(header, opening, tea, [pay[0], "Total Mall", "50", "", "430"]);
  assert.equal(readStatement([p]).closing, 430);
  p.words.find(w => w.text === "430").text = "431";
  rejected([p]);
});

test("a column halfway between debit and credit needs a balance to settle it", () => {
  const p = page(header, tea);
  const price = p.words.find(w => w.text === "20.00");
  price.x1 = 0.575;
  price.x2 = 0.615;
  rejected([p]);
  const earlier = page(opening);
  const withOpening = { words: [...p.words, ...earlier.words.map(w => ({ ...w, y1: 0.12, y2: 0.135 }))] };
  assert.equal(readStatement([withOpening]).rows[0].out, 20);
});

test("numbering may include or exclude an insert, and rows still connect across it", () => {
  const first = page(["Page 1 of 2"], header, opening, tea);
  const second = page(["Page 2 of 2"], pay);
  const offer = page(["Special offers"]);
  assert.equal(readStatement([first, offer, second]).ok, true);
  const numbered = [page(["Page 1 of 3"], header, opening, tea), page(["Page 2 of 3"], ["Rewards"]),
    page(["Page 3 of 3"], pay)];
  assert.equal(readStatement(numbered).ok, true);
  numbered[2].words.find(w => w.text === pay[4]).text = "1,23,937.00";
  rejected(numbered);
});
