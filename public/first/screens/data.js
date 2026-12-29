// What the notebook holds, what leaves the phone, and how to tear it all out.
import { el } from "../../js/dom.js";
import { forgetPassword } from "../attach.js";
import { button, link, saveFile, stuck, tell as announce } from "../parts.js";
import { forget } from "../say.js";
import { book, copy, put, restore, tearOut } from "../store.js";
import { LANGUAGES, lang, t, useLanguage } from "../words.js";
import { forgetTalk } from "./ask.js";

const CODE = "https://github.com/Manjunathask/jama-hua";

export function data({ go, redraw }) {
  const { name, me, goals, tax, statement, learnt, papers, history } = book();
  const holds = [
    name && t("data.name"),
    Object.values(me).some((value) => value != null) && t("data.numbers"),
    history.length > 0 && t("data.history"),
    goals.length > 0 && t("data.goals"),
    Object.keys(tax).length > 0 && t("data.tax"),
    papers.payslips.length + papers.forms.length > 0 && t("data.papers"),
    statement && t("data.statement", { rows: statement.rows.length }),
    Object.keys(learnt).length > 0 && t("data.learnt"),
  ].filter(Boolean);

  const clear = button(t("data.clear"), () => {
    const box = stuck(el("div", { class: "note" }, el("p", { class: "ask" }, t("data.clear.sure")),
      el("div", { class: "chips" }, button(t("data.clear.yes"), tear, "chip danger"), button(t("data.clear.no"), () => box.replaceWith(clear), "chip"))));
    clear.replaceWith(box);
  }, "danger");

  async function tear() {
    forgetTalk();
    forgetPassword();
    tearOut();
    await forget();
    document.querySelector(".page").classList.add("torn");
    announce(t("data.cleared"));
    setTimeout(() => go("cover"), 750);
  }

  const file = el("input", { type: "file", id: "copy", accept: "application/json,.json", class: "sr" });
  const failed = el("p", { class: "problem", role: "status", hidden: true }, t("data.copy_failed"));
  file.addEventListener("change", async () => {
    const taken = file.files[0]?.size < 5_000_000 && restore(await file.files[0].text());
    failed.hidden = Boolean(taken);
    file.value = "";
    if (!taken) return;
    await useLanguage(book().lang ?? lang());
    go("page");
  });

  return el("section", { class: "page" },
    el("h1", {}, t("data.title")),
    el("h2", {}, t("data.here")),
    holds.length ? el("ul", { class: "dots" }, holds.map((text) => el("li", {}, text))) : el("p", {}, t("data.none")),
    el("p", {}, t("data.where")),
    el("h2", {}, t("data.goes")),
    el("ul", { class: "dots" }, ["voice", "payslip", "count", "never"].map((key) => el("li", { class: key === "never" ? "strong" : null }, t(`data.goes.${key}`)))),
    el("div", { class: "space" }, clear),
    el("h2", {}, t("data.move")),
    el("p", {}, t("data.move.why")),
    el("div", { class: "chips" }, button(t("data.save_copy"), () => saveFile("first-salary.json", "application/json", copy()), "chip"),
      el("label", { class: "button chip", for: "copy", tabindex: 0 }, t("data.open_copy")), file),
    failed,
    el("h2", {}, t("data.language")),
    el("div", { class: "chips" }, LANGUAGES.map(({ code, name }) =>
      button(name, async () => { await useLanguage(code); put({ lang: code }); redraw(); }, `chip ${code === lang() ? "strong" : ""}`))),
    el("h2", {}, t("data.about")),
    el("p", {}, t("data.about.text")),
    link(t("data.code"), () => window.open(CODE, "_blank", "noopener")));
}
