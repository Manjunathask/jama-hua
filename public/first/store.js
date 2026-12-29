// Everything the notebook holds. It lives in this browser and nowhere else.
import { holdOn } from "./keep.js";

const KEY = "first-salary";
const FRESH = { lang: null, opened: false, name: "", me: {}, goals: [], tax: {}, statement: null, learnt: {}, later: [], history: [], aloud: [], papers: { payslips: [], forms: [] } };

function read() {
  try {
    return { ...FRESH, ...JSON.parse(localStorage.getItem(KEY)) };
  } catch {
    return { ...FRESH };
  }
}

let mine = read();
let borrowed = null;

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

/** Takes over a copy. False if the text is none of ours. */
export function restore(text) {
  let found;
  try {
    found = JSON.parse(text);
  } catch {
    return false;
  }
  const alike = (value, model) => model === null || (value !== null && typeof value === typeof model && Array.isArray(value) === Array.isArray(model));
  if (found?.app !== "first-salary" || !Object.keys(FRESH).every((key) => found[key] === undefined || found[key] === null || alike(found[key], FRESH[key]))) return false;
  borrowed = null;
  mine = { ...FRESH };
  put(Object.fromEntries(Object.keys(FRESH).filter((key) => found[key] != null).map((key) => [key, found[key]])));
  return true;
}

export function tearOut() {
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
