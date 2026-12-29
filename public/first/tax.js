import { FACTS } from "./facts.js";

// Finance Act 2026 §§2–3 and First Schedule, Income-tax Acts §§115BAC, 87A → §§202, 156.
// https://www.incometaxindia.gov.in/documents/d/guest/finance-act-2026-pdf-1
const regimes = {
  new: {
    standard: 75000, rebateLimit: 1200000, maxRebate: 60000, marginal: true,
    bands: [
      [400000, 0], [800000, 5], [1200000, 10], [1600000, 15],
      [2000000, 20], [2400000, 25], [null, 30],
    ],
  },
  old: {
    standard: 50000, rebateLimit: 500000, maxRebate: 12500, marginal: false,
    bands: [[250000, 0], [500000, 5], [1000000, 20], [null, 30]],
  },
};
const cessRate = 4;

// Income-tax Act 2025 §§19, 123, 124(3), 126, 428 and 516, formerly §§16, 80C, 80CCD(1B), 80D, 234F and 288A–B.
// https://www.incometaxindia.gov.in/documents/d/guest/income_tax_act_2025_as_amended_by_fa_act_2026-pdf
// Professional tax is a deduction from salary, §16(iii) → §19. States may charge at most 2,500 a year.
const caps = { prof_tax: 2500, saved123: 150000, health: 25000, own_nps: 50000 };
const lateFee = { limit: 500000, lower: 1000, higher: 5000 };
const rounding = 10;
// Above this a surcharge is added and another form is needed. The page stops there.
const mostIncome = 5000000;

// Rules 2A and 12AB → 279 and 163. Return dates under §139(1),(4) → §263(1),(4).
// https://www.incometaxindia.gov.in/documents/d/guest/en-notified-it-rules-2026-20-03-2026-pdf
const filingLimits = { tds: 25000, current: 10000000, savings: 5000000, power: 100000, travel: 200000 };
const hraRates = { rentFloor: 10, city: 50, other: 40 };
const metros = ["delhi", "mumbai", "kolkata", "chennai"];
const years = {
  "2025-26": {
    cities: metros,
    opens: "2026-04-01", due: "2026-07-31", last_day: FACTS.late_return.value,
  },
  "2026-27": {
    cities: [...metros, "hyderabad", "pune", "ahmedabad", "bengaluru"],
    opens: "2027-04-01", due: "2027-07-31", last_day: "2027-12-31",
  },
};

function nearestTen(amount) {
  return Math.round(amount / rounding) * rounding;
}

function slabTax(income, bands) {
  const slabs = [];
  let from = 0;
  let total = 0;
  for (const [to, rate] of bands) {
    if (from >= income) break;
    const slice = Math.min(to ?? income, income) - from;
    const tax = slice * rate / 100;
    slabs.push({ from, to, rate, amount: slice, tax: Math.round(tax) });
    total += tax;
    from += slice;
  }
  return { slabs, total };
}

function taxOn(amount, rules) {
  const income = nearestTen(amount);
  const { slabs, total } = slabTax(income, rules.bands);
  const excess = income - rules.rebateLimit;
  const rebate = excess <= 0 ? Math.min(total, rules.maxRebate) : 0;
  const relief = rules.marginal && excess > 0 ? Math.max(0, total - excess) : 0;
  const payable = total - rebate - relief;
  const cess = payable * cessRate / 100;
  return {
    income, slabs, slab_tax: Math.round(total), rebate: Math.round(rebate),
    relief: Math.round(relief), cess: Math.round(cess), tax: nearestTen(payable + cess),
  };
}

export function estimate({
  year, regime = "new", salary, interest = 0, tds = 0,
  saved123 = 0, health = 0, hra_exempt = 0, own_nps = 0, prof_tax = 0, exempt = 0,
}) {
  if (salary == null || interest == null) return null;
  const rules = regimes[regime];
  const gross = salary + interest;
  const claims = regime === "old" ? { prof_tax, saved123, health, own_nps } : {};
  if (regime === "old" && hra_exempt == null) return null;
  // Allowances that are free of tax, and the employer's NPS share, count under both regimes.
  const free = Math.min(salary, exempt ?? 0);
  const hra = regime === "old" ? Math.min(salary - free, hra_exempt) : 0;
  const standard = Math.min(salary - free - hra, rules.standard);
  const deductions = [{ id: "exempt", amount: free }, { id: "hra_exempt", amount: hra }].filter(({ amount }) => amount > 0);
  let remaining = gross - free - hra - standard;
  for (const [id, claim] of Object.entries(claims)) {
    if (claim == null) return null;
    const amount = Math.min(claim, caps[id], remaining);
    if (amount > 0) deductions.push({ id, amount });
    remaining -= amount;
  }
  const result = taxOn(remaining, rules);
  const balance = tds == null ? null : result.tax - tds;
  return { year, regime, gross, standard, deductions, ...result, tds, balance, supported: result.income <= mostIncome };
}

function extraClaim(old, target) {
  if (target === 0) return null;
  if (old.tax <= target) return 0;
  // Search whole claims before rounding income, including the jump at the old rebate limit.
  const remaining = old.gross - old.standard - old.deductions.reduce((sum, d) => sum + d.amount, 0);
  let low = 0;
  let high = remaining;
  while (low < high) {
    const claim = Math.floor((low + high) / 2);
    if (taxOn(remaining - claim, regimes.old).tax > target) low = claim + 1;
    else high = claim;
  }
  return low;
}

export function both(input) {
  const modern = estimate({ ...input, regime: "new" });
  const old = estimate({ ...input, regime: "old" });
  if (!modern || !old) {
    return { new: modern, old, cheaper: null, saves: null, old_needs: null };
  }
  const difference = old.tax - modern.tax;
  const cheaper = difference > 0 ? "new" : difference < 0 ? "old" : "same";
  const old_needs = extraClaim(old, modern.tax);
  return { new: modern, old, cheaper, saves: Math.abs(difference), old_needs };
}

export function hraExempt({ year, basic, hra, rent, big_city, months }) {
  if ([basic, hra, rent, big_city, months].some(value => value == null)) return null;
  const metro = years[year].cities.includes(String(big_city).trim().toLowerCase());
  const rate = metro ? hraRates.city : hraRates.other;
  const aboveFloor = rent * 100 - basic * hraRates.rentFloor;
  const monthlyPaise = Math.max(0, Math.min(hra * 100, aboveFloor, basic * rate));
  return Math.round(monthlyPaise * months / 100);
}

function largeDeposits(deposits) {
  if (deposits == null || typeof deposits === "boolean") return deposits;
  const { current = 0, savings = 0 } = deposits;
  if (current != null && current > filingLimits.current) return true;
  if (savings != null && savings >= filingLimits.savings) return true;
  return current == null || savings == null ? null : false;
}

function over(value, limit) {
  return typeof value === "number" ? value > limit : value;
}

export function mustFile({
  year, regime = "new", salary, interest = 0, tds = 0,
  foreign = false, big_deposits = false, big_power_bill = false, big_travel = false,
}) {
  const result = estimate({ year, regime, salary, interest, tds });
  const limit = regimes[regime].bands[0][0];
  const triggers = {
    income: result ? result.gross - result.standard > limit : null,
    tds: tds == null ? null : tds >= filingLimits.tds,
    foreign,
    big_deposits: largeDeposits(big_deposits),
    big_power_bill: over(big_power_bill, filingLimits.power),
    big_travel: over(big_travel, filingLimits.travel),
  };
  const because = Object.keys(triggers).filter(id => triggers[id]);
  const unknown = Object.values(triggers).includes(null);
  const must = because.length > 0 || (unknown ? null : false);
  const refund_waiting = result?.balance == null ? null : result.balance < 0;
  return { must, because, limit, refund_waiting };
}

export function filing({ year, today, income }) {
  const { opens, due, last_day } = years[year];
  let state;
  if (today < opens) state = "not_open";
  else if (today <= due) state = "open";
  else if (today <= last_day) state = "late";
  else state = "closed";

  const only_new = state === "late";
  const deadline = only_new ? last_day : due;
  const days = (Date.parse(deadline) - Date.parse(today)) / 86400000;
  const days_left = state === "not_open" ? null : Math.max(0, days);
  let fee = 0;
  if (only_new) {
    fee = income == null ? null : income <= lateFee.limit ? lateFee.lower : lateFee.higher;
  }
  return { state, due, last_day, days_left, fee, only_new };
}

/** What is really still to pay (above 0) or comes back (below 0), with the late fee. */
export function settle(sum, { fee = 0, must }) {
  const charged = must ? fee ?? 0 : 0;
  return { fee: charged, balance: sum.tax + charged - (sum.tds ?? 0) };
}
