// Money words, explained. The same text for every reader.
import { el } from "../../js/dom.js";
import { CHECKED, FACTS } from "../facts.js";
import { table } from "../grow.js";
import { button, inline, link, pen, reader } from "../parts.js";
import { line } from "../say.js";
import { cardValues } from "../steps.js";
import { dateName, number, t } from "../words.js";

const GROUPS = {
  keep: ["safety_money", "savings_account", "fixed_deposit", "recurring_deposit", "price_rise", "deposit_insurance"],
  borrow: ["credit_card", "loans", "credit_score"],
  protect: ["health_cover", "term_cover", "mixed_policies"],
  tax: ["filing", "regimes", "form16"],
  grow: ["epf", "ppf", "nps", "mutual_funds", "sip", "shares", "gold", "adviser"],
};
const CARDS = Object.values(GROUPS).flat();

function card(name) {
  const lines = [line(`card.${name}.title`), line(`card.${name}.text`, cardValues(), { open: true })];
  const text = el("p", {}, lines[1].text);
  return el("article", {}, el("h1", {}, lines[0].text), text, reader(lines, (i) => text.classList.toggle("reading", i === 1)));
}

const WHEN = {
  any: ["savings_account", "safety_money"],
  soon: ["fixed_deposit", "recurring_deposit"],
  later: ["ppf", "mutual_funds", "sip", "shares", "gold"],
  old: ["epf", "nps"],
};
const YEARS = [5, 10, 20];

/** What kind of job can money have? It depends on when it is needed, and is the same for every reader. */
function when(go) {
  const lines = [line("when.title"), ...Object.keys(WHEN).flatMap((name) => [line(`when.${name}.title`), line(`when.${name}.text`)])];
  const nodes = [];
  const say = (text, tag) => {
    const node = el(tag, {}, text.text);
    nodes.push(node);
    return node;
  };
  const [title, ...rest] = lines;
  const heading = say(title, "h1");
  const parts = Object.entries(WHEN).map(([, cards], i) => el("section", {}, say(rest[i * 2], "h2"), say(rest[i * 2 + 1], "p"),
    el("p", { class: "see" }, cards.map((name) => inline(t(`card.${name}.title`), () => go(`words/${name}`))))));
  return el("article", {}, heading, el("p", { class: "quiet" }, t("when.why")),
    reader(lines, (i) => nodes.forEach((node, n) => node.classList.toggle("reading", n === i))), parts, growth());
}

function growth() {
  const bars = el("div", { class: "bars tight" });
  const chips = YEARS.map((years) => button(t("when.years", { n: years }), () => show(years), "chip"));
  function show(years) {
    chips.forEach((chip, i) => chip.classList.toggle("strong", YEARS[i] === years));
    const rows = table(FACTS, years);
    const most = Math.max(...rows.map((row) => row.amount));
    bars.replaceChildren(...rows.map(({ id, rate, amount }) => el("div", { class: "bar" }, el("p", {},
      el("span", { class: "fill", style: { width: `${(amount / most) * 100}%` } }), el("span", {}, t(`when.line.${id}`, { rate })), pen(number(amount))))));
  }
  show(10);
  return el("section", {}, el("h2", {}, t("when.grow")), el("div", { class: "chips" }, chips), el("div", { class: "space" }, bars), el("p", { class: "quiet small" }, t("when.grow.note")));
}

export function library({ go, detail }) {
  if (detail === "when") return el("section", { class: "page words" }, when(go), link(t("library.title"), () => go("words")));
  const one = CARDS.includes(detail) && detail;
  const groups = Object.entries(GROUPS).map(([group, names]) =>
    el("section", {}, el("h2", {}, t(`library.group.${group}`)), names.filter((name) => name !== one).map((name) => link(t(`card.${name}.title`), () => go(`words/${name}`)))));
  return el("section", { class: "page words" },
    one ? card(one) : el("h1", {}, t("library.title")),
    el("p", { class: "quiet small" }, t("library.same"), " ", t("library.checked", { date: dateName(CHECKED) })),
    link(t("when.title"), () => go("words/when")),
    groups);
}
