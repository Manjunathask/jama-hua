// What money becomes at a yearly rate that never changes.

/** What lies there now, and the same amount more at the start of each month. */
function becomes(rate, years, now, monthly) {
  const month = (1 + rate / 100) ** (1 / 12);
  let sum = now;
  for (let i = 0; i < years * 12; i++) sum = (sum + monthly) * month;
  return sum;
}

// The table is a teaching example with the same 1,000 a month for everyone, never anyone's own amount.
const MONTHLY = 1000;

export const grown = (rate, years) => Math.round(becomes(rate, years, 0, MONTHLY) / 100) * 100;

export const table = (facts, years) => [
  { id: "tin", rate: 0 },
  { id: "savings", rate: facts.savings_rate.value },
  { id: "deposit", rate: facts.deposit_rate.value },
  ...(years >= facts.ppf_rate.years ? [{ id: "ppf", rate: facts.ppf_rate.value }] : []),
].map((line) => ({ ...line, amount: grown(line.rate, years) }));

/**
 * How much less a savings account brings than plain bank deposits, rounded down.
 * Someone's own amounts may go in here, because both are ordinary bank accounts: nothing to invest in is compared.
 */
export function missed(facts, years, now, monthly) {
  const [low, high] = [facts.savings_rate, facts.deposit_rate].map(({ value }) => becomes(value, years, now, monthly));
  const step = high - low < 10_000 ? 100 : 1000;
  return Math.floor((high - low) / step) * step;
}
