// Ask anything, by voice or by typing. The conversation lasts until the app is closed.
import { el } from "../../js/dom.js";
import { answerTo, canBuy } from "../answers.js";
import { FACTS } from "../facts.js";
import { button, composer, link, reader, tell as announce } from "../parts.js";
import { makePlan } from "../plan.js";
import * as server from "../server.js";
import { cardValues } from "../steps.js";
import { book, today } from "../store.js";
import { amountIn, lang, rupees, shortDate, t } from "../words.js";
import { calm, nameOf } from "../sort.js";

const talk = [];
let waitingForPrice = null;
let current = null;

/** What the round button in the bar does while this screen is open. */
export const talkNow = () => current?.start();

export function forgetTalk() {
  talk.length = 0;
  waitingForPrice = null;
}

const TRY = ["next", "afford", "idea", "tax", "spending"];

export function ask({ go }) {
  const thread = el("div", { class: "thread", "aria-live": "polite" });
  const mic = composer({ hint: t("ask.type"), said: question, pause: 1700, docked: true });
  const tries = el("div", { class: "tries" },
    el("p", { class: "quiet" }, t("ask.try")),
    TRY.map((key) => button(t(`ask.try.${key}`), () => mic.send(t(`ask.try.${key}`)), "chip")));

  async function question(words, spoken = null) {
    const answer = await find(words);
    const entry = { words, ...answer };
    talk.push(entry);
    const node = show(entry);
    thread.append(node);
    tries.hidden = true;
    node.scrollIntoView({ block: "start", behavior: "smooth" });
    announce(answer.lines.map((line) => line.text).join(" "));
    if (spoken && !answer.secret) node.querySelector(".read")?.play();
  }

  async function find(words) {
    if (waitingForPrice) {
      const thing = waitingForPrice;
      waitingForPrice = null;
      const typed = amountIn(words);
      const rupeesNamed = typed ?? (await server.tell(words, null)).amounts[0]?.rupees;
      const { me } = book();
      if (rupeesNamed) return canBuy({ ...thing, price: rupeesNamed }, me, makePlan(me, FACTS, today()));
    }
    const reply = await server.ask({ said: words, lang: lang(), today: today(), statement: Boolean(book().statement), facts: cardValues() });
    if (reply.kind === "repeat" && talk.length) {
      const { words: _, ...again } = talk.at(-1);
      return again;
    }
    const answer = answerTo(reply);
    waitingForPrice = answer.price ?? null;
    return answer;
  }

  function show({ words, lines, links = [], rows, secret }) {
    const texts = lines.map((line) => el("p", {}, line.text));
    const read = reader(lines, (i) => texts.forEach((node, n) => node.classList.toggle("reading", n === i)));
    return el("article", { class: "answer" },
      el("p", { class: "asked" }, words),
      texts,
      el("div", { class: "answer-links" },
        rows?.length > 1 && el("details", { class: "how" }, el("summary", {}, t("spend.show_rows")), list(rows)),
        secret ? aloud(read) : read,
        links.filter(Boolean).map(({ label, go: where, ready }) => link(ready ? label : t(label), () => go(where)))));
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

/** Sentences from the bank statement are read aloud only after a yes. */
function aloud(read) {
  const ask = read.cloneNode(true);
  ask.addEventListener("click", () => {
    const yes = button(t("spend.aloud.yes"), () => { box.replaceWith(read); read.play(); }, "chip strong");
    const box = el("div", { class: "consent" }, el("p", {}, t("spend.aloud")), yes);
    ask.replaceWith(box);
  });
  return ask;
}

export const list = (rows) =>
  el("ul", { class: "payments" }, rows.map((row) =>
    el("li", {}, el("span", { class: "quiet" }, shortDate(row.date)), el("span", {}, calm(nameOf(row))), el("span", { class: `pen ${row.in ? "came" : ""}` }, (row.in ? "+" : "") + rupees(row.out || row.in)))));
