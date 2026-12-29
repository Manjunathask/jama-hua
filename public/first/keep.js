// Keeps the notebook on the phone. Browsers may throw away the memory of a page that nobody visits,
// iPhones after a week, unless it was put on the home screen.
let invitation = null;

addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  invitation = event;
});

/** Asks the browser not to clean up. It decides by itself and shows nothing, or one short question. */
export const holdOn = () => navigator.storage?.persist?.().catch(() => false);

export const onHomeScreen = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;

const isApple = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

/** How this phone puts a page on its home screen: "ask" by a button, "apple" by hand, or not at all. */
export function wayHome() {
  if (onHomeScreen()) return null;
  if (invitation) return "ask";
  return isApple() ? "apple" : null;
}

export async function putOnHomeScreen() {
  await invitation?.prompt();
  const { outcome } = (await invitation?.userChoice) ?? {};
  invitation = null;
  return outcome === "accepted";
}
