// The few things this app asks of the server. It keeps none of them.
import { Problem, asForm, asJson, call, nameOf } from "../js/api.js";
import { wait } from "../js/dom.js";

const json = async (path, body) => (await call(path, asJson(body))).json();

/** What was said, and in which language. */
export async function hear(sound) {
  const audio = [{ blob: sound, name: nameOf(sound) }];
  return (await call("/api/first/hear", asForm({ audio }))).json();
}

export const tell = (said, asked) => json("/api/first/tell", { said, asked });
export const ask = (question) => json("/api/first/ask", question);
export const speak = async (line) => (await call("/api/first/speak", asJson(line))).blob();

/** Sends one picture of a payslip to be read, and waits for the amounts. */
export async function payslip(blob) {
  const { paper_id } = await (await call("/api/first/payslip", asForm({ file: [{ blob, name: "page-1.jpg" }] }))).json();
  const until = Date.now() + 60_000;
  while (Date.now() < until) {
    await wait(1200);
    const reply = await (await call(`/api/first/payslip/${encodeURIComponent(paper_id)}`)).json();
    if (reply.status === "ready") return reply.slip;
  }
  throw new Problem("slow");
}
