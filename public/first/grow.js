// A teaching example with the same 1,000 a month for everyone. It never uses anyone's own amount.
const MONTHLY = 1000;

/** What 1,000 put aside at the start of each month becomes, in rupees, if the yearly rate never changed. */
export function grown(rate, years) {
  const month = (1 + rate / 100) ** (1 / 12);
  let sum = 0;
  for (let i = 0; i < years * 12; i++) sum = (sum + MONTHLY) * month;
  return Math.round(sum / 100) * 100;
}

export const table = (facts, years) => [
  { id: "tin", rate: 0 },
  { id: "savings", rate: facts.savings_rate.value },
  { id: "deposit", rate: facts.deposit_rate.value },
  ...(years >= facts.ppf_rate.years ? [{ id: "ppf", rate: facts.ppf_rate.value }] : []),
].map((line) => ({ ...line, amount: grown(line.rate, years) }));
