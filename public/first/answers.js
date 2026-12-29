// Turns what the server understood into an answer. Every number comes from the phone's own sums.
import { FACTS } from "./facts.js";
import { afford, makePlan } from "./plan.js";
import { runQuery } from "./query.js";
import { line, signed } from "./say.js";
import { explain } from "./steps.js";
import { book, today } from "./store.js";
import { monthName, months, rupees, shortDate, t } from "./words.js";
import { calm, nameOf } from "./sort.js";

const toPage = { label: "ask.see_page", go: "page" };
const toTax = { label: "ask.see_tax", go: "tax" };
const toStatement = { label: "answer.spending_go", go: "spending" };
const toCard = (card) => card && { label: t("ask.read_card", { title: t(`card.${card}.title`) }), go: `words/${card}`, ready: true };

function next(me, plan) {
  if (!plan.ready) return { lines: [line("answer.no_page")], links: [{ label: "start.talk", go: "tell" }] };
  const step = plan.path.find(({ id }) => id === plan.next);
  if (!step) return { lines: [line("answer.next_done")], links: [toPage] };
  const { title, why } = explain(step, me, plan);
  return { lines: [line("answer.next", { step: title.text }), ...why], links: [toPage] };
}

function ownPage(me, plan) {
  if (!plan.ready) return next(me, plan);
  const { left, safety } = plan;
  const out = me.comes_in - left;
  const lines = [line(left > 0 ? "answer.left" : "answer.left_none", { left: rupees(left), comes_in: rupees(me.comes_in), out: rupees(out) })];
  const step = plan.path.find(({ id }) => id === "safety");
  if (step.state !== "unknown") {
    const { title, why } = explain(step, me, plan);
    lines.push(title, why[0]);
  } else if (safety.target) lines.push(line("step.safety", { target: rupees(safety.target) }));
  return { lines, links: [toPage] };
}

/** "a bike" as the name of a goal: "Bike". */
function titled(thing) {
  const name = (thing ?? "").trim().replace(/^(an?|the|my|new)\s+/i, "").slice(0, 24);
  return name.charAt(0).toUpperCase() + name.slice(1);
}

/** `wish` is { price, monthly, thing }. What is not known yet is asked for before any yes. */
export function canBuy(wish, me, plan) {
  if (!wish.price) return { lines: [line("answer.afford.price")], price: wish };
  const result = afford(wish, me, plan, today());
  if (result.state === "unknown") return { lines: [line("answer.afford.unknown")], ask: result.missing[0], wish };
  if (result.state === "gap") {
    return { lines: [result.left ? line("answer.afford.gap", { left: rupees(-result.left) }) : line("answer.afford.none")], links: [toPage] };
  }
  const values = Object.fromEntries(Object.entries({ ...result, price: wish.price }).map(([key, value]) => [key, typeof value === "number" ? rupees(value) : value]));
  if (result.months) Object.assign(values, { months: months(result.months), when: monthName(result.when) });
  const lines = [line(`answer.afford.${result.state}`, values)];
  if (result.months && me.income !== "steady") lines.push(line("answer.uncertain"));
  const goal = result.when && { name: titled(wish.thing) || t("goals.idea.any"), amount: wish.price, saved: Math.min(plan.free, wish.price), by: result.when };
  return { lines, links: [goal && { label: "answer.make_goal", goal }, toPage] };
}

/** What was asked for in words: "last month" as "in November 2026". */
function when(query, { from, to }) {
  const kind = query.period;
  if (kind === "last_days") return t("spend.when.last_days", { n: query.days });
  if (kind === "all") return t("spend.when.all", { from: shortDate(from), to: shortDate(to) });
  return t(`spend.when.${kind}`, { month: monthName(from) });
}

function spending(query) {
  const { statement, learnt } = book();
  if (!statement) return { lines: [line("answer.spending")], links: [toStatement] };
  if (!query) return { lines: [line("answer.sorry")] };
  const { op, category, words, direction } = query;
  const found = runQuery({ op, category, words, direction, period: { kind: query.period, month: query.month, days: query.days } }, statement.rows, learnt, today());
  const rows = found.rows ?? [];
  if (!rows.length) return { lines: [line("spend.answer.none")], secret: true };
  const total = rows.reduce((sum, row) => sum + row[direction], 0);
  const what = words || t(`sort.${category}`);
  const base = { what, when: when(query, found.now ?? found.period), amount: rupees(total), n: rows.length };
  if (op === "biggest") {
    const { biggest: row } = found;
    return { lines: [line("spend.answer.biggest", { amount: rupees(row[direction]), who: calm(nameOf(row)), date: shortDate(row.date) })], rows: [row], secret: true };
  }
  if (op === "compare" && found.previous != null) {
    return { lines: [line("spend.answer.compare", { ...base, current: rupees(found.current), previous: rupees(found.previous) })], rows, secret: true };
  }
  const key = op === "count" ? "count" : op === "list" ? "list" : direction === "in" ? "in" : "total";
  return { lines: [line(`spend.answer.${key}`, base)], rows, secret: true };
}

/** Someone who asks about safety money also hears how much that is for them. */
const own = (card, { safety }) => (card === "safety_money" && safety.target ? [line(safety.done ? "step.safety.done" : "step.safety", { target: rupees(safety.target) })] : []);

/** `secret` answers come from the bank statement: they are not spoken without a yes. */
export function answerTo(reply) {
  const { me } = book();
  const plan = makePlan(me, FACTS, today());
  switch (reply.kind) {
    case "next": return next(me, plan);
    case "page": return ownPage(me, plan);
    case "afford": return canBuy({ price: reply.price?.rupees, monthly: reply.price?.monthly ?? false, thing: reply.price?.thing }, me, plan);
    case "tax": return { lines: [line("answer.tax")], links: [toTax] };
    case "spending": return spending(reply.query);
    case "idea": return { lines: [signed(reply.text, reply.sig), ...own(reply.card, plan)], links: [toCard(reply.card)] };
    case "pick": return { lines: [line("answer.pick"), line("answer.pick_adviser")], links: [toCard(reply.card)].filter(Boolean) };
    case "hide": return { lines: [line("answer.hide")], links: [toTax] };
    case "scheme": case "scheme_loan": case "distress": case "who": return { lines: [line(`answer.${reply.kind}`)] };
    default: return { lines: [line("answer.other")] };
  }
}
