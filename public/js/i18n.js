import { languageOf } from "./languages.js";

let code = "en-IN";
let english = {};
let words = {};

const load = async (lang) => {
  const reply = await fetch(`/strings/${lang}.json`).catch(() => null);
  return reply?.ok ? reply.json() : {};
};

export async function useLanguage(lang) {
  const [first, second] = await Promise.all([load("en-IN"), lang === "en-IN" ? {} : load(lang)]);
  english = first;
  words = second;
  code = lang;
  const { font } = languageOf(lang);
  document.documentElement.lang = lang;
  document.documentElement.style.setProperty("--script", `"${font}"`);
  loadFont(font);
}

function loadFont(font) {
  const id = font.replaceAll(" ", "-");
  if (document.getElementById(id)) return;
  const link = Object.assign(document.createElement("link"), {
    id,
    rel: "stylesheet",
    href: `https://fonts.googleapis.com/css2?family=${font.replaceAll(" ", "+")}:wght@400..800&display=swap`,
  });
  document.head.append(link);
}

export const lang = () => code;

export function t(key, values = {}) {
  const text = words[key] ?? english[key] ?? key;
  return text.replace(/\{(\w+)\}/g, (whole, name) => values[name] ?? whole);
}

// Month and date names come from the browser, with digits 0 to 9 in every language.
const locale = () => (code === "od-IN" ? "or-IN" : code) + "-u-nu-latn";
const day = (iso) => new Date(`${iso}T00:00:00`);

export const amount = (rupees) => "₹" + new Intl.NumberFormat("en-IN").format(rupees);
export const monthName = (month, style = { month: "long" }) =>
  new Intl.DateTimeFormat(locale(), style).format(day(`${month}-01`));
export const dateName = (iso) => new Intl.DateTimeFormat(locale(), { day: "numeric", month: "long" }).format(day(iso));
export const stampDate = (iso) => iso.split("-").reverse().join("-");
