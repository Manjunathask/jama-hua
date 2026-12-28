// Moves between the screens and holds the papers. Nothing here outlives the page,
// except the language and the mute choice.
import { printPage, sentences } from "./answer.js";
import * as api from "./api.js";
import { el, icon, stillness, wait } from "./dom.js";
import { lang, t, useLanguage } from "./i18n.js";
import { LANGUAGES, languageOf } from "./languages.js";
import { openLetter } from "./letter.js";
import { placesOf } from "./lines.js";
import { papersScreen } from "./papers.js";
import { openProof } from "./proof.js";
import { questionParts } from "./questions.js";
import { isMuted, setMuted, thud, wake } from "./sound.js";
import { stamp } from "./stamp.js";
import { allowLive, hush, listen, say, wakeVoice } from "./voice.js";

const screen = document.getElementById("screen");
const tools = document.getElementById("tools");
const fresh = () => ({ payslips: [], passbook: null, answers: {}, reply: null });
const state = { live: false, examples: [], ...fresh() };

document.addEventListener("pointerdown", () => { wake(); wakeVoice(); }, { once: true });
document.getElementById("home").addEventListener("click", () => start());

function show(...parts) {
  hush();
  document.querySelectorAll("dialog").forEach((d) => d.close());
  screen.replaceChildren(...parts.filter(Boolean));
  scrollTo(0, 0);
  screen.focus({ preventScroll: true });
}

function drawTools() {
  const sound = el("button", { class: "round", "aria-label": t(isMuted() ? "sound_off" : "sound_on") }, icon(isMuted() ? "muted" : "speaker"));
  sound.addEventListener("click", () => {
    setMuted(!isMuted());
    if (isMuted()) hush();
    drawTools();
  });
  const language = el("button", { class: "language", "aria-label": t("change_language"), on: { click: () => start() } }, languageOf(lang()).name);
  tools.replaceChildren(language, sound);
}

// --- 1. The question, in eleven languages -----------------------------------------

function start() {
  Object.assign(state, fresh());
  document.body.className = "asking";
  tools.replaceChildren();

  const tile = (language) => {
    const place = el("span", { class: "place" });
    const button = el("button", { class: "tile", type: "button", lang: language.code, style: { fontFamily: `"${language.font}", var(--type)` } },
      el("span", { class: "question" }, language.question), el("span", { class: "name" }, language.name), place);
    button.addEventListener("click", async () => {
      place.append(stamp(language.stamp));
      if (!stillness()) place.firstChild.classList.add("lands");
      wake();
      thud();
      localStorage.setItem("lang", language.code);
      await Promise.all([useLanguage(language.code), wait(stillness() ? 0 : 620)]);
      askForPapers();
    });
    return button;
  };

  show(el("section", { class: "ask-screen" },
    el("p", { class: "tagline" }, t("tagline")),
    el("div", { class: "tiles checked" }, LANGUAGES.filter((l) => l.checked).map(tile)),
    el("div", { class: "others" },
      el("p", { class: "hint" }, t("more_languages")),
      el("div", { class: "tiles" }, LANGUAGES.filter((l) => !l.checked).map(tile)))));
}

// --- 2. The papers -----------------------------------------------------------------

function askForPapers() {
  document.body.className = "";
  drawTools();
  show(papersScreen(state, { check, example }));
  say([{ lang: lang(), text: t("speak_papers") }]);
}

async function example(entry) {
  const { readings, payslips, passbook } = await api.sample(entry);
  Object.assign(state, fresh(), {
    payslips: readings.payslips.map((reading, i) => ({ kind: "payslip", status: "ready", reading, pictures: [payslips[i]] })),
    passbook: { kind: "passbook", status: "ready", reading: readings.passbook, pictures: passbook },
    madeUp: true,
  });
  check();
}

// --- 3. The answer -----------------------------------------------------------------

async function check() {
  try {
    state.reply = await api.check({
      payslips: state.payslips.map((p) => p.reading),
      passbook: state.passbook.reading,
      answers: { ...state.answers, passbook_id: state.passbook.reading.id },
      lang: lang(),
    });
  } catch (problem) {
    return show(el("section", { class: "answer" }, el("p", { class: "problem" }, t(`error_${problem.code ?? "upstream"}`)), otherPapers()));
  }
  return state.reply.result.verdict === "needs_answer" ? askQuestion() : answer();
}

const otherPapers = () => el("button", { class: "link", type: "button", on: { click: () => { Object.assign(state, fresh()); askForPapers(); } } }, t("new_papers"));

async function askQuestion() {
  const { result, lines } = state.reply;
  const parts = await questionParts(result.questions[0], state, state.answers, check);
  show(el("section", { class: "one-question" }, el("h1", {}, lines.map((l) => l.text).join(" ")), parts));
  say(lines);
}

async function answer() {
  const { result, lines, token } = state.reply;
  const { list, follow } = sentences(lines);
  const talk = el("div", { class: "talk" });
  const speakAgain = el("button", { class: "again", type: "button", on: { click: () => say(lines, follow) } }, icon("again"), t("hear_again"));
  const canWrite = ["missing", "short"].includes(result.verdict);
  const write = canWrite && el("button", { class: "first", type: "button", on: { click: () => openLetter(token, state.live) } }, icon("pen"), t("write_message"));
  const { bar, tapped } = asking(token, talk);
  const side = el("div", { class: "side" }, list, el("div", { class: "choices" }, speakAgain, write), tapped, talk, otherPapers());

  if (result.verdict === "cannot_tell") {
    show(el("section", { class: "answer stuck" }, side), bar);
    return say(lines, follow);
  }
  side.classList.add("later");
  const { page, finished } = await printPage(result, (month) => month.payslip_id && openProof(month, state));
  show(
    el("section", { class: "answer" },
      el("div", { class: "book" },
        el("div", { class: "head", "aria-hidden": "true" }, ["month", "cut_from_pay", "reached_passbook"].map((key) => el("span", {}, t(key)))),
        page,
        el("p", { class: "hint" }, state.madeUp && el("b", {}, t("made_up"), ". "), t("tap_a_month"))),
      side),
    bar);
  await finished;
  if (!side.isConnected) return;
  side.classList.remove("later");
  say(lines, follow);
  placesOf(state.passbook); // so that the proof opens at once
}

// --- Asking about it ------------------------------------------------------------------

function asking(token, talk) {
  const label = el("span", {}, t("ask_hint"));
  const button = el("button", { class: "mic", type: "button", "aria-label": t("ask") }, icon("mic"));
  let session = null;

  async function put(question) {
    label.textContent = t("thinking");
    button.disabled = true;
    try {
      const reply = await api.ask({ token, lang: lang(), ...question });
      const { list, follow } = sentences(reply.lines);
      talk.prepend(el("div", { class: "exchange" }, reply.heard && el("p", { class: "heard" }, t("you_asked", { question: reply.heard })), list));
      say(reply.lines, follow);
      if (reply.open_letter) openLetter(token, state.live);
      label.textContent = t("ask_hint");
    } catch (problem) {
      label.textContent = t(`error_${problem.code ?? "upstream"}`);
    }
    button.disabled = false;
  }

  button.addEventListener("click", async () => {
    if (session) return session.stop();
    try {
      session = await listen();
      button.classList.add("on");
      label.textContent = t("listening");
      const sound = await session.sound;
      await put({ sound });
    } catch (problem) {
      label.textContent = t(`error_${problem.code ?? "microphone"}`);
    }
    session = null;
    button.classList.remove("on");
  });

  const questions = [["what_now", "tap_what_now"], ["why_missing", "tap_why"], ["are_you_sure", "tap_sure"]];
  const tapped = el("div", { class: "tapped" },
    questions.map(([intent, key]) => el("button", { type: "button", on: { click: () => put({ intent }) } }, t(key))));
  return { tapped, bar: state.live ? el("div", { class: "ask-bar" }, button, label) : null };
}

// --- Begin ------------------------------------------------------------------------------

const [health, examples] = await Promise.all([
  api.health().catch(() => ({ live: false })),
  api.samples().catch(() => []),
  useLanguage(localStorage.getItem("lang") ?? "en-IN"),
]);
Object.assign(state, { live: health.live, examples });
allowLive(health.live);

// A link such as /?lang=kn-IN&example=savitha opens that example.
const link = new URLSearchParams(location.search);
const linked = examples.find((entry) => entry.id === link.get("example"));
if (linked) {
  await useLanguage(languageOf(link.get("lang")).code);
  drawTools();
  example(linked);
} else {
  start();
}
