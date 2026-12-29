// Ask anything, by voice or by typing. The conversation lasts until the app is closed.
import { el } from "../../js/dom.js";
import { answerTo, canBuy } from "../answers.js";
import { FACTS } from "../facts.js";
import { answered, doubtful, news } from "../heard.js";
import { button, composer, link, question as note, reader, row, tell as announce } from "../parts.js";
import { makePlan } from "../plan.js";
import { line } from "../say.js";
import * as server from "../server.js";
import { calm, nameOf } from "../sort.js";
import { book, put, putMe, today } from "../store.js";
import { LANGUAGES, amountIn, inLanguage, lang, rupees, shortDate, t } from "../words.js";

const talk = [];
let waitingForPrice = null;
let current = null;
// Counts up when the talk is cleared, so that a late answer can't bring it back.
let epoch = 0;

/** What the round button in the bar does while this screen is open. */
export const talkNow = () => current?.start();

export function forgetTalk() {
  talk.length = 0;
  waitingForPrice = null;
  epoch++;
}

const TRY = ["next", "afford", "idea", "tax", "spending", "update"];

const wishOf = (wish) => {
  const { me } = book();
  return canBuy(wish, me, makePlan(me, FACTS, today()));
};

export function ask({ go }) {
  const thread = el("div", { class: "thread", "aria-live": "polite" });
  const mic = composer({ hint: t("ask.type"), said: question, pause: 1700, docked: true });
  const tries = el("div", { class: "tries" },
    el("p", { class: "quiet" }, t("ask.try")),
    TRY.map((key) => button(t(`ask.try.${key}`), () => mic.send(t(`ask.try.${key}`)), "chip")));

  /** Answers in the language that was spoken, if it is one of ours. */
  async function question(words, spoken = null) {
    const mine = epoch;
    const tongue = LANGUAGES.some(({ code }) => code === spoken) ? spoken : lang();
    const reply = await understand(words, tongue);
    const entry = await inLanguage(tongue, () => ({ words, ...reply() }));
    if (mine !== epoch) return;
    add(entry, spoken);
  }

  function add(entry, spoken) {
    talk.push(entry);
    const node = show(entry);
    thread.append(node);
    tries.hidden = true;
    node.scrollIntoView({ block: "start", behavior: "smooth" });
    announce(entry.lines.map((line) => line.text).join(" "));
    if (spoken) node.querySelector(".reader").play();
  }

  /** Gives back a function that writes the answer, once the language is set. */
  async function understand(words, tongue) {
    if (waitingForPrice) {
      const wish = waitingForPrice;
      waitingForPrice = null;
      const price = amountIn(words) ?? (await server.tell(words, null)).amounts[0]?.rupees;
      if (price) return () => wishOf({ ...wish, price });
    }
    const reply = await server.ask({ said: words, lang: tongue, today: today(), statement: Boolean(book().statement) });
    if (reply.kind === "update") {
      const told = await server.tell(words, null);
      const { change, ask: key } = news(told, book().me);
      const found = Object.keys(change).length > 0 || key;
      return () => (found ? { lines: [line(key ? "answer.update_total" : "answer.update")], change, ask: key, doubts: [...doubtful(told)] } : { lines: [line("tell.none")] });
    }
    if (reply.kind === "repeat" && talk.length) return () => ({ ...talk.at(-1), words });
    return () => {
      const answer = answerTo(reply);
      waitingForPrice = answer.price ?? null;
      return answer;
    };
  }

  function show(entry) {
    const { words, lines, links = [], rows, secret, ask: key, wish, change, doubts = [] } = entry;
    const texts = lines.map((line) => el("p", {}, line.text));
    const mark = (i) => texts.forEach((node, n) => node.classList.toggle("reading", n === i));
    const read = secret ? reader(lines, mark, "statement") : reader(lines, mark);
    const instead = (next) => {
      talk.splice(talk.indexOf(entry), 1);
      node.remove();
      add({ words, ...next }, null);
    };
    const written = { lines: [line("answer.updated")], links: [{ label: "ask.see_page", go: "page" }] };
    // Before a yes, the one thing that could change it is asked right here.
    const missing = key && note(key, (value) => {
      putMe({ ...change, ...answered(key, value) });
      instead(wish ? wishOf(wish) : written);
    }, { value: change ? book().me[key] : null });
    // News is written down only after a look at before and after.
    const amounts = Object.entries(change ?? {}).filter(([, value]) => typeof value === "number");
    const answers = Object.entries(change ?? {}).filter(([, value]) => typeof value === "string");
    const changes = change && el("div", {},
      amounts.length > 0 && el("dl", { class: "sums tight" }, amounts.map(([name, value]) =>
        row(t(`line.${name}`), value, {
          look: doubts.includes(name) ? "doubt" : "",
          note: doubts.includes(name) ? t("tell.unsure") : book().me[name] != null && t("spend.use.was", { amount: rupees(book().me[name]) }),
        }))),
      answers.map(([name, value]) => el("p", {}, `${t(`note.${name}`)} `, el("b", {}, t(`note.${name}.${value}`)))),
      !key && button(t("note.save"), () => { putMe(change); instead(written); }));
    const node = el("article", { class: "answer" },
      el("p", { class: "asked" }, words),
      texts,
      changes, missing,
      el("div", { class: "answer-links" },
        rows?.length > 1 && el("details", { class: "how" }, el("summary", {}, t("spend.show_rows")), list(rows)),
        read,
        links.filter(Boolean).map(({ label, go: where, ready, goal }) => link(ready ? label : t(label), () => {
          if (goal) put({ goals: [...book().goals, goal] });
          go(goal ? "goals" : where);
        }))));
    return node;
  }

  thread.append(...talk.map(show));
  const waiting = sessionStorage.getItem("ask");
  if (waiting) {
    sessionStorage.removeItem("ask");
    setTimeout(() => mic.send(waiting));
  }
  tries.hidden = talk.length > 0;
  current = mic;
  return el("section", { class: "page asking" }, el("h1", {}, t("ask.title")), el("p", { class: "quiet" }, t("ask.hint")), thread, tries, mic);
}

export const list = (rows) =>
  el("ul", { class: "payments" }, rows.map((row) =>
    el("li", {}, el("span", { class: "quiet" }, shortDate(row.date)), el("span", {}, calm(nameOf(row))), el("span", { class: `pen ${row.in ? "came" : ""}` }, (row.in ? "+" : "") + rupees(row.out || row.in)))));
