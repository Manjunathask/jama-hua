// The message to the office: English to send, her language to check it.
import * as api from "./api.js";
import { el, icon } from "./dom.js";
import { lang, t } from "./i18n.js";
import { listen, say } from "./voice.js";

export async function openLetter(token, live) {
  const dialog = el("dialog", { class: "letter", "aria-label": t("message_title") });
  dialog.addEventListener("close", () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
  let words = null;

  const close = el("button", { class: "round", "aria-label": t("close"), on: { click: () => dialog.close() } }, icon("close"));
  const head = () => el("header", {}, el("h2", {}, t("message_title")), close);

  async function write() {
    dialog.replaceChildren(head(), el("p", { class: "hint" }, t("thinking")));
    try {
      show(await api.letter({ token, lang: lang(), note: words?.english ?? "", note_sig: words?.sig ?? "" }));
    } catch (problem) {
      dialog.replaceChildren(head(), el("p", { class: "problem" }, t(`error_${problem.code ?? "upstream"}`)));
    }
  }

  function addWords() {
    if (words) {
      return el("div", { class: "own-words" }, el("h3", {}, t("your_words")), el("p", {}, words.english),
        el("button", { class: "link", type: "button", on: { click: () => { words = null; write(); } } }, t("remove_words")));
    }
    const hint = el("span", {}, t("add_words"), el("small", {}, t("add_words_hint")));
    const button = el("button", { class: "speak", type: "button" }, icon("mic"), hint);
    let session = null;
    button.addEventListener("click", async () => {
      if (session) return session.stop();
      try {
        session = await listen();
        button.classList.add("on");
        hint.replaceChildren(t("listening"));
        const sound = await session.sound;
        hint.replaceChildren(t("thinking"));
        button.disabled = true;
        words = await api.note({ lang: lang(), sound });
        write();
      } catch (problem) {
        session = null;
        button.classList.remove("on");
        button.disabled = false;
        hint.replaceChildren(t(`error_${problem.code ?? "upstream"}`));
      }
    });
    return button;
  }

  function show(message) {
    const text = `${message.subject}\n\n${message.body}`;
    const copy = el("button", { class: "second", type: "button" }, t("copy"));
    copy.addEventListener("click", async () => {
      await navigator.clipboard.writeText(text);
      copy.textContent = t("copied");
    });
    const native = message.native.map((line) => el("p", {}, line.text));
    const follow = (n) => native.forEach((p, i) => p.classList.toggle("spoken", i === n));
    const hers = lang() !== "en-IN" && el("section", { class: "native" },
      el("h3", {}, t("message_native")),
      native.length
        ? [el("button", { class: "link", type: "button", on: { click: () => say(message.native, follow) } }, icon("speaker"), t("listen")), native]
        : el("p", { class: "hint" }, t("message_native_failed")));
    dialog.replaceChildren(...[
      head(),
      el("div", { class: "both" },
        el("section", { class: "sheet", lang: "en" }, el("h3", {}, message.subject), message.body.split("\n\n").map((p) => el("p", {}, p))),
        hers),
      live && addWords(),
      el("div", { class: "choices" },
        el("a", { class: "first", href: `https://wa.me/?text=${encodeURIComponent(text)}`, target: "_blank", rel: "noopener" }, t("share")),
        copy,
        el("button", { class: "second", type: "button", on: { click: () => print() } }, t("print"))),
      el("p", { class: "hint" }, t("nothing_sent")),
    ].filter(Boolean));
  }

  await write();
}
