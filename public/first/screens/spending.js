// Where the money goes. A bank statement is read here, on the phone, and never uploaded.
import { el } from "../../js/dom.js";
import { grouped } from "../lists.js";
import { button, dropHere, link, pen, row, stuck, tell as announce } from "../parts.js";
import { MOST_PAGES, pagesOf, prepare } from "../pdf.js";
import { overview } from "../query.js";
import { MONEY_OUT, calm, nameOf, normalise, sortRow } from "../sort.js";
import { readStatement } from "../statement.js";
import { forget } from "../say.js";
import { book, dropStatement, isExample, put, putMe, today } from "../store.js";
import { monthOnly, months, number, rupees, shortDate, t } from "../words.js";
import { forgetTalk, list } from "./ask.js";

const SAMPLE = "/first/samples/statement.pdf";
const TOP = 7;
// A change is worth a line only if it is large in rupees and in proportion.
const WORTH = 300;
const TREATS = ["food_out", "snacks"];

export function spending(app) {
  return book().statement ? result(app) : intro(app);
}

function intro({ redraw, go }) {
  const screen = el("section", { class: "page" });
  const file = el("input", { type: "file", accept: "application/pdf,.pdf", class: "sr", id: "statement" });
  const status = el("div", { role: "status" });
  file.addEventListener("change", () => file.files[0] && open(file.files[0], false));

  async function open(pdf, sample) {
    try {
      const pages = await pagesOf(pdf, {
        password: askPassword,
        reading: (n, all) => status.replaceChildren(el("p", { class: "pen" }, t("spend.reading", { n, all }))),
      });
      const read = readStatement(pages);
      if (!read.ok) return fail(read.problem?.includes("layout") ? "layout" : "balance", read);
      const { opening, closing } = read;
      const rows = sample ? read.rows.filter((item) => item.date <= today()) : read.rows;
      put({ statement: { rows, opening, closing, sample } });
      announce(t("spend.month"));
      redraw();
    } catch (error) {
      fail(["not_text", "offline", "too_long"].includes(error.code) ? error.code : "file");
    }
  }

  const askPassword = (again) => new Promise((done) => {
    const input = el("input", { type: "password", autocomplete: "off", class: "text", "aria-label": t("spend.password") });
    const form = el("form", { class: "note" },
      el("p", { class: "ask" }, t(again ? "spend.password.wrong" : "spend.password")),
      el("p", { class: "small" }, t("spend.password.help")), input, button(t("spend.password.open"), () => form.requestSubmit(), "chip strong"));
    form.addEventListener("submit", (event) => { event.preventDefault(); if (input.value) done(input.value); });
    status.replaceChildren(stuck(form));
    input.focus();
  });

  function fail(why, read) {
    status.replaceChildren(el("p", { class: "problem" }, t(why === "offline" ? "error.offline" : `spend.fail.${why}`, { n: MOST_PAGES })),
      read?.details && el("p", { class: "quiet small" }, `${read.problem} · ${JSON.stringify(read.details)}`),
      link(t("spend.by_hand"), () => go("tell")));
    file.value = "";
  }

  // Only once the reader is on the phone does flight mode work.
  const flight = el("li", { hidden: true }, t("spend.safe.2"));
  prepare().then(() => (flight.hidden = false), () => {});

  screen.append(
    el("h1", {}, t("spend.title")),
    el("p", {}, t("spend.why")),
    el("label", { class: "button main", for: "statement", tabindex: 0 }, t("spend.open")), file,
    status,
    link(t("spend.try"), async () => open(await (await fetch(SAMPLE)).blob(), true)),
    el("h2", {}, t("spend.safe")),
    el("ul", { class: "dots" }, el("li", {}, t("spend.safe.1")), flight, el("li", {}, t("spend.safe.3"))),
    el("details", { class: "how" }, el("summary", {}, t("spend.get")), el("p", {}, t("spend.get.how"))));
  return dropHere(screen, ([pdf]) => open(pdf, false));
}

function result({ go, redraw }) {
  const { statement, learnt } = book();
  const { rows } = statement;
  const all = overview(rows, learnt, today());
  const whole = all.months.filter((month) => month.whole);
  const dates = rows.map((item) => item.date).sort();

  return el("section", { class: "page" },
    el("h1", {}, t("spend.title")),
    statement.sample && el("p", { class: "quiet" }, t("spend.sample")),
    el("p", { class: "quiet" }, t("spend.checked", { rows: rows.length, from: shortDate(dates[0]), to: shortDate(dates.at(-1)) })),
    usual(all, whole),
    where(rows, whole, learnt, redraw),
    treats(whole),
    changes(all, whole),
    fees(all),
    repeats(all),
    use(all, statement.sample),
    el("h2", {}, t("spend.ask")),
    el("div", { class: "chips" }, [1, 2, 3].map((n) => button(t(`spend.ask.${n}`), () => { sessionStorage.setItem("ask", t(`spend.ask.${n}`)); go("ask"); }, "chip"))),
    link(t("spend.clear"), async () => {
      dropStatement();
      forgetTalk();
      await forget();
      announce(t("spend.cleared"));
      redraw();
    }));
}

const usual = ({ typical }) => typical && el("section", {}, el("h2", {}, t("spend.month")),
  el("dl", { class: "sums tight" }, row(t("spend.comes"), typical.in), row(t("spend.goes"), typical.out), row(t("line.left"), typical.in - typical.out, { look: "total" })));

/** One bar per category, for a usual month. Tapping it shows the payments, which can be sorted anew. */
function where(rows, whole, learnt, redraw) {
  const span = new Set(whole.map((month) => month.month));
  const used = rows.filter((item) => item.out && (!span.size || span.has(item.date.slice(0, 7))));
  const groups = grouped(used, (item) => sortRow(item, learnt));
  const sums = [...groups].map(([category, items]) => ({ category, items, amount: Math.round(items.reduce((sum, item) => sum + item.out, 0) / Math.max(1, span.size)) }))
    .sort((a, b) => b.amount - a.amount);
  const most = sums[0]?.amount ?? 1;
  const bars = sums.map(({ category, items, amount }) => el("details", { class: "bar" },
    el("summary", {}, el("span", { class: "fill", style: { width: `${Math.max(1.5, (amount / most) * 100)}%` } }), el("span", {}, t(`sort.${category}`)), pen(number(amount))),
    names(items, learnt, redraw)));
  return el("section", { class: "bars" }, bars.slice(0, TOP),
    bars.length > TOP && el("details", { class: "how" }, el("summary", {}, t("sort.other")), bars.slice(TOP)));
}

/** Small daily spends look small until they are seen for a year. */
function treats(whole) {
  const sum = whole.reduce((total, { by_category: by }) => total + TREATS.reduce((part, name) => part + (by[name] ?? 0), 0), 0);
  const month = whole.length ? Math.round(sum / whole.length) : 0;
  return month >= WORTH && el("p", { class: "pen says" }, t("spend.treats", { month: rupees(month), year: rupees(month * 12) }));
}

/** The shops and people in one category. A tap moves one to another category, for good. */
function names(items, learnt, redraw) {
  const groups = [...grouped(items, nameOf)].map(([name, list_]) => ({ name, n: list_.length, amount: list_.reduce((sum, item) => sum + item.out, 0) }))
    .sort((a, b) => b.amount - a.amount).slice(0, 12);
  return el("ul", { class: "payments" }, groups.map(({ name, n, amount }) => {
    const item = el("li", {}, el("button", { type: "button", on: { click: () => move(item, name, learnt, redraw) } },
      el("span", {}, calm(name)), el("span", { class: "quiet" }, n > 1 ? `× ${n}` : ""), pen(rupees(amount))));
    return item;
  }));
}

function move(item, name, learnt, redraw) {
  if (item.nextElementSibling?.classList.contains("note")) return item.nextElementSibling.remove();
  item.after(stuck(el("li", { class: "note" }, el("p", { class: "ask" }, t("spend.sort")),
    el("div", { class: "chips" }, MONEY_OUT.map((category) => button(t(`sort.${category}`), () => {
      put({ learnt: { ...learnt, [normalise(name)]: category } });
      announce(t("spend.sort.all", { name: calm(name) }));
      redraw();
    }, "chip"))))));
}

function changes({ biggest }, whole) {
  if (whole.length < 2 || !biggest.length) return null;
  const month = monthOnly(whole.at(-1).month);
  const large = biggest.filter(({ change, previous }) => Math.abs(change) >= WORTH && Math.abs(change) >= previous * 0.15);
  if (!large.length) return null;
  const texts = large.slice(0, 3).map(({ category, change }) => t(change > 0 ? "spend.change.up" : "spend.change.down", { amount: rupees(Math.abs(change)), what: t(`sort.${category}`), month }));
  return el("section", {}, el("h2", {}, t("spend.change")), el("ul", { class: "dots" }, texts.map((text) => el("li", {}, text))));
}

function fees({ charges, months: all }) {
  if (!charges.total) return el("section", {}, el("h2", {}, t("spend.fees")), el("p", {}, t("spend.fees.none")));
  return el("section", {}, el("h2", {}, t("spend.fees")),
    el("p", {}, t("spend.fees.total", { amount: rupees(charges.total), months: months(all.length) })), list(charges.rows));
}

const repeats = ({ repeats: items }) => items.length > 0 && el("section", {}, el("h2", {}, t("spend.repeats")),
  el("dl", { class: "sums tight" }, items.filter((item) => item.direction === "out").slice(0, 8).map((item) => row(calm(item.name), item.amount))));

/** Before and after, so that nobody's own numbers disappear unseen. A zero never replaces what was told. */
function use({ for_page: numbers }, sample) {
  if (!numbers || sample || isExample()) return null;
  const { me } = book();
  const change = Object.entries(numbers).filter(([key, value]) => value != null && value !== me[key] && !(value === 0 && me[key]));
  if (!change.length) return null;
  const place = el("div", {}, el("h2", {}, t("spend.use.title")),
    el("dl", { class: "sums tight" }, change.map(([key, value]) => row(t(`line.${key}`), value, { note: me[key] != null && t("spend.use.was", { amount: rupees(me[key]) }) }))),
    button(t("spend.use"), () => {
      putMe({ ...Object.fromEntries(change), ...("own_costs" in numbers && { costs: null }) }, "statement");
      place.replaceChildren(el("p", { class: "pen" }, t("spend.used")));
    }));
  return place;
}
