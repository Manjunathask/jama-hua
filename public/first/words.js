// Text in the chosen language, and amounts and dates the way people here write them.
export const LANGUAGES = [
  { code: "en-IN", name: "English", goOn: "Go on in English" },
  { code: "hi-IN", name: "हिन्दी", goOn: "हिन्दी में आगे बढ़ें" },
  { code: "kn-IN", name: "ಕನ್ನಡ", goOn: "ಕನ್ನಡದಲ್ಲಿ ಮುಂದುವರಿಯಿರಿ" },
];

let code = "en-IN";
let english = {};
let words = {};

const load = async (lang) => {
  const reply = await fetch(`/first/words/${lang}.json`).catch(() => null);
  return reply?.ok ? reply.json() : {};
};

export async function useLanguage(lang) {
  [english, words] = await Promise.all([load("en-IN"), lang === "en-IN" ? {} : load(lang)]);
  code = lang;
  document.documentElement.lang = lang;
  document.title = t("app.title");
}

export const lang = () => code;
export const has = (key) => key in english;

export function t(key, values = {}) {
  const text = words[key] ?? english[key] ?? key;
  return text.replace(/\{(\w+)\}/g, (whole, name) => values[name] ?? whole);
}

/** The names of the values that a text shows. */
export const valuesIn = (key) => [...(words[key] ?? english[key] ?? "").matchAll(/\{(\w+)\}/g)].map(([, name]) => name);

/** Does something in another of our languages, then returns to the one of the screen. */
export async function inLanguage(other, work) {
  const mine = code;
  if (other === mine) return work();
  await useLanguage(other);
  try {
    return work();
  } finally {
    await useLanguage(mine);
  }
}

const locale = () => `${code}-u-nu-latn`;
const digits = new Intl.NumberFormat("en-IN");

export const number = (n) => digits.format(Math.abs(n)).replace(/^/, n < 0 ? "−" : "");
export const rupees = (n) => (n < 0 ? "−" : "") + "₹" + digits.format(Math.abs(n));

/** Reads what someone typed: "50,000", "50k", "1.5 lakh". Null if it is no amount. */
export function amountIn(text) {
  const match = text.trim().toLowerCase().replace(/[₹,\s]/g, "").match(/^(\d+(?:\.\d+)?)(k|thousand|l|lakh|lakhs|cr|crore)?$/);
  if (!match) return null;
  const times = { k: 1e3, thousand: 1e3, l: 1e5, lakh: 1e5, lakhs: 1e5, cr: 1e7, crore: 1e7 }[match[2]] ?? 1;
  const amount = Math.round(Number(match[1]) * times);
  return amount <= 1e8 ? amount : null;
}

const SPOKEN = /(\d[\d,]*(?:\.\d+)?)\s*(k\b|thousand|hazaa?r|saa?vira|हजार|हज़ार|हज़ार|ಸಾವಿರ|l\b|lac\b|lakhs?|laksha|लाख|ಲಕ್ಷ|cr\b|crores?|करोड़|करोड़|ಕೋಟಿ)?/giu;
const UNITS = [[/^(k|thousand|haz|sa|हज|ಸಾ)/i, 1e3], [/^(l|लाख|ಲಕ್ಷ)/i, 1e5], [/^(c|करो|ಕೋಟಿ)/i, 1e7]];

/** The amount in what someone said: "6 lakh 40 thousand", "about 52,000 rupees". Null if there is none. */
export function amountSaid(text) {
  const plain = text.replace(/[०-९]/g, (digit) => digit.charCodeAt(0) - 0x966).replace(/[೦-೯]/g, (digit) => digit.charCodeAt(0) - 0xce6);
  let total = null;
  let smallest = Infinity;
  for (const [, digits, unit = ""] of plain.matchAll(SPOKEN)) {
    const times = UNITS.find(([start]) => start.test(unit))?.[1] ?? 1;
    // "6 lakh 40 thousand" goes on from the larger to the smaller. Anything else is another amount.
    if (total !== null && times >= smallest) break;
    total = (total ?? 0) + Number(digits.replaceAll(",", "")) * times;
    smallest = times;
    if (times === 1) break;
  }
  return total !== null && total <= 1e8 ? Math.round(total) : null;
}

export function months(n) {
  if (n < 1) return t("time.weeks");
  if (n < 18) return t(n === 1 ? "time.month" : "time.months", { n: Number.isInteger(n) ? n : n.toFixed(1) });
  return t("time.years", { n: Math.round(n / 6) / 2 });
}

export const days = (n) => t(n === 1 ? "time.day" : "time.days", { n });

const asDate = (iso) => new Date(`${iso.length === 7 ? iso + "-01" : iso}T00:00:00`);
export const monthName = (iso) => new Intl.DateTimeFormat(locale(), { month: "long", year: "numeric" }).format(asDate(iso));
export const monthOnly = (iso) => new Intl.DateTimeFormat(locale(), { month: "long" }).format(asDate(iso));
export const dateName = (iso) =>
  new Intl.DateTimeFormat(locale(), { day: "numeric", month: "long", year: "numeric" }).format(asDate(iso));
export const shortDate = (iso) =>
  new Intl.DateTimeFormat(locale(), { day: "numeric", month: "short" }).format(asDate(iso));
export const pageDate = (iso) => iso.split("-").reverse().join(".");
