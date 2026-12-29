// Puts the plan into words. The plan itself holds only numbers and names.
import { FACTS } from "./facts.js";
import { line } from "./say.js";
import { days, months, number, rupees, t } from "./words.js";

function reason({ why }) {
  const shaky = why.includes("new") || why.includes("uncertain");
  if (shaky && why.includes("depends")) return "both";
  if (shaky) return "uncertain";
  return why.includes("depends") ? "depends" : "usual";
}

const describe = {
  gap({ left }, me) {
    const why = left === 0 ? "even" : me.income === "uncertain" ? "uncertain" : "why";
    return { title: line("step.gap"), why: [line(`step.gap.${why}`, { left: rupees(Math.abs(left)) })] };
  },
  cushion({ target, have }) {
    return { title: line("step.cushion", { target: rupees(target) }), why: [line("step.cushion.why", { have: rupees(have ?? 0) })] };
  },
  card({ card, interest, from_savings, rest, months: time, never }, me, plan) {
    if (card === 0) return { title: line("step.card.done"), why: [] };
    const rate = FACTS.card_rate.value;
    const why = [line("step.card.why", { rate, cost: rupees(interest) })];
    if (from_savings > 0) why.push(line("step.card.savings", { from_savings: rupees(from_savings) }));
    if (rest > 0 && time) why.push(line("step.card.months", { left: rupees(plan.left), months: months(time) }));
    if (never) why.push(line("step.card.never", { left: rupees(plan.left) }));
    return { title: line("step.card", { card: rupees(card) }), why };
  },
  safety(safety, me, plan) {
    const { target, have, short, months: count, months_to_go: time, done } = safety;
    const why = done ? [] : [line("step.safety.why", { months: count, have: rupees(have ?? 0), short: rupees(short) })];
    why.push(line(`step.safety.reason.${reason(safety)}`));
    if (time) why.push(line("step.safety.time", { left: rupees(plan.left), months: months(time) }));
    return {
      title: line(done ? "step.safety.done" : "step.safety", { target: rupees(target) }),
      why,
      working: `${number(plan.essentials)} × ${count} = ${number(target)}`,
    };
  },
  free({ amount, idle }) {
    if (amount === 0) return { title: line("step.free.none"), why: [] };
    const why = [line("step.free.why")];
    if (idle) why.push({ ...line("step.free.cost", { cost: rupees(idle.cost) }), loud: true });
    const rates = { savings_rate: FACTS.savings_rate.value, deposit_rate: FACTS.deposit_rate.value };
    return {
      title: line("step.free", { amount: rupees(amount) }),
      why,
      small: idle && (idle.monthly ? t("step.free.cost_monthly", { ...rates, monthly: rupees(idle.monthly) }) : t("step.free.cost_now", rates)),
    };
  },
};

export function explain(step, me, plan) {
  return { ...describe[step.id](step.data, me, plan), how: t(`step.${step.id}.how`) };
}

/** The steps worth showing: nobody needs to read that a problem they never had is solved. */
export function shown(path, me) {
  return path.filter(({ id, state }) => {
    if (id === "gap") return state !== "done" && state !== "unknown";
    if (id === "cushion") return state !== "done" && state !== "unknown";
    if (id === "card") return state !== "done" || me.card === 0;
    return true;
  });
}

const REMINDERS = {
  late_return: ({ days_left }) => ({
    title: days_left ? t("also.late_return.title", { days: days(days_left) }) : t("also.late_return.last"),
    text: line("also.late_return.text"), go: ["tax", "also.late_return.go"],
  }),
  cover: ({ cover }) => ({
    title: t("also.cover.title"), text: line(`also.cover.${cover ?? "unknown"}`), go: ["words/health_cover", "also.read"],
  }),
  life: () => ({ title: t("also.life.title"), text: line("also.life.text"), go: ["words/term_cover", "also.read"] }),
  pf: () => ({ title: t("also.pf.title"), text: line("also.pf.text"), go: ["/pf/", "also.pf.go"] }),
};

export const remind = ({ id, data }) => REMINDERS[id](data);

/** Numbers that the explanations may use, written as they are spoken. */
export const cardValues = () => ({
  savings_rate: String(FACTS.savings_rate.value),
  deposit_rate: String(FACTS.deposit_rate.value),
  deposit_highest: String(FACTS.deposit_rate.highest),
  price_rise: String(FACTS.price_rise.value),
  ppf_rate: String(FACTS.ppf_rate.value),
  ppf_years: String(FACTS.ppf_rate.years),
  epf_rate: String(FACTS.epf_rate.value),
  card_rate: String(FACTS.card_rate.value),
  insured: rupees(FACTS.insured.value),
});
