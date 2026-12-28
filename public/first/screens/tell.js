// "Just tell me": one spoken sentence becomes the first lines of the page.
import { el } from "../../js/dom.js";
import { FACTS } from "../facts.js";
import { answered, doubtful, fromTold } from "../heard.js";
import { button, composer, fill, link, question, row, tell as announce } from "../parts.js";
import { makePlan } from "../plan.js";
import * as server from "../server.js";
import { book, put, putMe, today } from "../store.js";
import { LANGUAGES, lang, number, rupees, t, useLanguage } from "../words.js";

const AMOUNTS = ["comes_in", "own_costs", "sent_home", "emi", "already_saving", "in_savings", "in_deposits", "invested", "card"];
const FIRST = ["comes_in", "own_costs", "in_savings", "card", "sent_home", "emi", "income", "weak_month"];

export function tell({ go, detail }) {
  const screen = el("section", { class: "page" });
  let heard = {};
  let doubts = new Set();
  let unused = [];
  const skipped = new Set();

  function listenFirst() {
    const problem = el("p", { class: "quiet", hidden: true }, t("tell.none"));
    const mic = composer({
      pause: 3200,
      async said(words, spoken) {
        const told = await server.tell(words, null);
        heard = fromTold(told);
        doubts = doubtful(told);
        unused = told.unused;
        if (Object.keys(heard).length) check(words, spoken);
        else problem.hidden = false;
      },
    });
    fill(screen,
      el("h1", {}, t("tell.ask")),
      el("p", { class: "example" }, el("small", {}, t("tell.like")), `“${t("tell.example")}”`),
      problem,
      mic,
      el("p", { class: "quiet small" }, t("tell.privacy")),
      link(t("tell.by_hand"), () => next()));
  }

  function check(words, spoken) {
    const other = LANGUAGES.find(({ code }) => code === spoken && code !== lang());
    const rows = AMOUNTS.filter((key) => heard[key] != null).map((key, i) => {
      const change = () => {
        const note = question(key, (amount) => { doubts.delete(key); heard = { ...heard, [key]: amount, ...(key === "own_costs" && { costs: null }) }; check(words, spoken); }, { value: heard[key] });
        line.after(note);
        note.querySelector("input")?.focus();
      };
      const line = row(t(`line.${key}`), heard[key], { edit: change, look: doubts.has(key) ? "write doubt" : "write", note: doubts.has(key) ? t("tell.unsure") : working(key) });
      line.style.setProperty("--at", i);
      return line;
    });
    announce(t("tell.right"));
    fill(screen,
      el("p", { class: "example" }, el("small", {}, t("tell.you_said")), `“${words}”`),
      el("h1", { class: "space-above" }, t("tell.right")),
      el("dl", { class: "sums" }, rows),
      heard.package && heard.comes_in == null ? el("p", {}, t("tell.package", { amount: rupees(heard.package) })) : null,
      unused.length > 0 && el("p", { class: "problem" }, t("tell.unused", { numbers: unused.map(number).join(", ") })),
      el("p", { class: "quiet small" }, t("tell.fix")),
      button(t("tell.yes"), () => { putMe(heard); next(); }),
      other && link(other.goOn, async () => { await useLanguage(other.code); put({ lang: other.code }); check(words); }),
      link(t("tell.again"), listenFirst));
    scrollTo(0, 0);
  }

  const working = (key) => key === "own_costs" && heard.costs?.length > 1 ? heard.costs.map((cost) => cost.what).join(" + ") : null;

  /** Asks for what the page can't do without, one thing at a time. */
  function next() {
    const open = makePlan(book().me, FACTS, today()).ask.filter((key) => FIRST.includes(key) && !skipped.has(key));
    const [missing] = open;
    if (!missing) return go("page");
    const known = AMOUNTS.filter((key) => book().me[key] != null);
    fill(screen,
      el("dl", { class: "sums" }, known.map((key) => row(t(`line.${key}`), book().me[key]))),
      el("p", { class: "quiet small" }, t(open.length === 1 ? "tell.last_one" : "tell.few_left", { n: open.length })),
      question(missing, (value) => { putMe(answered(missing, value)); next(); },
        { later: ["comes_in", "own_costs"].includes(missing) ? null : () => { skipped.add(missing); next(); } }));
    scrollTo(0, 0);
  }

  if (detail === "next") next();
  else listenFirst();
  return screen;
}
