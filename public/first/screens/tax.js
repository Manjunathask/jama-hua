// Income tax: the sum with all its working, whether to file, and how.
import { el } from "../../js/dom.js";
import { amountField, fill, link, reader, row } from "../parts.js";
import { line } from "../say.js";
import { book, put, today } from "../store.js";
import { both, filing, hraExempt, mustFile, settle } from "../tax.js";
import { dateName, days, number, rupees, t } from "../words.js";

const YEARS = ["2025-26", "2026-27"];
const CITIES = ["Delhi", "Mumbai", "Kolkata", "Chennai", "Bengaluru", "Hyderabad", "Pune", "Ahmedabad"];
const STEPS = 7;
// The paper that shows salary and tax has a new name from the year 2026-27.
const PAPER = { "2025-26": "Form 16", "2026-27": "Form 130" };
// Things that make a return a duty, whatever someone earns.
const CHECKS = ["foreign", "big_travel", "big_power_bill", "big_deposits"];

let year;

export function tax({ redraw }) {
  year ??= filing({ year: YEARS[0], today: today() }).state === "late" ? YEARS[0] : YEARS[1];
  const facts = () => book().tax[year] ?? {};
  const save = (key) => (value) => { put({ tax: { ...book().tax, [year]: { ...facts(), [key]: value } } }); fill(result, work(facts(), save)); };
  const field = (key, help) => amountField({ label: t(`tax.${key}`), help: help && t(`tax.${key}.help`, { form: PAPER[year] }), value: facts()[key], change: save(key) });

  const years = el("div", { class: "options", role: "radiogroup", "aria-label": t("tax.which") }, YEARS.map((one) =>
    el("button", { type: "button", class: "option choice", role: "radio", "aria-checked": String(one === year), on: { click: () => { year = one; redraw(); } } },
      el("span", {}, el("b", {}, t(`tax.${one}`)), el("small", {}, t(`tax.${one}.note`))))));
  const late = filing({ year, today: today() }).only_new;
  const claims = !late && el("details", { class: "how" }, el("summary", {}, t("tax.more")),
    el("p", { class: "quiet small" }, t("tax.more.why")),
    el("div", { class: "fields" }, ["saved123", "health", "own_nps", "basic", "hra", "rent"].map((key) => field(key)),
      picker("months", ["", ...Array.from({ length: 12 }, (_, i) => i + 1)], facts(), save), picker("city", ["", ...CITIES], facts(), save)));
  const result = el("div", { class: "result" }, work(facts(), save));

  return el("section", { class: "page" },
    el("h1", {}, t("tax.title")),
    el("p", {}, t("tax.which")), years,
    el("div", { class: "fields" }, field("salary", true), field("interest"), field("tds", true)),
    claims, result,
    el("p", { class: "quiet small foot" }, t("tax.not_for")));
}

function picker(key, options, facts, save) {
  const select = el("select", { "aria-label": t(`tax.${key}`), on: { change: (event) => save(key)(event.target.value) } },
    options.map((name) => el("option", { value: name, selected: String(name) === String(facts[key] ?? "") }, name || "–")));
  return el("label", { class: "amount-field" }, el("span", {}, t(`tax.${key}`)), el("span", { class: "rupee" }, select));
}

function work(facts, save) {
  if (!facts.salary) return [el("p", { class: "quiet" }, t("tax.empty"))];
  const { salary, interest, tds, saved123, health, own_nps, basic, hra, rent, months } = facts;
  const hra_exempt = basic && hra && rent && months ? hraExempt({ year, basic, hra, rent, big_city: facts.city ?? "", months: Number(months) }) : 0;
  const input = { year, salary, interest: interest ?? 0, tds: tds ?? 0, saved123: saved123 ?? 0, health: health ?? 0, own_nps: own_nps ?? 0, hra_exempt };
  const sums = both(input);
  if (!sums.new.supported) return [el("p", { class: "problem" }, t("tax.too_high"))];
  const calendar = filing({ year, today: today(), income: sums.new.income });
  const used = !calendar.only_new && sums.cheaper === "old" ? sums.old : sums.new;
  const claimed = Object.values({ saved123, health, own_nps, hra: hra_exempt }).some(Boolean);
  const duties = mustFile({ ...input, regime: used.regime, ...Object.fromEntries(CHECKS.map((key) => [key, Boolean(facts[key])])) });
  return [
    ...sheet(used, tds, settle(used, { fee: calendar.fee, must: duties.must }), calendar),
    el("p", {}, t(used.regime === "new" ? "tax.regime.new" : "tax.regime.old", { amount: rupees(sums.saves) }),
      used.regime === "new" && !calendar.only_new && claimed && sums.cheaper === "new" && " " + t("tax.regime.saves", { amount: rupees(sums.saves) }),
      calendar.only_new && " " + t("tax.regime.late")),
    ...duty(duties, used, calendar, facts, save),
    ...howTo(),
  ];
}

/** The working, line by line, as one would write it in a notebook. */
function sheet(sum, tds, { fee, balance }, calendar) {
  const taxed = sum.slabs.filter((slab) => slab.rate > 0 && slab.amount > 0);
  const claims = sum.deductions.reduce((total, { amount }) => total + amount, 0);
  const minus = (label, amount) => amount > 0 && row(t(label), -amount);
  const summary = line(sum.tax === 0 ? "tax.zero" : "tax.say", { tax: rupees(sum.tax) });
  return [
    el("div", { class: "title-row" }, el("h2", {}, t("tax.result")), reader([summary])),
    el("p", { class: "pen says first" }, summary.text),
    el("dl", { class: "sums" },
      row(t("tax.gross"), sum.gross), minus("tax.standard", sum.standard), minus("tax.claims", claims), row(t("tax.income"), sum.income, { look: "total" }),
      taxed.map((slab) => row(t("tax.slab", { rate: slab.rate, amount: number(slab.amount) }), slab.tax, { look: "minor" })),
      minus("tax.rebate", sum.rebate), minus("tax.relief", sum.relief), sum.cess > 0 && row(t("tax.cess"), sum.cess),
      row(t("tax.tax"), sum.tax, { look: "total" }),
      (tds != null || fee > 0) && [row(t("tax.already"), -(tds ?? 0) || 0), fee > 0 && row(t("tax.fee"), fee),
        row(t(balance > 0 ? "tax.to_pay" : balance < 0 ? "tax.back" : "tax.settled"), Math.abs(balance), { look: "total" })]),
    calendar.state === "late" && balance - fee > 0 && el("p", {}, t("tax.interest_note")),
  ];
}

function duty({ must, because, limit, refund_waiting }, sum, calendar, facts, save) {
  const texts = [];
  if (because.includes("income")) texts.push(t("tax.file.yes", { limit: rupees(limit + sum.standard) }));
  else if (because.includes("tds")) texts.push(t("tax.file.yes_tds", { tds: rupees(25000) }));
  else if (must) texts.push(t("tax.file.yes_other"));
  else if (refund_waiting) texts.push(t("tax.file.refund", { amount: rupees(-sum.balance) }));
  else texts.push(t("tax.file.no", { limit: rupees(limit + sum.standard) }));
  if (calendar.state === "late") {
    texts.push(calendar.days_left ? t("tax.when.late", { date: dateName(calendar.last_day), days: days(calendar.days_left) }) : t("tax.when.today"));
    if (must) texts.push(t("tax.when.fee", { fee: rupees(calendar.fee) }));
  } else if (calendar.state === "closed") texts.push(t("tax.when.closed"));
  else texts.push(t(`tax.when.${calendar.state}`, { date: dateName(calendar.due) }));
  // Below the limit, one of these can still make it a duty.
  const checks = !because.includes("income") && !because.includes("tds") && el("div", { class: "checks" }, el("p", { class: "strong" }, t("tax.checks")),
    CHECKS.map((key) => el("label", {}, el("input", { type: "checkbox", checked: Boolean(facts[key]), on: { change: (event) => save(key)(event.target.checked) } }), el("span", {}, t(`tax.check.${key}`)))));
  return [el("h2", {}, t("tax.file")), ...texts.map((text) => el("p", {}, text)), checks];
}

const howTo = () => [
  el("h2", {}, t("tax.how")),
  el("ol", { class: "numbered" }, Array.from({ length: STEPS }, (_, i) => el("li", {}, t(`tax.how.${i + 1}`, { form: PAPER[year] })))),
  el("p", { class: "strong" }, t("tax.how.no_share")),
  link(t("tax.how.open"), () => window.open("https://www.incometax.gov.in/iec/foportal/", "_blank", "noopener")),
];
