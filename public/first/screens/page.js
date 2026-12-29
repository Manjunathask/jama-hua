// The page: what comes in and goes out, what there is, and what to do next.
import { el, icon } from "../../js/dom.js";
import { everyMonth } from "../calendar.js";
import { FACTS } from "../facts.js";
import { button, inline, link, pen, question, reader, row, saveFile, stuck } from "../parts.js";
import { answered } from "../heard.js";
import { putOnHomeScreen, wayHome } from "../keep.js";
import { makePlan } from "../plan.js";
import { gained, note as remember, timeToLook } from "../progress.js";
import { line } from "../say.js";
import { explain, remind as reminderText, shown } from "../steps.js";
import { book, giveBack, isExample, put, putMe, today } from "../store.js";
import { dateName, monthName, months, pageDate, rupees, t } from "../words.js";

const MONTHLY = ["comes_in", "own_costs", "sent_home", "emi", "already_saving"];
const LYING = ["in_savings", "in_deposits", "invested", "card"];
let written = {};

export function page({ go, redraw }) {
  const { me, name, later } = book();
  const plan = makePlan(me, FACTS, today());

  const write = (key) => (value) => { putMe(answered(key, value)); redraw(); };
  let at = 0;
  function sum(key, look = "") {
    const isNew = written[key] !== me[key];
    const node = row(t(`line.${key}`), me[key], {
      look: `${look} ${isNew ? "write" : ""}`,
      note: key === "own_costs" && me.costs?.length > 1 ? me.costs.map((cost) => cost.what).join(" + ") : null,
      edit: () => {
        document.querySelector(".note.editing")?.remove();
        const note = question(key, write(key), { value: me[key], later: () => note.remove() });
        note.classList.add("editing");
        node.after(note);
        note.querySelector("input")?.focus();
      },
    });
    if (isNew) node.style.setProperty("--at", at++);
    return node;
  }
  // Lines nobody has filled in stay away until their question comes up.
  const known = (keys) => keys.filter((key) => me[key] != null && !(me[key] === 0 && key !== "in_savings")).map((key) => sum(key, key === "card" ? "red" : ""));

  const isNewMonth = !isExample() && timeToLook(book().history, today());
  put({ history: remember(book().history, plan.safety.have, isNewMonth ? book().history.at(-1).date : today()) });
  const ask = isNewMonth ? "new_month" : plan.ask.find((key) => !later.includes(key));
  const note = ask && !isExample() && question(ask,
    isNewMonth ? (value) => { put({ history: remember(book().history, value + (me.in_deposits ?? 0), today()) }); write("in_savings")(value); } : write(ask),
    { later: isNewMonth ? null : () => { put({ later: [...later, ask] }); redraw(); } });

  const spoken = [];
  const speakable = (text, look) => {
    const node = el("p", { class: look || null }, text.text);
    spoken.push([text, node]);
    return node;
  };
  const out = (me.own_costs ?? 0) + (me.sent_home ?? 0) + (me.emi ?? 0) + (me.already_saving ?? 0);
  const left = line(plan.left > 0 ? "answer.left" : "answer.left_none", { left: rupees(plan.left), comes_in: rupees(me.comes_in), out: rupees(out) });
  const top = el("dl", { class: "sums" }, known(MONTHLY), row(t("line.left"), plan.left, { look: "total" }));
  spoken.push([left, top]);
  const { runway } = plan.safety;
  const lasts = runway == null ? null : speakable(howLong(runway), "pen says");

  const steps = el("ol", { class: "steps" }, shown(plan.path, me).map((step) => {
    if (step.state === "unknown") return unknown(step, plan, write);
    const { title, why, how, working, small } = explain(step, me, plan);
    const open = step.state === "next";
    const paragraph = (text, look) => (open ? speakable(text, look) : el("p", { class: look || null }, text.text));
    const heading = paragraph(title, "title");
    if (open) heading.replaceChildren(el("span", { class: "marked" }, title.text));
    const body = [why.map((text) => paragraph(text, text.loud && "pen says")), small && el("p", { class: "quiet small" }, small), working && el("p", { class: "pen working" }, working), open && how && more(how),
      open && step.id === "free" && link(t("when.title"), () => go("words/when")),
      open && ["safety", "card"].includes(step.id) && plan.left > 0 && remind(step, plan)];
    return el("li", { class: step.state }, el("span", { class: "tick" }), open ? el("div", {}, heading, body) : el("details", {}, el("summary", {}, heading), body));
  }));

  const screen = el("section", { class: "page" },
    isExample() && stuck(el("div", { class: "banner" }, el("span", {}, t("page.example")), button(t("page.example_close"), () => { giveBack(); written = {}; go("start"); }, "chip strong"))),
    el("header", { class: "head" }, el("h1", {}, name ? t("page.title_name", { name }) : t("page.title")), pen(pageDate(today()), "date")),
    top,
    el("dl", { class: "sums" }, known(LYING)),
    lasts,
    plan.not_told.length > 0 && el("p", { class: "quiet small" }, t("page.not_counted", { list: plan.not_told.map((key) => t(`line.${key}`)).join(", ") })),
    grownSince(book().history),
    el("div", { class: "title-row" }, el("h2", {}, t("page.next")), reader(() => spoken.map(([text]) => text), (i) => spoken.forEach(([, node], n) => node.classList.toggle("reading", n === i)))),
    steps,
    note,
    sleeping(plan),
    limit(plan),
    el("h2", {}, t("page.dont_wait")),
    el("ul", { class: "steps also" }, [...plan.also].sort((a, b) => b.urgent - a.urgent).map((item) => reminder(item, go))),
    el("button", { type: "button", class: "option library", on: { click: () => go("words") } }, icon("book"), el("span", {}, el("b", {}, t("page.library")), el("small", {}, t("page.library_why")))),
    el("p", { class: "quiet small foot" }, t("page.footer")),
    home(),
    link(t("nav.data"), () => go("data")));
  written = { ...me };
  return screen;
}

function howLong(runway) {
  const whole = Math.floor(runway);
  if (runway === 0) return line("page.runway_none");
  return whole ? line("page.runway", { months: months(whole) }) : line("page.runway_short");
}

function grownSince(history) {
  const change = gained(history);
  if (!change?.amount) return null;
  return el("p", {}, t(change.amount > 0 ? "page.gained" : "page.lost", { month: monthName(change.since), amount: rupees(Math.abs(change.amount)) }));
}

const PAYDAYS = [1, 5, 7, -1];

/** Puts "15,000 into safety money" into the phone's own calendar, every payday. */
function remind(step, plan) {
  const save = (day) => {
    const title = t(`remind.${step.id}`, { left: rupees(plan.left) });
    const times = plan.safety.months_to_go ?? step.data.months ?? 12;
    saveFile("first-salary.ics", "text/calendar", everyMonth({ title, text: t("remind.text"), day, times: Math.min(times, 60) }, today()));
    box.replaceChildren(el("p", { class: "pen" }, t("remind.done")));
  };
  const box = el("div", {}, link(t("remind.open"), () => box.replaceChildren(stuck(el("div", { class: "note" }, el("p", { class: "ask" }, t("remind.ask")),
    el("div", { class: "chips" }, PAYDAYS.map((day) => button(day === -1 ? t("remind.last") : String(day), () => save(day), "chip"))))))));
  return box;
}

/** One tap next time, and a phone that doesn't clean the page away. */
function home() {
  const way = isExample() ? null : wayHome();
  if (way === "apple") return el("p", { class: "strong" }, t("home.apple_late"));
  if (way !== "ask") return null;
  const place = el("div", {}, el("button", { type: "button", class: "option", on: { click: async () => {
    if (await putOnHomeScreen()) place.replaceChildren(el("p", { class: "pen" }, t("home.done")));
  } } }, icon("page"), el("span", {}, el("b", {}, t("home.ask")), el("small", {}, t("home.why")))));
  return place;
}

const more = (how) => el("details", { class: "how" }, el("summary", {}, t("page.how")), el("p", {}, how));

/** A step that waits for an answer. The question is asked right there. */
function unknown({ id }, plan, write) {
  const key = id === "card" ? "card" : id === "safety" ? "in_savings" : plan.missing[0];
  if (!key || (id === "free" && key === "card")) return null;
  const title = id === "free" ? t("step.unknown.free") : t(id === "card" ? "step.unknown.card" : "step.unknown.savings");
  const why = id === "free" ? t("step.unknown.free_why") : id === "card" && t("step.unknown.why");
  return el("li", { class: "unknown" }, el("span", { class: "tick" }, "?"),
    el("div", {}, el("p", { class: "title" }, title), why && el("p", {}, why),
      link(t("step.unknown.tell"), (event) => event.target.replaceWith(question(key, write(key))))));
}

function sleeping({ sleeping: money }) {
  if (!money) return null;
  const { value: rate } = FACTS.price_rise;
  return el("section", {},
    el("h2", {}, t("sleep.title")),
    el("p", {}, t("sleep.text", { amount: rupees(money.amount), savings_year: rupees(money.savings_year), deposit_year: rupees(money.deposit_year) })),
    el("p", {}, t("sleep.prices", { rate, amount: rupees(money.amount), prices_year: rupees(money.prices_year) })),
    el("p", { class: "quiet small" }, t("sleep.source", { savings_rate: FACTS.savings_rate.value, deposit_rate: FACTS.deposit_rate.value, date: dateName(FACTS.deposit_rate.as_of) })));
}

function limit({ bank_limit: over }) {
  if (!over) return null;
  return el("section", {}, el("h2", {}, t("bank_limit.title")), el("p", {}, t("bank_limit.text", { limit: rupees(over.limit), over: rupees(over.over) })));
}

function reminder(item, go) {
  const { title, text, go: [where, label] } = reminderText(item);
  const open = () => (where.startsWith("/") ? (location.href = where) : go(where));
  return el("li", { class: item.urgent ? "urgent" : "" }, el("span", { class: "tick" }, item.urgent ? "!" : ""),
    el("div", {}, el("p", { class: "title" }, title), el("p", {}, `${text.text} `, inline(t(label), open))));
}
