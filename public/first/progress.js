// One number per month: how much was there. It shows growth, and when it is time to look again.
const DAYS_UNTIL_NEW = 28;
const KEPT = 24;

export function note(history, have, today) {
  if (have == null) return history;
  const month = today.slice(0, 7);
  const others = history.filter((entry) => entry.date.slice(0, 7) !== month);
  return [...others, { date: today, have }].slice(-KEPT);
}

/** What was gained since the first month, or null if there is nothing to compare. */
export function gained(history) {
  if (history.length < 2) return null;
  return { since: history[0].date.slice(0, 7), amount: history.at(-1).have - history[0].have };
}

export function timeToLook(history, today) {
  const last = history.at(-1)?.date;
  return Boolean(last) && (Date.parse(today) - Date.parse(last)) / 86_400_000 >= DAYS_UNTIL_NEW;
}
