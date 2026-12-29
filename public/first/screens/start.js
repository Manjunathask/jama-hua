import { el, icon } from "../../js/dom.js";
import { ASHA } from "../example.js";
import { wayHome } from "../keep.js";
import { link } from "../parts.js";
import { book, borrow, hasPage } from "../store.js";
import { t } from "../words.js";

const option = (name, title, why, click) =>
  el("button", { type: "button", class: "option", on: { click } }, icon(name), el("span", {}, el("b", {}, title), el("small", {}, why)));

export function start({ go }) {
  const { name } = book();
  return el("section", { class: "page" },
    el("h1", {}, name ? t("start.hello_name", { name }) : t("start.hello")),
    el("p", {}, t("start.who")),
    el("p", { class: "quiet" }, t("start.ai")),
    !hasPage() && wayHome() === "apple" && el("p", { class: "strong" }, t("home.apple")),
    el("h2", {}, t("start.how")),
    el("div", { class: "options" },
      option("mic", t("start.talk"), t("start.talk_why"), () => go("tell")),
      option("paper", t("start.paper"), t("start.paper_why"), () => go("paper"))),
    hasPage()
      ? link(t("start.continue"), () => go("page"))
      : link(t("start.example"), () => { borrow(ASHA); go("page"); }));
}
