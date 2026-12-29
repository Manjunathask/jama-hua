import assert from "node:assert/strict";
import { test } from "node:test";
import { everyMonth, firstDate, once } from "../../public/first/calendar.js";
import { FACTS } from "../../public/first/facts.js";
import { grown, missed, table } from "../../public/first/grow.js";
import { gained, note, timeToLook } from "../../public/first/progress.js";

test("1,000 a month in a tin box is just that", () => {
  assert.equal(grown(0, 10), 120000);
  assert.equal(grown(0, 5), 60000);
});

test("1,000 a month at a yearly rate", () => {
  // One year at 12%: twelve payments that earn between one and twelve months.
  assert.equal(grown(12, 1), 12800);
  assert.ok(grown(6.25, 10) > grown(2.5, 10));
});

test("what a savings account brings less than deposits, rounded down", () => {
  // Checked with the closed formula for a sum with regular payments: 1,75,123 and 8,907 and 445.
  assert.equal(missed(FACTS, 5, 75_000, 25_000), 175_000);
  assert.equal(missed(FACTS, 5, 40_000, 0), 8_900);
  assert.equal(missed(FACTS, 5, 2_000, 0), 400);
  assert.equal(missed(FACTS, 5, 0, 0), 0);
});

test("PPF is shown only from the 15 years it is locked for", () => {
  assert.deepEqual(table(FACTS, 10).map((line) => line.id), ["tin", "savings", "deposit"]);
  assert.deepEqual(table(FACTS, 15).map((line) => line.id), ["tin", "savings", "deposit", "ppf"]);
});

test("the next payday", () => {
  assert.equal(firstDate(1, "2026-12-28"), "2027-01-01");
  assert.equal(firstDate(30, "2026-12-28"), "2026-12-30");
  assert.equal(firstDate(-1, "2026-12-28"), "2026-12-31");
  assert.equal(firstDate(-1, "2026-12-31"), "2027-01-31");
  assert.equal(firstDate(31, "2027-01-31"), "2027-02-28");
  assert.equal(firstDate(28, "2026-12-28"), "2027-01-28");
});

test("a reminder that calendars accept", () => {
  const file = everyMonth({ title: "₹15,000 to safety money; now", text: "ಸುರಕ್ಷತಾ ಹಣ ".repeat(12), day: 1, times: 8 }, "2026-12-28");
  assert.match(file, /DTSTART:20270101T100000\r\n/);
  assert.match(file, /RRULE:FREQ=MONTHLY;BYMONTHDAY=1;COUNT=8\r\n/);
  assert.match(file, /SUMMARY:₹15\\,000 to safety money\\; now/);
  for (const line of file.split("\r\n")) assert.ok(new TextEncoder().encode(line).length <= 75);
  assert.ok(file.replaceAll("\r\n ", "").includes("ಸುರಕ್ಷತಾ ಹಣ ".repeat(12).trimEnd()));
});

test("one entry per month, the latest wins", () => {
  let history = note([], 60000, "2026-10-02");
  history = note(history, 70000, "2026-10-30");
  history = note(history, 85000, "2026-11-30");
  assert.equal(history.length, 2);
  assert.deepEqual(gained(history), { since: "2026-10", amount: 15000 });
  assert.equal(note(history, null, "2026-12-01"), history);
});

test("nothing to compare after one month", () => assert.equal(gained(note([], 1, "2026-10-02")), null));

test("time to look again after four weeks", () => {
  const history = note([], 60000, "2026-11-30");
  assert.equal(timeToLook(history, "2026-12-27"), false);
  assert.equal(timeToLook(history, "2026-12-28"), true);
  assert.equal(timeToLook([], "2026-12-28"), false);
});

test("the server explains with the same numbers as the page", async () => {
  const { readFileSync } = await import("node:fs");
  const server = JSON.parse(readFileSync("app/texts/facts.json", "utf8"));
  const digits = new Intl.NumberFormat("en-IN");
  assert.deepEqual(server, {
    savings_rate: String(FACTS.savings_rate.value),
    deposit_rate: String(FACTS.deposit_rate.value),
    deposit_highest: String(FACTS.deposit_rate.highest),
    price_rise: String(FACTS.price_rise.value),
    ppf_rate: String(FACTS.ppf_rate.value),
    ppf_years: String(FACTS.ppf_rate.years),
    epf_rate: String(FACTS.epf_rate.value),
    card_rate: String(FACTS.card_rate.value),
    insured: `₹${digits.format(FACTS.insured.value)}`,
  });
});

test("a reminder for one day", () => {
  const file = once({ title: "Tax return", text: "Form 130 is here", date: "2027-06-15" }, "2026-12-29");
  assert.match(file, /DTSTART:20270615T100000\r\n/);
  assert.ok(!file.includes("RRULE"));
  assert.ok(!file.includes("\r\n\r\n"));
});
