// First Salary: a notebook that turns what someone says about their money into a page.
import { el, icon } from "../js/dom.js";
import { wakeVoice } from "../js/voice.js";
import { stopListening } from "./parts.js";
import { hush } from "./say.js";
import { ask, talkNow } from "./screens/ask.js";
import { cover } from "./screens/cover.js";
import { data } from "./screens/data.js";
import { goals } from "./screens/goals.js";
import { library } from "./screens/library.js";
import { page } from "./screens/page.js";
import { paper } from "./screens/paper.js";
import { spending } from "./screens/spending.js";
import { start } from "./screens/start.js";
import { tax } from "./screens/tax.js";
import { tell } from "./screens/tell.js";
import { book, hasPage, isExample } from "./store.js";
import { t, useLanguage } from "./words.js";

const SCREENS = { cover, start, tell, paper, page, spending, ask, tax, goals, data, words: library };
const TABS = [["page", "page"], ["spending", "bag"], ["ask", "mic"], ["tax", "tax"], ["goals", "flag"]];
const NO_TABS = ["cover", "start", "tell", "paper"];

const place = document.getElementById("screen");
const nav = document.getElementById("nav");

const go = (name) => (location.hash = name);

const NEEDS_PAGE = ["page", "goals"];

function where() {
  const [name, detail] = location.hash.slice(1).split("/");
  const empty = NEEDS_PAGE.includes(name) && !hasPage() && !isExample();
  if (Object.keys(SCREENS).includes(name) && !empty) return [name, detail];
  if (hasPage() || isExample()) return ["page"];
  return [book().opened ? "start" : "cover"];
}

function tabs(current) {
  nav.hidden = NO_TABS.includes(current);
  document.body.classList.toggle("with-nav", !nav.hidden);
  nav.replaceChildren(...TABS.map(([name, picture]) =>
    el("a", { href: `#${name}`, class: name === "ask" ? "talk" : null, "aria-current": name === current ? "page" : null }, icon(picture), el("span", {}, t(`nav.${name}`)))));
}

// The microphone in the bar: one tap opens the talk and starts listening.
nav.addEventListener("click", (event) => {
  if (!event.target.closest(".talk")) return;
  event.preventDefault();
  wakeVoice();
  if (where()[0] !== "ask") {
    history.pushState(null, "", "#ask");
    draw();
  }
  talkNow();
});

let last = "";
function draw() {
  hush();
  stopListening();
  const [name, detail] = where();
  const screen = SCREENS[name]({ go, redraw: draw, detail });
  const turn = () => {
    place.replaceChildren(screen);
    tabs(name);
    document.body.dataset.screen = name;
  };
  const moved = last !== location.hash + name;
  if (moved && document.startViewTransition && last) document.startViewTransition(turn);
  else turn();
  if (moved) {
    scrollTo(0, 0);
    place.focus({ preventScroll: true });
  }
  last = location.hash + name;
}

const wanted = new URLSearchParams(location.search).get("lang");
const first = book().lang ?? wanted ?? [...navigator.languages].map((code) => ({ hi: "hi-IN", kn: "kn-IN" })[code.slice(0, 2)]).find(Boolean) ?? "en-IN";
await useLanguage(["en-IN", "hi-IN", "kn-IN"].includes(first) ? first : "en-IN");
addEventListener("hashchange", draw);
draw();
