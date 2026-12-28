// The passbook page that prints itself, month by month, and gets stamped.
import { el, icon, stillness, wait } from "./dom.js";
import { amount, dateName, lang, monthName, stampDate, t } from "./i18n.js";
import { languageOf } from "./languages.js";
import { printing, thud } from "./sound.js";
import { stamp } from "./stamp.js";

const PRINT = 420;
const HANG = 1300;
const SILENCE = 700;
const WORDS = { waiting: "too_soon", not_covered: "other_year", no_cut: "no_cut", excess: "check_numbers" };
const MAIN_LINES = ["missing", "short", "all_arrived", "waiting", "cannot_tell", "nothing_to_check", "excess", "not_covered"];

const lastCredit = (m) => m.credits.map((c) => c.credited_on).filter(Boolean).sort().at(-1);
const figure = (label, value) => el("span", { class: "figure" }, el("small", {}, label), el("b", {}, value));

function rowOf(m, withYear, open) {
  const style = withYear ? { month: "long", year: "numeric" } : { month: "long" };
  const row = el(
    "button",
    { class: `row ${m.state}`, type: "button", on: { click: () => open(m) } },
    el("span", { class: "month" }, m.month ? monthName(m.month, style) : t("not_clear")),
    figure(t("cut_from_pay"), m.cut === null ? "?" : amount(m.cut)),
    figure(t("reached_passbook"), m.arrived ? amount(m.arrived) : "–"),
    el("span", { class: "mark" }),
  );
  return el("li", {}, row);
}

async function settle(row, m, move) {
  const mark = row.querySelector(".mark");
  const date = lastCredit(m);
  const stamped = () => stamp(languageOf(lang()).stamp, date && stampDate(date));
  const land = (node) => {
    node.classList.remove("hanging");
    if (move) node.classList.add("lands");
    thud();
  };

  if (m.state === "arrived") {
    const node = stamped();
    mark.append(node);
    land(node);
    await wait(move ? 420 : 0);
  } else if (m.state === "arrived_late") {
    const node = stamped();
    if (move) node.classList.add("hanging");
    mark.append(node);
    await wait(move ? HANG * 0.45 : 0);
    const note = el("span", { class: move ? "late drawing" : "late" }, date ? t("came_late", { date: dateName(date) }) : "");
    row.querySelector("button").append(note);
    await wait(move ? HANG * 0.55 : 0);
    land(node);
    await wait(move ? 420 : 0);
  } else if (m.state === "missing") {
    // Nothing lands, and nothing is heard. Let that be noticed.
    await wait(move ? SILENCE : 0);
    mark.append(el("span", { class: "empty" }, el("b", {}, amount(m.cut)), t("not_there")));
    await wait(move ? SILENCE : 0);
  } else if (m.state === "short") {
    mark.append(el("span", { class: "less" }, t("less_by", { amount: amount(m.gap) })));
  } else {
    const word = t(WORDS[m.state] ?? "not_clear");
    mark.append(el("span", { class: "plain" }, m.state === "waiting" && icon("clock"), word));
  }
}

export async function printPage(result, open) {
  const withYear = new Set(result.months.map((m) => m.month?.slice(0, 4))).size > 1;
  const page = el("ol", { class: "page" });
  const finished = (async () => {
    const move = !stillness();
    await wait(move ? 350 : 0);
    for (const m of result.months) {
      const row = rowOf(m, withYear, open);
      page.append(row);
      if (move) {
        row.classList.add("printing");
        printing(PRINT);
        await wait(PRINT);
      }
      if (!page.isConnected) return;
      await settle(row, m, move);
    }
  })();
  return { page, finished };
}

function keepInView(sentence) {
  if (!sentence) return;
  const { top, bottom } = sentence.getBoundingClientRect();
  const hidden = top < 70 || bottom > innerHeight - 130;
  if (hidden) sentence.scrollIntoView({ block: "center", behavior: stillness() ? "auto" : "smooth" });
}

export function sentences(lines) {
  const main = MAIN_LINES.find((id) => lines.some((line) => line.id === id));
  const list = el(
    "div",
    { class: "sentences", "aria-live": "polite" },
    lines.map((line) => el("p", { class: line.id === main ? "main" : "" }, line.text)),
  );
  const follow = (n) => {
    [...list.children].forEach((p, i) => p.classList.toggle("spoken", i === n));
    keepInView(list.children[n]);
  };
  return { list, follow };
}
