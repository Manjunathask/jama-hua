// Money words, explained. The same text for every reader.
import { el } from "../../js/dom.js";
import { CHECKED } from "../facts.js";
import { link, reader } from "../parts.js";
import { line } from "../say.js";
import { cardValues } from "../steps.js";
import { dateName, t } from "../words.js";

const GROUPS = {
  keep: ["safety_money", "savings_account", "fixed_deposit", "recurring_deposit", "price_rise", "deposit_insurance"],
  borrow: ["credit_card", "loans", "credit_score"],
  protect: ["health_cover", "term_cover", "mixed_policies"],
  tax: ["filing", "regimes", "form16"],
  grow: ["epf", "ppf", "nps", "mutual_funds", "sip", "shares", "gold", "adviser"],
};
const CARDS = Object.values(GROUPS).flat();

function card(name) {
  const lines = [line(`card.${name}.title`), line(`card.${name}.text`, cardValues())];
  const text = el("p", {}, lines[1].text);
  return el("article", {}, el("h1", {}, lines[0].text), text, reader(lines, (i) => text.classList.toggle("reading", i === 1)));
}

export function library({ go, detail }) {
  const one = CARDS.includes(detail) && detail;
  const groups = Object.entries(GROUPS).map(([group, names]) =>
    el("section", {}, el("h2", {}, t(`library.group.${group}`)), names.filter((name) => name !== one).map((name) => link(t(`card.${name}.title`), () => go(`words/${name}`)))));
  return el("section", { class: "page words" },
    one ? card(one) : el("h1", {}, t("library.title")),
    el("p", { class: "quiet small" }, t("library.same"), " ", t("library.checked", { date: dateName(CHECKED) })),
    groups);
}
