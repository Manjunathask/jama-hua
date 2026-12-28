// Everything the notebook holds. It lives in this browser and nowhere else.
const KEY = "first-salary";
const FRESH = { lang: null, name: "", me: {}, goals: [], tax: {}, statement: null, learnt: {}, later: [], history: [] };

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
  mine = { ...mine, ...change };
  try {
    localStorage.setItem(KEY, JSON.stringify(mine));
  } catch {
    // Private windows may refuse to store. The page still works until it is closed.
  }
}

export const putMe = (change) => put({ me: { ...book().me, ...change } });

export const borrow = (example) => (borrowed = { ...FRESH, lang: mine.lang, ...example });
export const giveBack = () => (borrowed = null);

export function tearOut() {
  borrowed = null;
  mine = { ...FRESH, lang: mine.lang };
  localStorage.removeItem(KEY);
}

export const size = () => (localStorage.getItem(KEY) ?? "").length;

export function today() {
  const now = new Date();
  const two = (n) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}
