// From payslips and Form 16 to the numbers of a tax year. What the papers don't show stays unknown.
const FIRST_MONTH = 4;

export const yearOf = (month) => {
  const [year, number] = month.split("-").map(Number);
  const start = number >= FIRST_MONTH ? year : year - 1;
  return `${start}-${String(start + 1).slice(2)}`;
};

const sum = (items, key) => items.reduce((total, item) => total + (item[key] ?? 0), 0);
/** A total only if at least one paper prints the amount. */
const known = (items, key) => (items.some((item) => item[key] != null) ? sum(items, key) : null);

function middle(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length ? sorted[Math.floor((sorted.length - 1) / 2)] : null;
}

const same = (a, b) => a.month === b.month && a.gross === b.gross && a.net === b.net;

function fromForms(forms) {
  return {
    source: "form16",
    salary: sum(forms, "salary"),
    // One paper without its tax would make the total look complete.
    tds: forms.every((form) => form.tds != null) ? sum(forms, "tds") : null,
    prof_tax: known(forms, "prof_tax"),
    saved123: known(forms, "saved123"),
    own_nps: known(forms, "own_nps"),
    health: known(forms, "health"),
    interest: known(forms, "interest"),
    // Free of tax under both regimes: the employer's NPS share, and what was left out under the new one.
    // Rent and most other allowances of an old-regime paper count only under the old regime.
    exempt: sum(forms, "employer_nps") + sum(forms.filter((form) => form.new_regime === true), "exempt"),
    old_exempt: sum(forms.filter((form) => form.new_regime !== true), "exempt"),
    // Only one paper that covers everything can be compared with our own sum.
    employer_tax: forms.length === 1 && !forms[0].other_employer ? forms[0].employer_tax : null,
    new_regime: forms.length === 1 ? forms[0].new_regime : null,
    other_employer: forms.length === 1 && forms[0].other_employer > 0,
    months: [], twice: [], both: [], usual: null,
  };
}

/** Tax that was cut in a month. No such line means none only if the other cuts explain everything. */
function cutAsTax({ tds, cuts, pf, prof_tax }) {
  if (tds != null) return tds;
  return cuts === (pf ?? 0) + (prof_tax ?? 0) ? 0 : null;
}

function fromSlips(slips) {
  const counted = [];
  const twice = [];
  for (const slip of slips) {
    if (counted.some((other) => same(other, slip))) twice.push(slip.month);
    else counted.push(slip);
  }
  counted.sort((a, b) => a.month.localeCompare(b.month));
  const months = [...new Set(counted.map((slip) => slip.month))];
  const latest = counted[counted.length - 1];
  return {
    source: "payslips",
    salary: sum(counted, "gross"),
    tds: counted.some((slip) => cutAsTax(slip) === null) ? null : counted.reduce((total, slip) => total + cutAsTax(slip), 0),
    pf: known(counted, "pf"),
    prof_tax: known(counted, "prof_tax"),
    basic: latest.basic,
    hra: latest.hra,
    usual: middle(counted.map((slip) => slip.gross)),
    months,
    twice: [...new Set(twice)],
    both: months.filter((month) => counted.filter((slip) => slip.month === month).length > 1),
    other_employer: false,
  };
}

/** Everything the papers say about one tax year. Null if none of them belongs to it. */
export function fromPapers({ payslips = [], forms = [] }, year) {
  const years = [...payslips.map((slip) => yearOf(slip.month)), ...forms.map((form) => form.year)];
  const elsewhere = [...new Set(years.filter((other) => other !== year))].sort();
  const here = { forms: forms.filter((form) => form.year === year), slips: payslips.filter((slip) => yearOf(slip.month) === year) };
  if (here.forms.length) return { ...fromForms(here.forms), elsewhere };
  if (here.slips.length) return { ...fromSlips(here.slips), elsewhere };
  return elsewhere.length ? { source: null, elsewhere } : null;
}

/** `more` other months bring `usual` each. Tax that was cut in them is on no paper, so it stays unknown. */
export function withMore(papers, more, usual = papers.usual) {
  return { salary: papers.salary + more * usual, tds: more === 0 ? papers.tds : null };
}

/** How many months of the year have no payslip yet. */
export const monthsLeft = (papers) => 12 - papers.months.length;
