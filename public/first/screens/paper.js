// "Start from a paper": a bank statement, read on the phone, or a payslip, read by Sarvam.
import { el, icon } from "../../js/dom.js";
import { picturesFrom } from "../../js/pictures.js";
import { button, link, problem, row, stuck } from "../parts.js";
import * as server from "../server.js";
import { put, putMe } from "../store.js";
import { t } from "../words.js";

export function paper({ go, redraw, detail }) {
  if (detail === "payslip") return payslip(go, redraw);
  const option = (name, kind, click) => el("button", { type: "button", class: "option", on: { click } }, icon(name),
    el("span", {}, el("b", {}, t(`paper.${kind}`)), el("small", {}, t(`paper.${kind}.why`))));
  return el("section", { class: "page" }, el("h1", {}, t("paper.title")),
    el("div", { class: "options" },
      option("page", "statement", () => go("spending")),
      option("paper", "payslip", () => go("paper/payslip"))),
    link(t("start.talk"), () => go("tell")));
}

function payslip(go) {
  const file = el("input", { type: "file", accept: "image/*,application/pdf", class: "sr", id: "payslip" });
  const place = el("div", { role: "status" });
  file.addEventListener("change", async () => {
    if (!file.files[0]) return;
    place.replaceChildren(el("p", { class: "pen" }, t("slip.reading")));
    try {
      const [picture] = await picturesFrom(file.files[0], { kind: "payslip", askPassword: async () => password() });
      const slip = await server.payslip(picture.blob);
      URL.revokeObjectURL(picture.url);
      place.replaceChildren(...explain(slip, go));
    } catch (error) {
      place.replaceChildren(el("p", { class: "problem" }, error.code === "could_not_read" ? t("slip.failed") : problem(error)), link(t("start.talk"), () => go("tell")));
    }
    file.value = "";
  });

  const password = () => new Promise((done) => {
    const input = el("input", { type: "password", autocomplete: "off", class: "text", "aria-label": t("spend.password") });
    place.replaceChildren(stuck(el("div", { class: "note" }, el("p", { class: "ask" }, t("spend.password")), input, button(t("spend.password.open"), () => input.value && done(input.value), "chip strong"))));
    input.focus();
  });

  return el("section", { class: "page" }, el("h1", {}, t("slip.title")), el("p", {}, t("slip.why")),
    el("p", { class: "quiet" }, t("slip.consent")),
    el("label", { class: "button main", for: "payslip", tabindex: 0 }, t("slip.open")), file, place,
    link(t("start.talk"), () => go("tell")));
}

function explain(slip, go) {
  if (slip.net == null && slip.gross == null) return [el("p", { class: "problem" }, t("slip.failed"))];
  const minus = (key, amount) => amount > 0 && row(t(`slip.${key}`), -amount, { look: "write" });
  const use = button(t("slip.use"), () => {
    if (slip.net != null) putMe({ comes_in: slip.net });
    if (slip.gross != null) put({ slip: { gross: slip.gross, tds: slip.tds, month: slip.month } });
    go("tell/next");
  });
  return [
    el("dl", { class: "sums" }, row(t("slip.gross"), slip.gross, { look: "write" }), minus("pf", slip.pf), minus("tds", slip.tds), minus("other", slip.other), row(t("slip.net"), slip.net, { look: "total write" })),
    el("p", { class: slip.fits ? "pen" : "problem" }, t(slip.fits ? "slip.fits" : "slip.not_fits")),
    slip.net != null && use,
  ];
}
