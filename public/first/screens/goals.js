// Saving for something: what it takes each month, after the safety money.
import { el } from "../../js/dom.js";
import { FACTS } from "../facts.js";
import { goal } from "../goals.js";
import { amountField, button, link, pen, stuck } from "../parts.js";
import { makePlan } from "../plan.js";
import { book, put, today } from "../store.js";
import { has, monthName, number, rupees, t } from "../words.js";

const IDEAS = ["phone", "trip", "bike", "course", "parents", "wedding"];
const MONTHS_AHEAD = 60;

function monthsFrom(date) {
  const [year, month] = date.split("-").map(Number);
  return Array.from({ length: MONTHS_AHEAD }, (_, i) => {
    const at = year * 12 + month + i;
    return `${Math.floor(at / 12)}-${String((at % 12) + 1).padStart(2, "0")}`;
  });
}

const nameOf = (item) => (has(item.name) ? t(item.name) : item.name);

export function goals({ redraw }) {
  const items = book().goals;
  const plan = makePlan(book().me, FACTS, today());
  const save = (list) => { put({ goals: list }); redraw(); };
  const sums = items.map((item) => goal(item, today()));
  const need = sums.reduce((total, sum) => total + (sum.a_month ?? 0), 0);

  return el("section", { class: "page" },
    el("h1", {}, t("goals.title")),
    el("p", {}, t("goals.why")),
    plan.safety.short > 0 && el("p", { class: "strong" }, t("goals.after", { short: rupees(plan.safety.short) })),
    el("ul", { class: "goals" }, items.map((item, i) => {
      const sum = sums[i];
      const text = sum.left === 0 ? t("goals.reached") : sum.in_time ? t("goals.each", { amount: rupees(sum.a_month), when: monthName(item.by) }) : t("goals.late");
      return el("li", {}, el("div", { class: "row" }, el("span", { class: "strong" }, nameOf(item)), pen(number(item.amount))),
        el("p", {}, text), link(t("goals.remove"), () => save(items.filter((_, n) => n !== i))));
    })),
    need > 0 && plan.left != null && el("p", { class: "pen says" }, t(need <= plan.left ? "goals.fits" : "goals.not_fit", { need: rupees(need), left: rupees(plan.left) })),
    form((item) => save([...items, item]), items.length > 0));
}

function form(add, more) {
  let name = null;
  const title = el("input", { class: "text", maxlength: 24, "aria-label": t("goals.what"), placeholder: t("goals.what") });
  title.addEventListener("input", () => { name = title.value.trim(); chips.forEach((chip) => chip.classList.remove("strong")); });
  const chips = IDEAS.map((idea) => button(t(`goals.idea.${idea}`), (event) => {
    name = `goals.idea.${idea}`;
    title.value = "";
    chips.forEach((chip) => chip.classList.toggle("strong", chip === event.target));
  }, "chip"));
  const amount = amountField({ label: t("goals.amount") });
  const saved = amountField({ label: t("goals.saved") });
  const by = el("select", {}, monthsFrom(today()).map((month, i) => el("option", { value: month, selected: i === 5 }, monthName(month))));
  const write = button(t("goals.add"), () => {
    if (!name) return title.focus();
    if (!amount.read()) return amount.querySelector("input").focus();
    add({ name, amount: amount.read(), saved: saved.read() ?? 0, by: by.value });
  });
  return el("section", {}, el("h2", {}, t(more ? "goals.new" : "goals.what")),
    stuck(el("div", { class: "form" }, el("div", { class: "chips" }, chips), title,
      el("div", { class: "pair" }, amount, saved),
      el("label", { class: "amount-field" }, el("span", {}, t("goals.by")), el("span", { class: "rupee" }, by)), write)));
}
