import { el } from "../../js/dom.js";
import { wakeVoice } from "../../js/voice.js";
import { button } from "../parts.js";
import { book, put } from "../store.js";
import { LANGUAGES, lang, t, useLanguage } from "../words.js";

export function cover({ go, redraw }) {
  const name = el("input", { id: "name", autocomplete: "given-name", maxlength: 24, value: book().name });
  name.addEventListener("input", () => put({ name: name.value.trim() }));
  const languages = LANGUAGES.map(({ code, name: label }) =>
    el("button", {
      type: "button", lang: code, "aria-pressed": String(code === lang()),
      on: { click: async () => { await useLanguage(code); put({ lang: code }); redraw(); } },
    }, label));
  return el("section", { class: "cover" },
    el("div", { class: "label" },
      el("h1", { class: "brand" }, t("app.name")),
      el("label", { class: "field" }, el("span", {}, t("cover.name")), name),
      el("p", { class: "field" }, el("span", {}, t("cover.subject")), el("b", {}, t("cover.my_money"))),
      el("div", { class: "langs" }, languages)),
    button(t("cover.open"), () => { wakeVoice(); put({ lang: lang(), opened: true }); go("start"); }, "open"),
    el("p", { class: "promise" }, t("cover.promise")));
}
