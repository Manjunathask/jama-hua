// Everything the notebook holds. It lives in this browser and nowhere else.
import { holdOn } from "./keep.js";
import { fromPapers, monthsLeft, withMore, yearOf } from "./year.js";

const KEY = "first-salary";
const FRESH = { lang: null, opened: false, name: "", me: {}, goals: [], tax: {}, statement: null, learnt: {}, later: [], history: [], aloud: [], papers: { payslips: [], forms: [] } };

const isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
const alike = (value, model) => (model === null ? true : Array.isArray(model) ? Array.isArray(value) : isObject(model) ? isObject(value) : typeof value === typeof model);

/** Only what we know, in the shape we know. Null if it can't be a notebook of ours. */
function understood(found) {
  if (!isObject(found)) return null;
  const known = Object.keys(FRESH).filter((key) => found[key] !== undefined && found[key] !== null);
  if (!known.every((key) => alike(found[key], FRESH[key]))) return null;
  if (found.papers && !(Array.isArray(found.papers.payslips) && Array.isArray(found.papers.forms))) return null;
  if (found.statement && !Array.isArray(found.statement.rows)) return null;
  return { ...FRESH, ...Object.fromEntries(known.map((key) => [key, found[key]])) };
}

function read() {
  try {
    return understood(JSON.parse(localStorage.getItem(KEY))) ?? { ...FRESH };
  } catch {
    return { ...FRESH };
  }
}

let mine = read();
let borrowed = null;
// Counts up when the notebook is emptied or replaced, so that nothing that was still being read comes back.
let epoch = 0;
export const edition = () => epoch;

/** The page on screen: mine, or an example that is never saved. */
export const book = () => borrowed ?? mine;
export const isExample = () => borrowed !== null;
export const hasPage = () => mine.me.comes_in != null;

export function put(change) {
  if (borrowed) {
    borrowed = { ...borrowed, ...change };
    return;
  }
  if (!mine.opened && change.opened) holdOn();
  mine = { ...mine, ...change };
  try {
    localStorage.setItem(KEY, JSON.stringify(mine));
  } catch {
    // Private windows may refuse to store. The page still works until it is closed.
  }
}

/** `source` is "statement" if the numbers were read from one. */
export const putMe = (change, source = null) =>
  put({ me: { ...book().me, ...change, ...(source && { source }) } });

/** May sentences with these amounts be sent to be spoken? Asked once for own words, once for a statement. */
export const mayRead = (from) => isExample() || mine.aloud.includes(from);
export const allowReading = (from) => put({ aloud: [...new Set([...mine.aloud, from])] });

const FROM_PAPERS = ["form16", "slips"];
const writeTax = (year, change) => put({ tax: { ...book().tax, [year]: { ...book().tax[year], ...change } } });

/** Fills the tax page of one year from its papers. `from` remembers where each value came from. */
function fillYear(year) {
  const papers = fromPapers(book().papers, year);
  const facts = book().tax[year] ?? {};
  if (!papers?.source) return;
  let found = {};
  if (papers.source === "form16") {
    const { salary, tds, interest, saved123, own_nps, health, prof_tax, exempt, old_exempt } = papers;
    found = { salary, tds, interest, saved123, own_nps, health, prof_tax, exempt, old_exempt };
  } else {
    const more = monthsLeft(papers) === 0 ? 0 : facts.more;
    const amounts = more == null ? { salary: null, tds: null } : withMore(papers, more, facts.usual ?? papers.usual);
    found = { ...amounts, basic: papers.basic, hra: papers.hra, prof_tax: more === 0 ? papers.prof_tax : null, exempt: null, old_exempt: null };
  }
  const where = papers.source === "form16" ? "form16" : "slips";
  // What the papers don't show keeps what the person wrote, unless it came from papers before.
  const kept = Object.entries(found).filter(([key, value]) => value != null || FROM_PAPERS.includes(facts.from?.[key]) || ["salary", "tds"].includes(key));
  const from = { ...facts.from };
  for (const [key, value] of kept) {
    if (value == null) delete from[key];
    else from[key] = where;
  }
  writeTax(year, { ...Object.fromEntries(kept), from });
}

/** Keeps the amounts of payslips and Form 16, never the papers themselves. The same one is kept once. */
export function addPapers(read) {
  const { payslips, forms } = book().papers;
  const seen = new Set([...payslips, ...forms].map((paper) => JSON.stringify(paper)));
  const fresh = read.filter((paper) => {
    const text = JSON.stringify(paper.payslip ?? paper.form16);
    return !seen.has(text) && seen.add(text);
  });
  put({ papers: {
    payslips: [...payslips, ...fresh.filter((paper) => paper.payslip).map((paper) => paper.payslip)],
    forms: [...forms, ...fresh.filter((paper) => paper.form16).map((paper) => paper.form16)],
  } });
  for (const year of new Set(read.map(({ payslip, form16 }) => form16?.year ?? yearOf(payslip.month)))) {
    writeTax(year, { more: null, usual: null });
    fillYear(year);
  }
}

/** How many other months bring a salary, as the person said. */
export function otherMonths(year, more, usual) {
  writeTax(year, { more, usual });
  fillYear(year);
}

/** Forgets the papers and everything that was filled in from them, in every year. */
export function dropPapers() {
  const tax = Object.fromEntries(Object.entries(book().tax).map(([year, facts]) => {
    const filled = Object.keys(facts.from ?? {}).filter((key) => FROM_PAPERS.includes(facts.from[key]));
    const from = Object.fromEntries(Object.entries(facts.from ?? {}).filter(([key]) => !filled.includes(key)));
    return [year, { ...facts, ...Object.fromEntries([...filled, "more", "usual"].map((key) => [key, null])), from }];
  }));
  put({ papers: { payslips: [], forms: [] }, tax });
}

/** Takes the statement away, with everything that was learnt from it. */
export function dropStatement() {
  const { source, ...me } = mine.me;
  const tax = Object.fromEntries(Object.entries(mine.tax).map(([year, facts]) => {
    if (facts.from?.interest !== "statement") return [year, facts];
    const { interest, ...from } = facts.from;
    return [year, { ...facts, interest: null, from }];
  }));
  put({ statement: null, learnt: {}, me, tax });
}

export const borrow = (example) => (borrowed = { ...FRESH, lang: mine.lang, ...example });
export const giveBack = () => (borrowed = null);

/** Everything in the notebook as one text, for another phone. */
export const copy = () => JSON.stringify({ app: "first-salary", ...mine });

/** Takes over a copy. If it is none of ours, or empty, or can't be kept, everything stays as it was. */
export function restore(text) {
  let found = null;
  try {
    found = JSON.parse(text);
  } catch {
    return false;
  }
  const next = found?.app === "first-salary" ? understood(found) : null;
  if (!next || !Object.values(next.me).some((value) => typeof value === "number")) return false;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    return false;
  }
  borrowed = null;
  mine = next;
  epoch++;
  return true;
}

export function tearOut() {
  epoch++;
  borrowed = null;
  mine = { ...FRESH, lang: mine.lang };
  localStorage.removeItem(KEY);
}

// A second window must not bring old numbers back.
addEventListener("storage", (event) => {
  if (event.key === KEY || event.key === null) mine = read();
});

export function today() {
  const now = new Date();
  const two = (n) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}
