// Every call to the server.
export class Problem extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

export async function call(path, options) {
  let reply;
  try {
    reply = await fetch(path, options);
  } catch {
    throw new Problem("offline");
  }
  if (reply.ok) return reply;
  const body = await reply.json().catch(() => ({}));
  throw new Problem(body.error ?? (reply.status === 413 ? "too_big" : "upstream"));
}

export const asJson = (body) => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

export function asForm(fields) {
  const body = new FormData();
  for (const [name, value] of Object.entries(fields)) {
    if (Array.isArray(value)) for (const item of value) body.append(name, item.blob, item.name);
    else if (value !== undefined) body.append(name, value);
  }
  return { method: "POST", body };
}

const wait = (ms) => new Promise((done) => setTimeout(done, ms));
export const nameOf = (blob) => (blob.type.includes("mp4") ? "voice.mp4" : blob.type.includes("ogg") ? "voice.ogg" : "voice.webm");

export const health = async () => (await call("/api/health")).json();

export async function readPaper(kind, pictures) {
  const file = pictures.map((p, i) => ({ blob: p.blob, name: `page-${i + 1}.jpg` }));
  const { paper_id } = await (await call("/api/papers", asForm({ kind, file }))).json();
  const until = Date.now() + 90_000;
  while (Date.now() < until) {
    await wait(1500);
    const reply = await (await call(`/api/papers/${encodeURIComponent(paper_id)}`)).json();
    if (reply.status === "ready") return reply[kind];
    if (reply.status === "failed") throw new Problem(reply.error ?? "could_not_read");
  }
  throw new Problem("slow");
}

export const check = async (papers) => (await call("/api/check", asJson(papers))).json();
export const speech = async ({ text, lang, sig }) => (await call("/api/speech", asJson({ text, lang, sig }))).blob();
export const letter = async (wanted) => (await call("/api/letter", asJson(wanted))).json();

export async function ask({ token, lang, intent, sound }) {
  const audio = sound && [{ blob: sound, name: nameOf(sound) }];
  return (await call("/api/ask", asForm({ token, lang, intent, audio }))).json();
}

export async function note({ lang, sound }) {
  return (await call("/api/note", asForm({ lang, audio: [{ blob: sound, name: nameOf(sound) }] }))).json();
}

export async function samples() {
  return (await call("/samples/index.json")).json();
}

export async function sample(entry) {
  const picture = async (path) => {
    const blob = await (await call(`/samples/${path}`)).blob();
    return { blob, url: URL.createObjectURL(blob) };
  };
  const [readings, payslips, passbook] = await Promise.all([
    call(`/samples/${entry.readings}`).then((r) => r.json()),
    Promise.all(entry.payslips.map(picture)),
    Promise.all(entry.passbook.map(picture)),
  ]);
  return { readings, payslips, passbook };
}
