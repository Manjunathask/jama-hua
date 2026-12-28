// Turns the amounts that were heard into changes on the page.
const DIRECT = {
  comes_in: "comes_in", sent_home: "sent_home", emi: "emi", saving: "already_saving",
  in_savings: "in_savings", in_deposits: "in_deposits", invested: "invested", card: "card", package: "package",
};

export function fromTold(told, me = {}) {
  const sums = {};
  const costs = [];
  for (const { field, rupees, what } of told.amounts) {
    sums[field] = (sums[field] ?? 0) + rupees;
    if (field === "cost") costs.push({ what, rupees });
  }
  const change = {};
  for (const [field, key] of Object.entries(DIRECT)) if (field in sums) change[key] = sums[field];
  if ("all_costs" in sums) change.own_costs = sums.all_costs;
  else if (costs.length) Object.assign(change, { own_costs: sums.cost, costs });
  else if ("left_over" in sums) {
    // "Ten is left at the end" says what the rest went to.
    const now = { ...me, ...change };
    const spent = now.comes_in - sums.left_over - (now.sent_home ?? 0) - (now.emi ?? 0) - (now.already_saving ?? 0);
    if (spent > 0) change.own_costs = spent;
  }
  for (const key of ["depends", "cover", "income"]) if (told[key] !== "not said") change[key] = told[key];
  return change;
}

/** Lines whose amount was not clearly heard, to be checked by the person. */
export function doubtful(told) {
  const unsure = told.amounts.filter((amount) => amount.sure === false).map(({ field }) => (["cost", "all_costs", "left_over"].includes(field) ? "own_costs" : DIRECT[field]));
  return new Set(unsure);
}

/** One answer to one question. A weak month becomes the month that the page is made for. */
export function answered(key, value) {
  if (key === "own_costs") return { own_costs: value, costs: null };
  if (key === "weak_month") return { weak_month: value, comes_in: value };
  return { [key]: value };
}
