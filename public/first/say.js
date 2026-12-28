// Lines that can be shown and spoken.
import { allowLive, forget, hush, say as speakAll } from "../js/voice.js";
import * as server from "./server.js";
import { lang, t, valuesIn } from "./words.js";

allowLive(true);
export { forget, hush };

/**
 * A sentence of our own. To speak it, only its name and the values it shows are sent.
 * It is personal if those values are someone's own.
 */
export function line(key, values = {}, { open = false } = {}) {
  const shown = Object.fromEntries(valuesIn(key).filter((name) => name in values).map((name) => [name, String(values[name])]));
  const code = lang();
  return {
    lang: code,
    text: t(key, shown),
    personal: !open && Object.keys(shown).length > 0,
    load: () => server.speak({ lang: code, key, values: shown }),
  };
}

/** A sentence that came signed from the server. */
export const signed = (text, sig) => ({ lang: lang(), text, sig, personal: false });

export const say = speakAll;
