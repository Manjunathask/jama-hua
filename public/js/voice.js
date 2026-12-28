// Speaking sentences and hearing questions.
import * as api from "./api.js";
import { wait } from "./dom.js";
import { isMuted } from "./sound.js";

const player = document.getElementById("voice");
const NOTHING = "data:audio/wav;base64,UklGRiUAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQEAAACA";
const LONGEST_QUESTION = 20_000;

let recorded;
let live = false;
let turn = 0;
const sounds = new Map();

export const allowLive = (yes) => (live = yes);

// iPhones play sound only through an element that was first started by a tap.
export function wakeVoice() {
  if (player.dataset.awake) return;
  player.dataset.awake = "yes";
  player.src = NOTHING;
  player.play().catch(() => {});
}

async function keyOf({ lang, text }) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${lang}\n${text}`));
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 16);
}

const recordings = () =>
  (recorded ??= fetch("/audio/index.json")
    .then((r) => (r.ok ? r.json() : {}))
    .catch(() => ({})));

async function find(line) {
  if (line.load) return URL.createObjectURL(await line.load());
  const file = (await recordings())[await keyOf(line)];
  if (file) return `/audio/${file}`;
  if (!line.sig || !live) return null;
  return URL.createObjectURL(await api.speech(line));
}

function soundOf(line) {
  const key = `${line.lang}\n${line.text}`;
  if (!sounds.has(key)) {
    sounds.set(
      key,
      find(line).catch(() => {
        sounds.delete(key);
        return null;
      }),
    );
  }
  return sounds.get(key);
}

/** Plays a sound to its end. False if the browser did not let it play. */
const play = (url) =>
  new Promise((done) => {
    player.onended = player.onpause = () => done(true);
    player.onerror = () => done(false);
    player.src = url;
    player.play().catch(() => done(false));
  });

/** Forgets every sentence that was spoken. */
export async function forget() {
  hush();
  player.removeAttribute("src");
  for (const sound of sounds.values()) URL.revokeObjectURL(await sound);
  sounds.clear();
}

export function hush() {
  turn++;
  player.pause();
}

/** Speaks the lines in order. `onLine` hears which one is being spoken, then -1. */
export async function say(lines, onLine = () => {}) {
  hush();
  const mine = turn;
  for (const [i, line] of lines.entries()) {
    onLine(i);
    const url = isMuted() ? null : await soundOf(line);
    if (mine !== turn) return;
    if (lines[i + 1] && !isMuted()) soundOf(lines[i + 1]);
    // Without sound, stay on each sentence long enough to read it.
    if (!(url && (await play(url))) && mine === turn) await wait(900 + line.text.length * 45);
    if (mine !== turn) return;
    await wait(180);
  }
  if (mine === turn) onLine(-1);
}

/** Starts listening. Returns `stop()`, the live `microphone`, and a promise of the sound. */
export async function listen(longest = LONGEST_QUESTION) {
  hush();
  const microphone = await navigator.mediaDevices.getUserMedia({ audio: true }).catch(() => {
    throw new api.Problem("microphone");
  });
  const mimeType = ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus"].find((type) =>
    MediaRecorder.isTypeSupported(type),
  );
  const recorder = new MediaRecorder(microphone, mimeType ? { mimeType } : undefined);
  const parts = [];
  const sound = new Promise((done) => {
    recorder.ondataavailable = (event) => parts.push(event.data);
    recorder.onstop = () => {
      microphone.getTracks().forEach((track) => track.stop());
      done(new Blob(parts, { type: (recorder.mimeType || "audio/webm").split(";")[0] }));
    };
  });
  recorder.start();
  const stop = () => recorder.state === "recording" && recorder.stop();
  setTimeout(stop, longest);
  return { stop, sound, microphone };
}
