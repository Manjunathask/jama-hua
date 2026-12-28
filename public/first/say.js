// Lines that can be shown and spoken.
import { allowLive, forget, hush, say as speakAll } from "../js/voice.js";
import * as server from "./server.js";
import { lang, t } from "./words.js";

allowLive(true);
export { forget, hush };

/** A sentence of our own. To speak it, only its name and its values are sent. */
export function line(key, values = {}) {
  const texts = Object.fromEntries(Object.entries(values).map(([name, value]) => [name, String(value)]));
  const code = lang();
  return { lang: code, text: t(key, texts), load: () => server.speak({ lang: code, key, values: texts }) };
}

/** A sentence that came signed from the server. */
export const signed = (text, sig) => ({ lang: lang(), text, sig });

export const say = speakAll;
