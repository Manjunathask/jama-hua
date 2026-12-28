// Adding papers, reading them, and the examples for people who have none with them.
import * as api from "./api.js";
import { el, icon } from "./dom.js";
import { amount, lang, monthName, t } from "./i18n.js";
import { picturesFrom } from "./pictures.js";

const MOST = { payslip: 6, passbook: 1 };
const messageFor = (problem) => t(`error_${problem.code ?? "upstream"}`);

function whatWasRead({ kind, reading }) {
  if (kind === "payslip") {
    const { wage_month: month, pf_cut: cut } = reading;
    if (month.value === null || cut.value === null) return t("read_payslip_part");
    return t("read_payslip", { month: monthName(month.value, { month: "long", year: "numeric" }), amount: amount(cut.value) });
  }
  const deposits = reading.rows.filter((r) => r.kind === "contribution");
  const months = deposits.map((r) => r.wage_month.value).filter(Boolean).sort();
  if (!months.length) return t("read_passbook_none");
  return t("read_passbook", { count: deposits.length, month: monthName(months.at(-1)) });
}

function askPassword() {
  return new Promise((done) => {
    const input = el("input", { type: "password", autocomplete: "off", id: "pdf-password" });
    const dialog = el("dialog", { class: "small" },
      el("form", { method: "dialog" }, el("label", { for: "pdf-password" }, t("pdf_password")), input, el("button", { class: "first" }, t("open_pdf"))));
    dialog.addEventListener("close", () => {
      dialog.remove();
      done(input.value);
    });
    document.body.append(dialog);
    dialog.showModal();
  });
}

export function papersScreen(state, { check, example, restart }) {
  const root = el("section", { class: "papers" });
  const all = () => [...state.payslips, ...(state.passbook ? [state.passbook] : [])];

  function remove(paper) {
    state.payslips = state.payslips.filter((p) => p !== paper);
    if (state.passbook === paper) state.passbook = null;
    state.answers = {};
    draw();
  }

  async function add(kind, files) {
    for (const file of files) {
      const paper = { kind, pictures: [], status: "waiting", reading: null, error: null };
      if (kind === "passbook") {
        if (state.passbook?.pictures.length && !file.type.includes("pdf") && state.passbook.pictures.length < 3) {
          await extend(state.passbook, file);
          continue;
        }
        state.passbook = paper;
      } else if (state.payslips.length < MOST.payslip) state.payslips.push(paper);
      else break;
      state.answers = {};
      await extend(paper, file);
    }
  }

  async function extend(paper, file) {
    try {
      paper.pictures.push(...(await picturesFrom(file, { kind: paper.kind, askPassword })));
      Object.assign(paper, { status: "waiting", reading: null, error: null });
    } catch (problem) {
      Object.assign(paper, { status: "failed", error: messageFor(problem) });
    }
    draw();
  }

  async function read(paper) {
    Object.assign(paper, { status: "reading", error: null });
    draw();
    try {
      paper.reading = await api.readPaper(paper.kind, paper.pictures, lang());
      paper.status = "ready";
    } catch (problem) {
      Object.assign(paper, { status: "failed", error: messageFor(problem) });
    }
    draw();
  }

  function item(paper) {
    const status = { waiting: "", reading: t("reading"), ready: paper.reading && whatWasRead(paper), failed: paper.error }[paper.status];
    return el("li", { class: `paper ${paper.status}` },
      el("span", { class: "thumb" }, paper.pictures.slice(0, 1).map((p) => el("img", { src: p.url, alt: "" }))),
      el("span", { class: "status", "aria-live": "polite" }, status,
        paper.status === "failed" && paper.pictures.length > 0 && el("button", { class: "link", type: "button", on: { click: () => read(paper) } }, t("try_again"))),
      paper.status !== "reading" && el("button", { class: "round", type: "button", "aria-label": t("remove"), on: { click: () => remove(paper) } }, icon("close")));
  }

  function slip(kind, papers) {
    const input = el("input", { type: "file", accept: "image/*,application/pdf", multiple: true, id: `add-${kind}`, class: "file" });
    input.addEventListener("change", () => add(kind, [...input.files]));
    const full = papers.length >= MOST[kind] && !(kind === "passbook" && papers[0].pictures.length < 3 && papers[0].status === "waiting");
    const box = el("div", { class: "slip" },
      el("h2", {}, t(kind === "payslip" ? "payslips" : "passbook")),
      el("p", { class: "hint" }, t(kind === "payslip" ? "payslips_hint" : "passbook_hint")),
      el("ul", {}, papers.map(item)),
      !full && [input, el("label", { for: `add-${kind}`, class: "add" }, icon("camera"), t(papers.length ? "add_more" : "add_photo"))]);
    box.addEventListener("dragover", (event) => event.preventDefault());
    box.addEventListener("drop", (event) => {
      event.preventDefault();
      add(kind, [...event.dataTransfer.files]);
    });
    return box;
  }

  function button() {
    const papers = all();
    const both = state.payslips.length > 0 && state.passbook;
    if (!both) return el("p", { class: "hint" }, t("need_both"));
    if (papers.some((p) => p.status === "reading")) return el("button", { class: "first", disabled: true }, t("reading"));
    if (papers.some((p) => p.status === "waiting"))
      return el("button", { class: "first", type: "button", on: { click: () => papers.filter((p) => p.status === "waiting").forEach(read) } }, t("read_papers"));
    if (papers.some((p) => p.status === "failed")) return null;
    return el("button", { class: "first", type: "button", on: { click: check } }, t("check"));
  }

  function draw() {
    const own = state.live
      ? [
          el("div", { class: "slips" }, slip("payslip", state.payslips), slip("passbook", state.passbook ? [state.passbook] : [])),
          el("p", { class: "privacy" }, t("privacy")),
          el("div", { class: "go" }, button()),
          el("details", { class: "help" }, el("summary", {}, t("passbook_help")),
            ["passbook_help_1", "passbook_help_2", "passbook_help_3"].map((key) => el("p", {}, t(key)))),
        ]
      : [el("p", { class: "privacy" }, t("live_off"))];
    const examples = el("div", { class: "examples" },
      el("h2", {}, t("examples_title")),
      el("ul", {}, state.examples.map((entry) =>
        el("li", {}, el("button", { type: "button", on: { click: () => example(entry) } },
          el("b", {}, t(`sample_${entry.id}`)), el("span", {}, t(`sample_${entry.id}_line`)), el("small", {}, t("made_up")), icon("next"))))));
    root.replaceChildren(el("h1", {}, t("papers_title")), ...own, examples);
  }

  draw();
  return root;
}
