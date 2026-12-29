// Pieces that several screens share.
import { el, icon } from "../js/dom.js";
import { listen, wakeVoice } from "../js/voice.js";
import { hush, say } from "./say.js";
import * as server from "./server.js";
import { allowReading, book, mayRead } from "./store.js";
import { amountIn, amountSaid, has, lang, number, t } from "./words.js";

const LONGEST = 28_000;
const LINE = 34;

export const tell = (text) => (document.getElementById("status").textContent = text);
export const problem = (error) => t(has(`error.${error?.code}`) ? `error.${error.code}` : "error.upstream");
export const button = (text, click, look = "main") => el("button", { type: "button", class: `button ${look}`, on: { click } }, text);
export const inline = (text, click) => el("button", { type: "button", class: "inline", on: { click } }, text);
export const link = (text, click) => el("button", { type: "button", class: "link", on: { click } }, text);
/** Like replaceChildren, but leaves out what is null or false. */
export const fill = (node, ...children) => node.replaceChildren(...children.flat(Infinity).filter((child) => child != null && child !== false));
export const pen = (text, look = "") => el("span", { class: `pen ${look}` }, text);

// Notes and buttons lie on top of the ruled page. What follows starts on a line again.
const keepOnLines = new ResizeObserver((entries) => {
  for (const { target } of entries) {
    const height = target.offsetHeight;
    target.style.marginBottom = `${(LINE - (height % LINE)) % LINE}px`;
  }
});
export function stuck(node) {
  keepOnLines.observe(node);
  return node;
}

/** One line of a sum: words on the left, the amount in pen on the right. */
export function row(label, value, { look = "", edit, note } = {}) {
  const amount = value == null ? el("span", { class: "missing" }, t("line.not_told")) : pen(number(value));
  const right = edit ? el("button", { type: "button", class: "amount", "aria-label": `${label}: ${t("page.edit")}`, on: { click: edit } }, amount) : amount;
  return el("div", { class: `row ${look}` }, el("dt", {}, label, note && el("small", {}, note)), el("dd", {}, right));
}

/** A field for rupees that takes "50,000", "50k" and "1.5 lakh", typed or spoken. */
export function amountField({ label, value, change, help, source, focus, done }) {
  const input = el("input", {
    inputmode: "decimal", autocomplete: "off", enterkeyhint: "done", maxlength: 14,
    "aria-label": label, value: value == null ? "" : number(value), placeholder: "0",
  });
  const mic = el("button", { type: "button", class: "field-mic", "aria-label": t("field.say") }, icon("mic"));
  const below = el("small", { class: "below", role: "status" });
  const read = () => {
    const amount = input.value.trim() === "" ? null : amountIn(input.value);
    input.classList.toggle("wrong", input.value.trim() !== "" && amount === null);
    return amount;
  };
  // Large numbers are easier to check in lakh, and it says where a filled-in one came from.
  const tellBelow = (from) => (below.textContent = [from, read() >= 100_000 && t("field.lakh", { n: Math.round(read() / 1000) / 100 })].filter(Boolean).join(" · "));
  const set = (amount) => {
    input.value = amount == null ? "" : number(amount);
    tellBelow();
    change?.(amount);
  };
  input.addEventListener("input", () => {
    // Commas come by themselves while the end is being typed.
    const plain = input.value.replace(/,/g, "");
    if (/^\d{4,}$/.test(plain) && input.selectionStart === input.value.length) input.value = number(Number(plain));
    tellBelow();
    change?.(read());
  });
  input.addEventListener("blur", () => read() !== null && (input.value = number(read())));
  input.addEventListener("keydown", (event) => event.key === "Enter" && (input.blur(), done?.(read())));
  mic.addEventListener("click", async (event) => {
    event.preventDefault();
    if (mic.dataset.state === "listening") return stopNow?.();
    if (mic.dataset.state) return;
    try {
      const heard = await listenOnce(1300, (state) => (mic.dataset.state = state));
      if (!heard) return;
      const amount = amountSaid(heard.said);
      if (amount === null) below.textContent = t("field.no_amount", { said: heard.said.slice(0, 60) });
      else set(amount);
    } catch (error) {
      below.textContent = problem(error);
    } finally {
      delete mic.dataset.state;
    }
  });
  if (focus) requestAnimationFrame(() => input.focus());
  tellBelow(source);
  const field = el("div", { class: "amount-field" }, el("label", {}, label, help && el("small", {}, help)), el("span", { class: "rupee" }, "₹", input, mic), below);
  field.querySelector("label").addEventListener("click", () => input.focus());
  field.read = read;
  return field;
}

/** Hands a file made on the phone to the phone. */
export function saveFile(name, type, content) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  el("a", { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Lets a file be dropped on a part of the page, for those at a computer. */
export function dropHere(node, files) {
  const over = (on) => (event) => { event.preventDefault(); node.classList.toggle("over", on); };
  node.addEventListener("dragover", over(true));
  node.addEventListener("dragleave", over(false));
  node.addEventListener("drop", (event) => { over(false)(event); if (event.dataTransfer.files.length) files([...event.dataTransfer.files]); });
  return node;
}

/** Shows how loud it is, and ends the recording after a silence that follows speech. */
function watch(microphone, { level, silent, pause }) {
  const context = new AudioContext();
  const meter = new AnalyserNode(context, { fftSize: 512 });
  context.createMediaStreamSource(microphone).connect(meter);
  const wave = new Float32Array(meter.fftSize);
  let spoken = 0;
  let quietSince = null;
  const timer = setInterval(() => {
    meter.getFloatTimeDomainData(wave);
    const loud = Math.sqrt(wave.reduce((sum, x) => sum + x * x, 0) / wave.length);
    level(Math.min(1, loud * 9));
    if (loud > 0.018) {
      spoken++;
      quietSince = null;
    } else if (spoken > 4) {
      quietSince ??= Date.now();
      if (Date.now() - quietSince > pause) silent();
    }
  }, 80);
  return () => {
    clearInterval(timer);
    context.close();
  };
}

let turn = 0;
let stopNow = null;

/** Listens once and gives back what was heard. Null if the screen was left meanwhile. */
async function listenOnce(pause, show) {
  const mine = ++turn;
  stopNow?.();
  show("opening");
  wakeVoice();
  hush();
  const opened = await listen(LONGEST);
  if (mine !== turn) {
    opened.stop();
    return null;
  }
  stopNow = opened.stop;
  show("listening");
  const unwatch = watch(opened.microphone, {
    level: (loud) => document.body.style.setProperty("--loud", loud.toFixed(2)),
    silent: opened.stop,
    pause,
  });
  const sound = await opened.sound;
  unwatch();
  if (mine !== turn) return null;
  stopNow = null;
  show("thinking");
  const heard = await server.hear(sound);
  return mine === turn ? heard : null;
}

/** Ends listening when the screen is left. What was recorded is thrown away, never sent. */
export function stopListening() {
  turn++;
  stopNow?.();
  stopNow = null;
  document.body.dataset.voice = "idle";
}

/**
 * Talk or type. Calls `said(text, language)` with the words, and the language if they
 * were spoken. A docked one has no microphone
 * of its own: the round button in the bar below starts it.
 */
export function composer({ said, hint, pause = 2600, docked = false }) {
  const idleText = t(docked ? "ask.talk" : "tell.talk");
  const label = el("span", { class: "mic-label" }, idleText);
  const mic = el("button", { type: "button", class: "mic", "aria-label": idleText }, icon("mic"));
  const field = el("input", { class: "type", placeholder: hint ?? t("tell.or_type"), "aria-label": hint ?? t("tell.or_type"), maxlength: 400, enterkeyhint: "send", autocomplete: "off" });
  const send = el("button", { class: "send", "aria-label": t("tell.or_type") }, icon("next"));
  const form = el("form", { class: "typing" }, field, send);
  const node = el("div", { class: docked ? "composer docked" : "composer" }, el("div", { class: "talking" }, !docked && mic, label), form);

  const show = (state, text) => {
    node.dataset.state = document.body.dataset.voice = state;
    label.textContent = text;
    mic.setAttribute("aria-label", text);
  };
  const idle = () => show("idle", idleText);

  async function pass(words, language) {
    show("thinking", t("tell.thinking"));
    try {
      await said(words, language);
      field.value = "";
      idle();
    } catch (error) {
      show("problem", problem(error));
    }
  }

  const LABELS = { opening: "tell.listening", listening: "tell.listening", thinking: "tell.thinking" };
  node.start = async () => {
    if (node.dataset.state === "listening") return stopNow?.();
    if (["opening", "thinking"].includes(node.dataset.state)) return;
    try {
      const heard = await listenOnce(pause, (state) => show(state, t(LABELS[state])));
      if (heard) await pass(heard.said, heard.lang ?? lang());
    } catch (error) {
      show("problem", problem(error));
    }
  };
  mic.addEventListener("click", node.start);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    wakeVoice();
    if (field.value.trim()) pass(field.value.trim(), null);
  });
  node.send = (words) => pass(words, null);
  idle();
  return node;
}

/**
 * A button that reads lines aloud and marks the one being read. Lines with someone's own
 * amounts are sent to be spoken only after a yes. `from` says where the amounts come from.
 */
export function reader(lines, mark = () => {}, from = book().me.source === "statement" ? "statement" : "me") {
  const node = el("button", { type: "button", class: "read", "aria-pressed": "false" });
  const place = el("div", { class: "reader" }, node);
  const list = () => (typeof lines === "function" ? lines() : lines);
  const allowed = () => mayRead(from) || !list().some((line) => line.personal);
  const set = (on) => {
    node.setAttribute("aria-pressed", on);
    node.replaceChildren(icon(on ? "stop" : "speaker"), el("span", {}, t(on ? "page.stop" : "page.read")));
  };
  async function play() {
    set(true);
    await say(list(), (i) => {
      mark(i);
      if (i < 0) set(false);
    });
  }
  function ask() {
    const box = el("div", { class: "consent" }, el("p", {}, t(from === "statement" ? "spend.aloud" : "aloud.ask")),
      el("div", { class: "chips" },
        button(t("aloud.yes"), () => { wakeVoice(); allowReading(from); place.replaceChildren(node); play(); }, "chip strong"),
        button(t("aloud.no"), () => place.replaceChildren(node), "chip")));
    place.replaceChildren(box);
  }
  /** Reads by itself, for someone who asked by voice. Asks first if that was never allowed. */
  place.play = () => (allowed() ? play() : ask());
  node.addEventListener("click", () => {
    wakeVoice();
    if (node.getAttribute("aria-pressed") === "true") {
      hush();
      mark(-1);
      set(false);
    } else place.play();
  });
  set(false);
  return place;
}

const CHOICES = { income: ["steady", "new", "uncertain"], depends: ["yes", "no"], cover: ["employer", "own", "both", "none"] };

/** A yellow note with one question. Calls `answer(value)`. */
export function question(key, answer, { later, value = null } = {}) {
  const title = el("p", { class: "ask" }, t(`note.${key}`));
  const body = [];
  if (CHOICES[key]) {
    body.push(el("div", { class: "chips" }, CHOICES[key].map((option) => button(t(`note.${key}.${option}`), () => answer(option), "chip"))));
  } else {
    const none = `note.${key}.none`;
    const field = amountField({ label: has(none) ? t("note.amount") : "", value, done: (amount) => amount !== null && answer(amount) });
    field.querySelector("input").setAttribute("aria-label", t(`note.${key}`));
    const save = button(t("note.save"), () => field.read() === null ? field.querySelector("input").focus() : answer(field.read()), "chip strong");
    if (has(none)) body.push(el("div", { class: "chips" }, button(t(none), () => answer(0), "chip")));
    body.push(el("div", { class: "answer-row" }, field, save));
  }
  return stuck(el("section", { class: "note" }, title, ...body, later && link(t("note.later"), later)));
}
