// One plain question at a time. The answer goes into our own copy of the papers.
import { el } from "./dom.js";
import { amount, monthName, t } from "./i18n.js";
import { placesOf } from "./lines.js";
import { passbookAround, placeOf } from "./proof.js";

const today = () => new Date().toLocaleDateString("en-CA");

const choices = (...pairs) =>
  el("div", { class: "choices" }, pairs.map(([label, run], i) =>
    el("button", { class: i ? "second" : "first", type: "button", on: { click: run } }, label)));

function amountField(value, done) {
  const input = el("input", { type: "number", inputmode: "numeric", min: 0, max: 200000, value: value ?? "", id: "typed" });
  const send = (event) => {
    event.preventDefault();
    if (input.value !== "" && input.validity.valid) done(Math.round(Number(input.value)));
  };
  return el("form", { class: "typed", on: { submit: send } },
    el("label", { for: "typed" }, t("correct_amount")), input, el("button", { class: "first" }, t("save")));
}

function monthField(value, done) {
  const now = new Date();
  const months = Array.from({ length: 24 }, (_, i) =>
    new Date(Date.UTC(now.getFullYear(), now.getMonth() - i, 1)).toISOString().slice(0, 7));
  const options = months.map((m) =>
    el("option", { value: m, selected: m === value }, monthName(m, { month: "long", year: "numeric" })));
  const select = el("select", { id: "typed" }, options);
  const send = (event) => {
    event.preventDefault();
    done(select.value);
  };
  return el("form", { class: "typed", on: { submit: send } },
    el("label", { for: "typed" }, t("correct_month")), select, el("button", { class: "first" }, t("save")));
}

// Sarvam may give a passbook value only the box of its whole table. Then we show its line.
async function boxOf(paper, { row, field }, read) {
  if (row === null || (read.box && !read.box.wide)) return read.box;
  const place = (await placesOf(paper))[row];
  const part = { wage_month: "month", due_month: "month", employee_share: "share" }[field];
  return place ? { page: place.page, ...(place[part] ?? place.row) } : paper.reading.rows[row].box;
}

async function confirmValue({ target }, papers, again) {
  const paper = target.paper === "payslip" ? papers.payslips.find((p) => p.reading.id === target.paper_id) : papers.passbook;
  const holder = target.row === null ? paper.reading : paper.reading.rows[target.row];
  const read = holder[target.field];
  const isMonth = target.field.endsWith("month");
  const keep = (value) => {
    holder[target.field] = { ...read, value, confirmed: true };
    again();
  };
  const field = isMonth ? monthField(read.value, keep) : amountField(read.value, keep);
  const place = await placeOf(paper, await boxOf(paper, target, read));
  if (read.value === null) return [place, field];
  const said = isMonth ? monthName(read.value, { month: "long", year: "numeric" }) : amount(read.value);
  const buttons = choices([t("yes"), () => keep(read.value)], [t("no_change"), () => buttons.replaceWith(field)]);
  return [place, el("p", { class: "said" }, said), buttons];
}

/** The parts of a question: what to look at, and the buttons. */
export async function questionParts(question, papers, answers, again) {
  const answer = (change) => {
    Object.assign(answers, change);
    again();
  };
  const yesNo = (name) => [choices([t("yes"), () => answer({ [name]: true })], [t("no"), () => answer({ [name]: false })])];

  if (question.code === "confirm_value") return confirmValue(question, papers, again);
  if (question.code === "same_employer") return yesNo("same_employer");
  if (question.code === "all_pages") return yesNo("all_pages");
  if (question.code === "vpf_inside") {
    const id = question.payslip_id;
    const set = (inside) => () => answer({ vpf_inside: { ...answers.vpf_inside, [id]: inside } });
    return [choices([t("yes"), set(true)], [t("no"), set(false)])];
  }
  if (question.code === "look_for_row") {
    const month = papers.reply.result.months.find((m) => m.month === question.month);
    const set = (seen) => () => answer({ looked: { ...answers.looked, [question.month]: seen } });
    return [...(await passbookAround(papers.passbook, month, true)), choices([t("no_line"), set("no_line")], [t("a_line"), set("line")])];
  }
  const date = el("input", { type: "date", max: today(), id: "typed" });
  const send = (event) => {
    event.preventDefault();
    if (date.value) answer({ passbook_date: date.value });
  };
  return [
    choices([t("today"), () => answer({ passbook_date: today() })], [t("date_unknown"), () => answer({ date_unknown: true })]),
    el("form", { class: "typed", on: { submit: send } }, el("label", { for: "typed" }, t("other_date")), date, el("button", { class: "second" }, t("save"))),
  ];
}
