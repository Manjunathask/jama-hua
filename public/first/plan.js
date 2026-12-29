import { missed } from "./grow.js";

const monthly = ["comes_in", "own_costs", "sent_home", "emi", "already_saving"];
const lying = ["in_savings", "in_deposits"];
// Without these nobody can say what money is free. The rest makes the page more exact.
const needed = ["card", "sent_home", "emi", "income"];
const questions = [
  "comes_in", "own_costs", "in_savings", ...needed, "weak_month",
  "in_deposits", "depends", "already_saving", "cover", "invested",
];
const sleepingMinimum = 10_000;

function budget(me) {
  const ready = me.comes_in != null && me.own_costs != null;
  const essentials = me.own_costs == null
    ? null
    : me.own_costs + (me.sent_home ?? 0) + (me.emi ?? 0);
  return {
    ready,
    // Someone whose pay changes is asked for a weak month, because the page must hold then too.
    ask: questions.filter(key => me[key] == null && (key !== "weak_month" || me.income === "uncertain")),
    missing: needed.filter(key => me[key] == null),
    left: ready ? me.comes_in - essentials - (me.already_saving ?? 0) : null,
    not_told: [...monthly, ...lying].filter(key => me[key] == null),
    essentials,
  };
}

function monthsNeeded(amount, left) {
  return amount != null && left > 0 ? Math.ceil(amount / left) : null;
}

function safetyFund(me, facts, { essentials, left }) {
  const why = [];
  if (me.income === "new" || me.income === "uncertain") why.push(me.income);
  if (me.depends === "yes") why.push("depends");
  const months = why.length ? facts.safety_months.uncertain : facts.safety_months.value;
  const target = essentials == null ? null : months * essentials;
  const have = lying.every(key => me[key] == null) ? null : (me.in_savings ?? 0) + (me.in_deposits ?? 0);
  const short = target == null || have == null ? null : Math.max(0, target - have);
  return {
    months, why, target, have, short,
    done: short == null ? null : short === 0,
    runway: have != null && essentials > 0
      ? Math.floor(Math.max(0, have) * 10 / essentials) / 10
      : null,
    months_to_go: me.income === "steady" && me.card === 0 ? monthsNeeded(short, left) : null,
  };
}

function sleepingMoney(savings, essentials, facts) {
  if (savings == null || essentials == null) return null;
  const amount = savings - essentials;
  if (amount < sleepingMinimum) return null;

  // Subtract rates as integers so a half-rupee gain stays an exact tie.
  const rates = [facts.savings_rate, facts.deposit_rate, facts.price_rise]
    .map(rate => String(rate.value).split("."));
  const places = Math.max(...rates.map(([, fraction = ""]) => fraction.length));
  const [savingsRate, depositRate, priceRise] = rates.map(
    ([whole, fraction = ""]) => Number(whole + fraction.padEnd(places, "0"))
  );
  const yearly = rate => Math.round(amount * rate / (100 * 10 ** places));
  return {
    amount,
    savings_year: yearly(savingsRate),
    deposit_year: yearly(depositRate),
    gain: yearly(depositRate - savingsRate),
    prices_year: yearly(priceRise),
  };
}

/** Months until dues are gone when interest runs on what is left. Null if they never go. */
function monthsWithInterest(dues, payment, rate) {
  let months = 0;
  while (dues > 0) {
    const interest = dues * rate / 100;
    if (payment <= interest || months > 600) return null;
    dues = dues + interest - payment;
    months++;
  }
  return months;
}

function cardPayment(card, savings, reserve, left, rate) {
  const interest = card == null ? null : Math.round(card * rate / 100);
  if (card === 0) return { card, interest, from_savings: 0, rest: 0, months: 0, never: false };
  const from_savings = card == null || savings == null || reserve == null
    ? null
    : Math.min(card, Math.max(0, savings - reserve));
  const rest = from_savings == null ? null : card - from_savings;
  const months = rest == null || !(left > 0) ? null : monthsWithInterest(rest, left, rate);
  return { card, interest, from_savings, rest, months, never: rest > 0 && left > 0 && months == null };
}

const YEARS = 5;
const worthSaying = 1_000;

/** What it costs if the money that has no job just goes on lying in a savings account. */
function leftLying(me, { essentials, left }, free, facts) {
  // Safety money is not counted, and neither is what lies in deposits already.
  const amount = Math.min(free ?? 0, (me.in_savings ?? 0) - essentials);
  if (amount <= 0) return null;
  const monthly = Math.max(0, left ?? 0);
  const cost = missed(facts, YEARS, amount, monthly);
  return cost < worthSaying ? null : { amount, monthly, years: YEARS, cost };
}

function steps(me, facts, monthlyBudget, safety, free) {
  const { left, essentials } = monthlyBudget;
  const card = me.card ?? null;
  const savings = me.in_savings ?? null;
  // A payment needs the full cost of the protected month.
  const reserve = me.sent_home == null || me.emi == null ? null : essentials;
  const payment = cardPayment(card, savings, reserve, left, facts.card_rate.value);
  const path = [];
  let next = null;

  function add(id, done, data) {
    let state = "unknown";
    if (done) state = "done";
    else if (done === false) state = next ? "later" : "next";
    if (state === "next") next = id;
    path.push({ id, state, data });
  }

  // Costs that we have not heard about can only make the month dearer.
  const covered = savings == null || essentials == null ? null : savings < essentials ? false : reserve == null ? null : true;
  add("gap", left == null ? null : left > 0, { left });
  add("cushion", card == null ? null : card === 0 || covered, { target: essentials, have: savings });
  add("card", card == null ? null : card === 0, payment);
  add("safety", safety.done, safety);
  add("free", free == null || monthlyBudget.missing.length ? null : free === 0, { amount: free, idle: leftLying(me, monthlyBudget, free, facts) });
  const before = path.slice(0, path.findIndex(step => step.id === next));
  return { path, next, sure: next != null && before.every(step => step.state === "done") };
}

function reminders(me, facts, today) {
  const also = [];
  const cover = me.cover ?? null;
  if (cover == null || cover === "none" || cover === "employer") {
    const urgent = cover === "none" || (cover === "employer" && me.income === "uncertain");
    also.push({ id: "cover", urgent, data: { cover } });
  }
  if (me.depends === "yes") also.push({ id: "life", urgent: false, data: {} });
  const deadline = facts.late_return.value;
  if (today <= deadline) {
    const days_left = (Date.parse(deadline) - Date.parse(today)) / 86_400_000;
    also.push({ id: "late_return", urgent: true, data: { days_left } });
  }
  also.push({ id: "pf", urgent: false, data: {} });
  return also;
}

export function makePlan(me, facts, today) {
  const monthlyBudget = budget(me);
  const safety = safetyFund(me, facts, monthlyBudget);
  const free = safety.short == null ? null : Math.max(0, safety.have - safety.target);
  const limit = facts.insured.value;
  return {
    ...monthlyBudget,
    safety,
    free,
    sleeping: sleepingMoney(me.in_savings, monthlyBudget.essentials, facts),
    bank_limit: safety.have > limit ? { limit, over: safety.have - limit } : null,
    ...steps(me, facts, monthlyBudget, safety, free),
    also: reminders(me, facts, today),
  };
}

function monthAfter(today, months) {
  const [year, month] = today.split("-").map(Number);
  const count = year * 12 + month - 1 + months;
  return `${Math.floor(count / 12)}-${String((count % 12) + 1).padStart(2, "0")}`;
}

/** What comes before any wish: missing answers, dues, and months that cost more than they bring. */
function firstThings(me, { left, missing, safety }) {
  const unknown = [me.comes_in == null && "comes_in", me.own_costs == null && "own_costs", safety.have == null && "in_savings", ...missing].filter(Boolean);
  if (unknown.length) return { state: "unknown", missing: unknown };
  if (me.card > 0) return { state: "card", card: me.card };
  if (left <= 0) return { state: "gap", left };
  return null;
}

/** Can they buy something, or take on a cost each month, and still keep the safety money whole? */
export function afford({ price, monthly = false }, me, plan, today) {
  const first = firstThings(me, plan);
  if (first) return first;
  const { left, free } = plan;
  const { short } = plan.safety;
  if (monthly) return { state: left < price ? "monthly_no" : short > 0 ? "monthly_short" : "monthly_yes", left, after: left - price, short };
  if (price <= free) return { state: "yes", free, after: free - price };
  const months = Math.ceil((price - free + short) / left);
  return { state: short > 0 ? "short" : "wait", short, left, months, when: monthAfter(today, months) };
}

/** Is there room for saving `need` a month for goals? */
export function goalsFit(need, me, plan) {
  const first = firstThings(me, plan);
  if (first) return first;
  const { left, safety: { short } } = plan;
  return { state: short > 0 ? "short" : need <= left ? "fits" : "not_fit", need, left, short };
}
