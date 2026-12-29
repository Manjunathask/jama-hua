// "Start from a paper": a bank statement, or a payslip.
import { el, icon } from "../../js/dom.js";
import { attach } from "../attach.js";
import { button, fill, link, row } from "../parts.js";
import { addPapers, putMe } from "../store.js";
import { t } from "../words.js";

export function paper({ go, detail }) {
  if (detail === "payslip") return payslip(go);
  const option = (name, kind, click) => el("button", { type: "button", class: "option", on: { click } }, icon(name),
    el("span", {}, el("b", {}, t(`paper.${kind}`)), el("small", {}, t(`paper.${kind}.why`))));
  return el("section", { class: "page" }, el("h1", {}, t("paper.title")),
    el("div", { class: "options" },
      option("page", "statement", () => go("spending")),
      option("paper", "payslip", () => go("paper/payslip"))),
    link(t("start.talk"), () => go("tell")));
}

function payslip(go) {
  const place = el("div", { role: "status" });
  const add = attach({
    title: t("slip.open"), why: t("tax.papers.why"),
    done(read) {
      addPapers(read);
      const slips = read.filter((one) => one.payslip).map((one) => one.payslip);
      if (slips.length) fill(place, explain(slips, go));
      else go("tax");
    },
  });
  return el("section", { class: "page" }, el("h1", {}, t("slip.title")), el("p", {}, t("slip.why")),
    el("div", { class: "space" }, add), place, link(t("start.talk"), () => go("tell")));
}

/** Where the pay goes before it arrives. With several payslips, the middle one: a bonus month is not usual. */
function explain(slips, go) {
  const sorted = [...slips].sort((a, b) => a.net - b.net);
  const { gross, pf, tds, cuts, net } = sorted[Math.floor((sorted.length - 1) / 2)];
  const minus = (key, amount) => amount > 0 && row(t(`slip.${key}`), -amount, { look: "write" });
  return [
    el("dl", { class: "sums" }, row(t("slip.gross"), gross, { look: "write" }), minus("pf", pf), minus("tds", tds), minus("other", cuts - (pf ?? 0) - (tds ?? 0)),
      row(t("slip.net"), net, { look: "total write" })),
    button(t("slip.use"), () => {
      putMe({ comes_in: net });
      go("tell/next");
    }),
  ];
}
