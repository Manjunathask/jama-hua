import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

// The browser's memory, as far as the notebook uses it.
const memory = new Map();
globalThis.localStorage = {
  getItem: (key) => memory.get(key) ?? null,
  setItem: (key, value) => memory.set(key, value),
  removeItem: (key) => memory.delete(key),
};
globalThis.addEventListener = () => {};

const KEY = "first-salary";
const page = { lang: "kn-IN", opened: true, name: "Asha", me: { comes_in: 50000, own_costs: 22000 }, goals: [], tax: {}, statement: null, learnt: {}, later: [] };
let count = 0;
/** The app as if it had just been opened. */
const open = (stored) => {
  memory.clear();
  if (stored !== undefined) memory.set(KEY, typeof stored === "string" ? stored : JSON.stringify(stored));
  return import(`../../public/first/store.js?${++count}`);
};
const stored = () => JSON.parse(memory.get(KEY) ?? "null");
const slip = (month, change = {}) => ({ kind: "payslip", payslip: { month, gross: 58000, cuts: 4000, net: 54000, tds: 2000, pf: 1800, prof_tax: 200, basic: 30000, hra: 12000, ...change } });
const form = (year, change = {}) => ({
  kind: "form16",
  form16: { year, salary: 900000, other_employer: 0, exempt: 0, hra_exempt: 0, lta_exempt: 0, prof_tax: 0, saved123: 0, own_nps: 0, employer_nps: 0, health: 0, interest: null, tds: 9000, employer_tax: 0, new_regime: true, ...change },
});

beforeEach(() => memory.clear());

test("a notebook from before is opened again, with everything in it", async () => {
  const store = await open({ ...page, slip: { gross: 1 } });
  assert.equal(store.book().name, "Asha");
  assert.equal(store.book().me.comes_in, 50000);
  assert.equal(store.hasPage(), true);
  assert.deepEqual(store.book().papers, { payslips: [], forms: [] });
  assert.equal("slip" in store.book(), false);
});

test("nothing stored, or nonsense, opens an empty notebook", async () => {
  for (const nonsense of [undefined, "", "{", "[]", "null", '{"me":[]}']) {
    const store = await open(nonsense);
    assert.equal(store.hasPage(), false);
    assert.deepEqual(store.book().goals, []);
  }
});

test("a copy brings everything to another phone", async () => {
  const first = await open(page);
  first.addPapers([slip("2026-11")]);
  const text = first.copy();
  const second = await open();
  assert.equal(second.restore(text), true);
  assert.deepEqual(second.book(), first.book());
  assert.deepEqual(stored().papers, first.book().papers);
});

test("a damaged copy changes nothing", async () => {
  const store = await open(page);
  const good = { app: "first-salary", ...page };
  for (const bad of ["", "{}", JSON.stringify(page), { app: "first-salary" }, { ...good, me: {} }, { ...good, me: [] }, { ...good, papers: {} }, { ...good, goals: {} }, { ...good, statement: {} }]) {
    assert.equal(store.restore(typeof bad === "string" ? bad : JSON.stringify(bad)), false);
    assert.equal(store.book().name, "Asha");
    assert.equal(store.book().me.comes_in, 50000);
  }
});

test("a copy that can't be kept changes nothing", async () => {
  const store = await open(page);
  const { setItem } = localStorage;
  localStorage.setItem = () => { throw new Error("full"); };
  assert.equal(store.restore(JSON.stringify({ app: "first-salary", ...page, name: "Ravi" })), false);
  localStorage.setItem = setItem;
  assert.equal(store.book().name, "Asha");
});

test("a Form 16 fills its own year, whichever year is on the screen", async () => {
  const store = await open(page);
  store.addPapers([form("2025-26"), slip("2026-11")]);
  const { tax } = store.book();
  assert.deepEqual([tax["2025-26"].salary, tax["2025-26"].tds, tax["2025-26"].from.salary], [900000, 9000, "form16"]);
  assert.deepEqual([tax["2026-27"].salary, tax["2026-27"].more, tax["2026-27"].basic], [null, null, 30000]);
});

test("the salary follows once the other months are known", async () => {
  const store = await open(page);
  store.addPapers([slip("2026-11")]);
  store.otherMonths("2026-27", 3, 60000);
  const facts = store.book().tax["2026-27"];
  assert.deepEqual([facts.salary, facts.tds, facts.from.salary, facts.from.tds], [238000, null, "slips", undefined]);
  store.otherMonths("2026-27", 0, 58000);
  assert.deepEqual([store.book().tax["2026-27"].salary, store.book().tax["2026-27"].tds], [58000, 2000]);
});

test("new papers replace what was typed, but not what they don't show", async () => {
  const store = await open({ ...page, tax: { "2025-26": { salary: 1, interest: 4200, tds: 7 } } });
  store.addPapers([form("2025-26", { tds: null })]);
  const facts = store.book().tax["2025-26"];
  assert.deepEqual([facts.salary, facts.interest, facts.tds], [900000, 4200, null]);
});

test("forgetting papers forgets them in every year, and only them", async () => {
  const store = await open({ ...page, tax: { "2025-26": { interest: 4200, foreign: true } } });
  store.addPapers([form("2025-26"), slip("2026-11")]);
  store.otherMonths("2026-27", 2, 58000);
  store.dropPapers();
  const text = memory.get(KEY);
  for (const trace of ["900000", "9000", "58000", "30000", "12000", "form16", '"slips"']) assert.equal(text.includes(trace), false, trace);
  assert.deepEqual([store.book().tax["2025-26"].interest, store.book().tax["2025-26"].foreign], [4200, true]);
});

test("removing the statement removes the interest that came from it", async () => {
  const store = await open({ ...page, statement: { rows: [] }, me: { ...page.me, source: "statement" }, learnt: { swiggy: "snacks" }, tax: { "2026-27": { salary: 5, interest: 566, from: { interest: "statement" } }, "2025-26": { interest: 9 } } });
  store.dropStatement();
  const { statement, learnt, me, tax } = store.book();
  assert.deepEqual([statement, learnt, me.source, tax["2026-27"].interest, tax["2026-27"].salary, tax["2025-26"].interest], [null, {}, undefined, null, 5, 9]);
});

test("tearing everything out leaves only the language, and starts a new edition", async () => {
  const store = await open(page);
  const before = store.edition();
  store.tearOut();
  assert.equal(memory.has(KEY), false);
  assert.equal(store.book().lang, "kn-IN");
  assert.equal(store.hasPage(), false);
  assert.notEqual(store.edition(), before);
});

test("an example never touches the notebook", async () => {
  const store = await open(page);
  store.borrow({ name: "Someone", me: { comes_in: 1 } });
  store.putMe({ comes_in: 2 });
  store.addPapers([slip("2026-11")]);
  assert.equal(stored().me.comes_in, 50000);
  store.giveBack();
  assert.equal(store.book().name, "Asha");
  assert.deepEqual(store.book().papers.payslips, []);
});
