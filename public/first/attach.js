// Payslips and Form 16 from files. A PDF with text is read here, on the phone. A photo goes to
// Sarvam only after a yes of its own, and a Form 16 never goes anywhere.
import { el, icon } from "../js/dom.js";
import { picturesFrom } from "../js/pictures.js";
import { readPaper } from "./papers.js";
import { amountField, button, dropHere, fill, pen, problem, stuck } from "./parts.js";
import { pagesOf, prepare } from "./pdf.js";
import * as server from "./server.js";
import { edition } from "./store.js";
import { monthName, rupees, t } from "./words.js";

const MOST = 14;
// Papers of one employer often share a password. It is kept only while the app is open.
let lastPassword = null;
let count = 0;

export const forgetPassword = () => (lastPassword = null);

const isPdf = (file) => file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
const short = (name) => (name.length > 28 ? `${name.slice(0, 16)}…${name.slice(-9)}` : name);

class Skipped extends Error {}

/** Asks for the password of a file, right where the file is listed. */
const askPassword = (place, wrong) => new Promise((done, skip) => {
  const input = el("input", { type: "password", autocomplete: "off", class: "text", "aria-label": t("spend.password") });
  const form = el("form", { class: "note" }, el("p", { class: "ask" }, t(wrong ? "spend.password.wrong" : "spend.password")),
    el("p", { class: "small" }, t("attach.password.help")), input,
    el("div", { class: "chips" }, button(t("spend.password.open"), () => form.requestSubmit(), "chip strong"), button(t("attach.leave"), () => skip(new Skipped()), "chip")));
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (input.value) done(input.value);
  });
  fill(place, stuck(form));
  input.focus();
});

/** Tries the password that opened the last file, then asks. */
function passwords(place) {
  let untried = lastPassword;
  let typed = null;
  const next = async () => {
    if (untried) {
      const first = untried;
      untried = null;
      return first;
    }
    typed = await askPassword(place, typed !== null);
    return typed;
  };
  return { next, opened: () => typed && (lastPassword = typed) };
}

/** What a payslip says after Sarvam read it, in the shape of the contract. */
const slipOf = ({ month, gross, net, tds, pf, basic, hra }) => ({ month, gross, cuts: gross - net, net, tds, pf, prof_tax: null, basic, hra });

export function paperLine(paper) {
  if (paper.kind === "form16") {
    const { from, to, salary } = paper.form16;
    return t("attach.form16", { from: monthName(from), to: monthName(to), salary: rupees(salary) });
  }
  return t("attach.payslip", { month: monthName(paper.payslip.month), gross: rupees(paper.payslip.gross) });
}

/** A card to add papers. Calls `done(papers)` with everything that could be read. */
export function attach({ title, why, many = true, done }) {
  const id = `papers-${++count}`;
  const file = el("input", { type: "file", id, multiple: many, accept: "application/pdf,image/*", class: "sr" });
  const list = el("ul", { class: "papers", role: "status" });
  const card = el("label", { class: "option", for: id }, icon("paper"), el("span", {}, el("b", {}, title), el("small", {}, why)));
  const node = el("div", { class: "attach" }, file, card, list);

  async function readAll(files) {
    // One batch at a time, or a question about one file would be lost under the next.
    if (file.disabled) return;
    file.disabled = true;
    card.classList.add("busy");
    list.replaceChildren();
    const mine = edition();
    const read = [];
    for (const one of files.slice(0, many ? MOST : 1)) {
      const place = el("li", {});
      list.append(place);
      const paper = await readOne(one, place).catch((error) => {
        if (error instanceof Skipped) place.remove();
        else fill(place, el("p", { class: "problem" }, error.code === "file" ? t("spend.fail.file") : problem(error)));
        return null;
      });
      if (paper) read.push(paper);
    }
    file.disabled = false;
    card.classList.remove("busy");
    // Whoever left the screen or emptied the notebook meanwhile doesn't want these any more.
    if (read.length && node.isConnected && mine === edition()) done(read);
  }

  file.addEventListener("focus", () => prepare().catch(() => {}));
  file.addEventListener("change", () => {
    const files = [...file.files];
    file.value = "";
    readAll(files);
  });
  return dropHere(node, readAll);
}

async function readOne(file, place) {
  const name = short(file.name);
  fill(place, el("p", { class: "quiet" }, t("attach.reading", { name })));
  if (!isPdf(file)) return offer(file, place, "attach.photo", name);
  let paper;
  const password = passwords(place);
  try {
    const pages = await pagesOf(file, { password: password.next });
    password.opened();
    paper = readPaper(pages);
  } catch (error) {
    if (error.code !== "not_text") throw error;
    return offer(file, place, "attach.photo", name);
  }
  if (paper.ok) return tick(place, paper);
  if (paper.kind === "form16") fill(place, el("p", { class: "problem" }, t("attach.form16_failed")));
  else if (paper.kind === "other") fill(place, el("p", { class: "problem" }, t("attach.other", { name })));
  else return offer(file, place, "attach.unclear", name);
  return null;
}

function tick(place, paper) {
  fill(place, el("p", {}, pen("✓ "), paperLine(paper)));
  return paper;
}

/**
 * Asks before a paper leaves the phone. From a picture nobody can tell what it is, so the person says
 * that it is a payslip. A Form 16 is never sent.
 */
const offer = (file, place, reason, name) => new Promise((done, failed) => {
  const send = async () => {
    fill(place, el("p", { class: "quiet" }, t("slip.reading")));
    try {
      const [picture] = await picturesFrom(file, { kind: "payslip", askPassword: passwords(place).next });
      const slip = await server.payslip(picture.blob);
      URL.revokeObjectURL(picture.url);
      if (slip.fits && slip.month) return done(tick(place, { kind: "payslip", payslip: slipOf(slip) }));
      if (slip.gross != null || slip.net != null) return done(await compare(slip, place));
      fill(place, el("p", { class: "problem" }, t("slip.failed")));
      done(null);
    } catch (error) {
      failed(error);
    }
  };
  fill(place, stuck(el("div", { class: "consent" }, el("p", {}, t(reason, { name })),
    el("div", { class: "chips" }, button(t("attach.send"), send, "chip strong"), button(t("attach.skip"), () => failed(new Skipped()), "chip")))));
});

/** Three printed amounts did not prove each other, so the person compares them with the paper. */
const compare = (slip, place) => new Promise((done, skip) => {
  const now = new Date();
  const months = Array.from({ length: 24 }, (_, i) => new Date(Date.UTC(now.getFullYear(), now.getMonth() - i, 1)).toISOString().slice(0, 7));
  const month = el("select", { "aria-label": t("attach.month") }, el("option", { value: "" }, "–"),
    months.map((one) => el("option", { value: one, selected: one === slip.month }, monthName(one))));
  const fields = Object.fromEntries(["gross", "net", "tds"].map((key) => [key, amountField({ label: t(`slip.${key}`), value: slip[key] })]));
  const use = () => {
    // Month, gross and net are needed. A tax that is left empty stays unknown.
    const empty = !month.value ? month : ["gross", "net"].map((key) => fields[key]).find((field) => field.read() == null)?.querySelector("input");
    if (empty) return empty.focus();
    const [gross, net, tds] = ["gross", "net", "tds"].map((key) => fields[key].read());
    done(tick(place, { kind: "payslip", payslip: { ...slipOf({ ...slip, month: month.value, gross, net, tds }), ...(tds == null && { pf: null }) } }));
  };
  fill(place, stuck(el("div", { class: "note" }, el("p", { class: "ask" }, t("attach.check")),
    el("label", { class: "amount-field" }, el("span", {}, t("attach.month")), el("span", { class: "rupee" }, month)), Object.values(fields),
    el("div", { class: "chips" }, button(t("attach.right"), use, "chip strong"), button(t("attach.leave"), () => skip(new Skipped()), "chip")))));
});
