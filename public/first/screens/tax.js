// Income tax: the sum with all its working, whether to file, and how.
import { el } from "../../js/dom.js";
import { attach, paperLine } from "../attach.js";
import { once } from "../calendar.js";
import { amountField, button, fill, inline, link, pen, reader, row, saveFile, stuck } from "../parts.js";
import { interestIn } from "../query.js";
import { line } from "../say.js";
import { addPapers, book, put, today } from "../store.js";
import { both, estimate, filing, hraExempt, mustFile, settle } from "../tax.js";
import { dateName, days, monthName, months, number, rupees, shortDate, t } from "../words.js";
import { fromPapers, monthsLeft, withMore, yearOf } from "../year.js";

const YEARS = ["2025-26", "2026-27"];
const CITIES = ["Delhi", "Mumbai", "Kolkata", "Chennai", "Bengaluru", "Hyderabad", "Pune", "Ahmedabad"];
const STEPS = 7;
// The paper that shows salary and tax has a new name from the year 2026-27.
const PAPER = { "2025-26": "Form 16", "2026-27": "Form 130" };
const PAPER_COMES = { "2026-27": "2027-06-15" };
// Things that make a return a duty, whatever someone earns.
const CHECKS = ["foreign", "big_travel", "big_power_bill", "big_deposits"];
const FROM_FORM = ["salary", "tds", "interest", "saved123", "own_nps", "health", "prof_tax", "hra_exempt", "exempt"];

let year;

const facts = () => book().tax[year] ?? {};
const write = (change) => put({ tax: { ...book().tax, [year]: { ...facts(), ...change } } });

/** Fills the fields from the papers. `from` remembers where each value came from. */
function fillIn(papers) {
  if (papers?.source === "form16") {
    const found = FROM_FORM.filter((key) => papers[key] != null);
    write({ ...Object.fromEntries(found.map((key) => [key, papers[key]])), from: { ...facts().from, ...Object.fromEntries(found.map((key) => [key, "form16"])) } });
  } else if (papers?.source === "payslips") {
    const more = monthsLeft(papers) === 0 ? 0 : facts().more;
    const amounts = more == null ? { salary: null, tds: null } : withMore(papers, more, facts().usual ?? papers.usual);
    write({ ...amounts, basic: papers.basic, hra: papers.hra, prof_tax: more === 0 ? papers.prof_tax : null, exempt: null, hra_exempt: null, from: { ...facts().from, salary: "slips", tds: amounts.tds == null ? null : "slips" } });
  }
}

export function tax({ redraw }) {
  year ??= filing({ year: YEARS[0], today: today() }).state === "late" ? YEARS[0] : YEARS[1];
  const papers = fromPapers(book().papers, year);
  const save = (key) => (value) => {
    const { [key]: _, ...from } = facts().from ?? {};
    write({ [key]: value, from });
    fill(result, work(papers, save));
  };
  const field = (key, help) => amountField({
    label: t(`tax.${key}`), help: help && t(`tax.${key}.help`, { form: PAPER[year] }), value: facts()[key], change: save(key), source: sourceOf(key, papers),
  });

  const years = el("div", { class: "options", role: "radiogroup", "aria-label": t("tax.which") }, YEARS.map((one) =>
    el("button", { type: "button", class: "option choice", role: "radio", "aria-checked": String(one === year), on: { click: () => { year = one; redraw(); } } },
      el("span", {}, el("b", {}, t(`tax.${one}`)), el("small", {}, t(`tax.${one}.note`))))));
  const add = attach({
    title: t("tax.papers"), why: t("tax.papers.why"),
    done(read) {
      addPapers(read);
      write({ more: null, usual: null });
      fillIn(fromPapers(book().papers, year));
      redraw();
    },
  });
  const late = filing({ year, today: today() }).only_new;
  const claims = !late && el("details", { class: "how", open: Boolean(facts().rent || facts().saved123) }, el("summary", {}, t("tax.more")),
    el("p", { class: "quiet small" }, t("tax.more.why")),
    el("div", { class: "fields" }, ["saved123", "health", "own_nps", "basic", "hra", "rent"].map((key) => field(key)),
      picker("months", ["", ...Array.from({ length: 12 }, (_, i) => i + 1)], save), picker("city", ["", ...CITIES], save)));
  const result = el("div", { class: "result" }, work(papers, save));

  return el("section", { class: "page" },
    el("h1", {}, t("tax.title")),
    el("p", {}, t("tax.which")), years,
    el("div", { class: "space" }, add),
    papers && remarks(papers, redraw),
    papers?.source === "payslips" && monthsLeft(papers) > 0 && facts().more == null ? otherMonths(papers, redraw) : [
      !papers?.source && el("p", { class: "quiet" }, t("tax.or_type")),
      el("div", { class: "fields" }, field("salary", true), field("interest"), statementInterest(redraw), field("tds", true)),
      claims, result],
    el("p", { class: "quiet small foot" }, t("tax.not_for")));
}

function sourceOf(key, papers) {
  const from = facts().from?.[key];
  if (from === "form16") return t("tax.from.form16");
  if (from === "statement") return t("tax.from.statement");
  if (from !== "slips") return null;
  const { more, usual } = facts();
  return key === "salary" && more > 0 && papers ? t("tax.from.slips_more", { more: months(more), usual: rupees(usual ?? papers.usual) }) : t("tax.from.slips");
}

/** Everything about the papers that someone should know before trusting the sum. */
function remarks(papers, redraw) {
  const names = (list) => list.map((month) => monthName(month)).join(", ");
  const { source, elsewhere, twice = [], both: two = [], other_employer } = papers;
  const { payslips, forms } = book().papers;
  const counted = [
    ...forms.filter((form) => form.year === year).map((form16) => ({ kind: "form16", form16 })),
    ...(source === "payslips" ? payslips : []).filter((slip) => yearOf(slip.month) === year).sort((a, b) => a.month.localeCompare(b.month)).map((payslip) => ({ kind: "payslip", payslip })),
  ];
  return el("div", { class: "remarks" },
    counted.map((paper) => el("p", {}, pen("✓ "), paperLine(paper))),
    elsewhere.map((other) => el("p", {}, t("tax.elsewhere", { year: YEARS.includes(other) ? t(`tax.${other}`) : other }), " ",
      YEARS.includes(other) && inline(t("tax.go_year"), () => { year = other; fillIn(fromPapers(book().papers, year)); redraw(); }))),
    twice.length > 0 && el("p", {}, t("tax.twice", { months: names(twice) })),
    two.length > 0 && el("p", {}, t("tax.both", { months: names(two) })),
    other_employer && el("p", { class: "problem" }, t("tax.other_employer")),
    source === "payslips" && el("p", { class: "quiet small" }, t("tax.gross_note", { form: PAPER[year] })),
    link(t("attach.remove"), () => {
      const from = facts().from ?? {};
      const filled = Object.keys(from).filter((key) => ["form16", "slips"].includes(from[key]));
      put({ papers: { payslips: [], forms: [] } });
      write({ ...Object.fromEntries([...filled, "exempt", "hra_exempt", "prof_tax", "more", "usual"].map((key) => [key, null])), from: Object.fromEntries(Object.entries(from).filter(([, where]) => where === "statement")) });
      redraw();
    }));
}

/** Months without a payslip are asked for, never filled in silently. */
function otherMonths(papers, redraw) {
  const usual = amountField({ label: t("tax.usual"), value: papers.usual });
  const choose = (more) => {
    write({ more, usual: usual.read() ?? papers.usual });
    fillIn(papers);
    redraw();
  };
  return stuck(el("section", { class: "note" }, el("p", { class: "ask" }, t("tax.other_months", { n: months(papers.months.length) })),
    usual,
    el("div", { class: "chips" }, button(t("tax.no_more"), () => choose(0), "chip"),
      Array.from({ length: monthsLeft(papers) }, (_, i) => button(String(i + 1), () => choose(i + 1), "chip")))));
}

/** The bank statement already knows the interest. It is offered, not taken. */
function statementInterest(redraw) {
  const { statement, learnt } = book();
  if (!statement || statement.sample || facts().interest != null) return null;
  const found = interestIn(statement.rows, learnt, year);
  if (!found) return null;
  return el("p", { class: "small" }, t("tax.statement_interest", { amount: rupees(found.amount), from: shortDate(found.from), to: shortDate(found.to) }), " ",
    inline(t("tax.use"), () => {
      write({ interest: found.amount, from: { ...facts().from, interest: "statement" } });
      redraw();
    }));
}

function picker(key, options, save) {
  const select = el("select", { "aria-label": t(`tax.${key}`), on: { change: (event) => save(key)(event.target.value) } },
    options.map((name) => el("option", { value: name, selected: String(name) === String(facts()[key] ?? "") }, name || "–")));
  return el("label", { class: "amount-field" }, el("span", {}, t(`tax.${key}`)), el("span", { class: "rupee" }, select));
}

function work(papers, save) {
  const all = facts();
  if (!all.salary) return [el("p", { class: "quiet" }, t("tax.empty"))];
  const { salary, interest, tds, saved123, health, own_nps, basic, hra, rent, months: rented, prof_tax, exempt } = all;
  const hra_exempt = basic && hra && rent && rented ? hraExempt({ year, basic, hra, rent, big_city: all.city ?? "", months: Number(rented) }) : all.hra_exempt ?? 0;
  const input = {
    year, salary, interest: interest ?? 0, tds: tds ?? 0, saved123: saved123 ?? 0, health: health ?? 0, own_nps: own_nps ?? 0, hra_exempt,
    prof_tax: prof_tax ?? 0, exempt: exempt ?? 0,
  };
  const sums = both(input);
  if (!sums.new.supported) return [el("p", { class: "problem" }, t("tax.too_high"))];
  const calendar = filing({ year, today: today(), income: sums.new.income });
  const used = !calendar.only_new && sums.cheaper === "old" ? sums.old : sums.new;
  const claimed = Object.values({ saved123, health, own_nps, hra: hra_exempt }).some(Boolean);
  const duties = mustFile({ ...input, regime: used.regime, ...Object.fromEntries(CHECKS.map((key) => [key, Boolean(all[key])])) });
  return [
    ...sheet(used, tds, settle(used, { fee: calendar.fee, must: duties.must }), calendar),
    interest == null && el("p", { class: "quiet" }, t("tax.interest_unknown")),
    employerSum(papers),
    el("p", {}, t(used.regime === "new" ? "tax.regime.new" : "tax.regime.old", { amount: rupees(sums.saves) }),
      used.regime === "new" && !calendar.only_new && claimed && sums.cheaper === "new" && " " + t("tax.regime.saves", { amount: rupees(sums.saves) }),
      calendar.only_new && " " + t("tax.regime.late")),
    ...duty(duties, used, calendar, save, tds),
    ...howTo(),
  ];
}

/** Form 16 holds the employer's own sum. With the same numbers, ours must come to the same. */
function employerSum(papers) {
  if (papers?.employer_tax == null || papers.new_regime == null) return null;
  const { salary, interest, saved123, health, own_nps, hra_exempt, prof_tax, exempt, employer_tax: theirs } = papers;
  const mine = estimate({
    year, regime: papers.new_regime ? "new" : "old", salary, interest: interest ?? 0, saved123: saved123 ?? 0, health: health ?? 0,
    own_nps: own_nps ?? 0, hra_exempt: hra_exempt ?? 0, prof_tax: prof_tax ?? 0, exempt: exempt ?? 0,
  }).tax;
  const same = Math.abs(mine - theirs) <= 10;
  return el("p", { class: same ? "pen says" : "problem" }, t(same ? "tax.same_tax" : "tax.other_tax", { theirs: rupees(theirs), mine: rupees(mine) }));
}

/** The working, line by line, as one would write it in a notebook. */
function sheet(sum, tds, { fee, balance }, calendar) {
  const taxed = sum.slabs.filter((slab) => slab.rate > 0 && slab.amount > 0);
  const claims = sum.deductions.reduce((total, { amount }) => total + amount, 0);
  const minus = (label, amount) => amount > 0 && row(t(label), -amount);
  const summary = line(sum.tax === 0 ? "tax.zero" : "tax.say", { tax: rupees(sum.tax) });
  const source = facts().from?.interest === "statement" ? "statement" : "me";
  return [
    el("div", { class: "title-row" }, el("h2", {}, t("tax.result")), reader([summary], undefined, source)),
    el("p", { class: "pen says first" }, summary.text),
    el("dl", { class: "sums" },
      row(t("tax.gross"), sum.gross), minus("tax.standard", sum.standard), minus("tax.claims", claims), row(t("tax.income"), sum.income, { look: "total" }),
      taxed.map((slab) => row(t("tax.slab", { rate: slab.rate, amount: number(slab.amount) }), slab.tax, { look: "minor" })),
      minus("tax.rebate", sum.rebate), minus("tax.relief", sum.relief), sum.cess > 0 && row(t("tax.cess"), sum.cess),
      row(t("tax.tax"), sum.tax, { look: "total" }),
      fee > 0 && tds == null && row(t("tax.fee"), fee),
      tds != null && [row(t("tax.already"), -tds || 0), fee > 0 && row(t("tax.fee"), fee),
        row(t(balance > 0 ? "tax.to_pay" : balance < 0 ? "tax.back" : "tax.settled"), Math.abs(balance), { look: "total" })]),
    tds == null && el("p", {}, t("tax.tds_unknown")),
    calendar.state === "late" && balance - fee > 0 && el("p", {}, t("tax.interest_note")),
  ];
}

function duty({ must, because, limit, refund_waiting }, sum, calendar, save, tds) {
  const texts = [];
  if (because.includes("income")) texts.push(t("tax.file.yes", { limit: rupees(limit + sum.standard) }));
  else if (because.includes("tds")) texts.push(t("tax.file.yes_tds", { tds: rupees(25000) }));
  else if (must) texts.push(t("tax.file.yes_other"));
  else if (refund_waiting) texts.push(t("tax.file.refund", { amount: rupees(-sum.balance) }));
  else texts.push(t("tax.file.no", { limit: rupees(limit + sum.standard) }));
  if (tds == null && !must && !refund_waiting) texts.push(t("tax.file.tds_first"));
  if (calendar.state === "late") {
    texts.push(calendar.days_left ? t("tax.when.late", { date: dateName(calendar.last_day), days: days(calendar.days_left) }) : t("tax.when.today"));
    if (must) texts.push(t("tax.when.fee", { fee: rupees(calendar.fee) }));
  } else if (calendar.state === "closed") texts.push(t("tax.when.closed"));
  else texts.push(t(`tax.when.${calendar.state}`, { date: dateName(calendar.due) }));
  // Below the limit, one of these can still make it a duty.
  const checks = !because.includes("income") && !because.includes("tds") && el("div", { class: "checks" }, el("p", { class: "strong" }, t("tax.checks")),
    CHECKS.map((key) => el("label", {}, el("input", { type: "checkbox", checked: Boolean(facts()[key]), on: { change: (event) => save(key)(event.target.checked) } }), el("span", {}, t(`tax.check.${key}`)))));
  return [el("h2", {}, t("tax.file")), ...texts.map((text) => el("p", {}, text)), calendar.state === "not_open" && laterReminder(), checks];
}

/** A return for the running year can wait until its paper is there. */
function laterReminder() {
  const box = el("div", {}, link(t("tax.remind"), () => {
    saveFile("tax-return.ics", "text/calendar", once({ title: t("remind.tax"), text: t("remind.tax_text"), date: PAPER_COMES[year] }, today()));
    fill(box, el("p", { class: "pen" }, t("remind.saved")));
  }));
  return box;
}

const howTo = () => [
  el("h2", {}, t("tax.how")),
  el("ol", { class: "numbered" }, Array.from({ length: STEPS }, (_, i) => el("li", {}, t(`tax.how.${i + 1}`, { form: PAPER[year] })))),
  el("p", { class: "strong" }, t("tax.how.no_share")),
  link(t("tax.how.open"), () => window.open("https://www.incometax.gov.in/iec/foportal/", "_blank", "noopener")),
];
