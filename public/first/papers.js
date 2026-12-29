const join = words => words.map(w => w.text).join(" ");
const middle = word => (word.x1 + word.x2) / 2;

function linesOf(page) {
  if (!Array.isArray(page?.words)) return [];
  const words = [];
  for (const w of page.words) {
    if (typeof w?.text !== "string" || ![w.x1, w.x2, w.y1, w.y2].every(Number.isFinite)) continue;
    const text = w.text.trim().toLowerCase().replace(/\s+/g, " ").replace(/[−–—]/g, "-");
    if (text) words.push({ ...w, text, y: (w.y1 + w.y2) / 2 });
  }
  const lines = [];
  for (const word of words.sort((a, b) => a.y - b.y)) {
    let line = lines.at(-1);
    if (!line || word.y - line.y > Math.max(0.002, (word.y2 - word.y1) * 0.5)) {
      line = { y: word.y, words: [] };
      lines.push(line);
    }
    line.words.push(word);
  }
  for (const line of lines) {
    line.words.sort((a, b) => a.x1 - b.x1);
    line.text = join(line.words);
  }
  return lines;
}

function amount(word) {
  const value = word.text.replace(/^(?:₹|rs\.?|inr)\s*/, "");
  const parts = /^([+-]?)\s*(\d+|\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})+,\d{3})(?:\.(\d{1,2}))?$/.exec(value);
  if (!parts) return null;
  const paise = Number(parts[2].replaceAll(",", "")) * 100 + Number((parts[3] || "").padEnd(2, "0"));
  if (!Number.isSafeInteger(paise)) return null;
  return { ...word, value: Math.round(paise / 100) * (parts[1] === "-" ? -1 : 1) || 0 };
}

function alignment(a, b) {
  return Math.min(Math.abs(a.x1 - b.x1), Math.abs(a.x2 - b.x2), Math.abs(middle(a) - middle(b)));
}

function inColumn(amounts, columns, index) {
  if (amounts.length === columns.length) return amounts[index].value;
  // An empty cell must stay empty even if the neighbouring column has a value.
  const matches = amounts.filter(a => columns.every((c, i) =>
    i === index || alignment(a, columns[index]) + 0.003 < alignment(a, c)));
  return matches.length === 1 ? matches[0].value : null;
}

const months = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const pad = n => String(n).padStart(2, "0");

function monthOf(month, year) {
  const n = Number(month) || months.indexOf(month.slice(0, 3)) + 1;
  if (n >= 1 && n <= 12) return (year.length === 2 ? "20" : "") + year + "-" + pad(n);
  return null;
}

function dateOf(day, month, year) {
  const prefix = monthOf(month, year);
  if (!prefix || Number(day) < 1 || Number(day) > 31) return null;
  const date = prefix + "-" + pad(day);
  return new Date(date).toISOString().slice(0, 10) === date ? date : null;
}

const slipTitle = /\b(?:(?:pay|salary)\s*slip|pay period|salary (?:month|for)|pay month)\b/;
const annual = /\b(?:offer letter|salary certificate|appointment letter|annual compensation)\b/;

function payMonth(lines) {
  const found = new Set();
  for (const [i, line] of lines.entries()) {
    const title = slipTitle.exec(line.text);
    if (!title) continue;
    const rest = join(lines.slice(i, i + 2)).slice(title.index + title[0].length)
      .replace(/^[\s:|,-]*(?:for\s+)?(?:the\s+)?(?:month\s+)?(?:of\s+)?[: -]*/, "");
    const range = /^(\d{1,2})[./-](\w+)[./-](\d{4})\s*(?:to|-)\s*(\d{1,2})[./-](\w+)[./-](\d{4})/.exec(rest);
    if (range) {
      const start = dateOf(...range.slice(1, 4));
      const end = dateOf(...range.slice(4));
      if (!start || !end || start > end || start.slice(0, 7) !== end.slice(0, 7)) return null;
      found.add(start.slice(0, 7));
    } else {
      const pair = /^([a-z]{3,9}|\d{1,2})[\s'’./,-]+(\d{4}|\d{2})\b(?![./-]\d)/.exec(rest);
      if (pair) found.add(monthOf(pair[1], pair[2]));
    }
  }
  return found.size === 1 ? [...found][0] : null;
}

const payLabels = {
  gross: /^(?:gross (?:earnings|salary|pay)|total earnings|total a)$/,
  cuts: /^(?:(?:gross|total) deductions?|total b)$/,
  net: /^(?:net (?:pay|salary|payable|amount payable)|take home(?: pay)?)$/,
  basic: /^basic(?: pay| salary)?$/,
  hra: /^(?:h r a|hra|house rent allowance)$/,
  tds: /^(?:income tax|tds|tax deducted at source|it|i t)$/,
  pf: /^(?:employee(?: s)? )?(?:pf|p f|epf|provident fund|prov fund)(?: contribution)?$/,
  prof_tax: /^(?:prof(?:essional|ession)? tax|pt|p t)$/,
};

function payKey(text) {
  const label = text.replace(/\(\s*a\s*-\s*b\s*\)/, "").replace(/\b(?:rs|inr)\b/g, "")
    .replace(/[^a-z]+/g, " ").trim();
  return Object.keys(payLabels).find(key => payLabels[key].test(label));
}

function payColumns(words) {
  const columns = [];
  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    let name = word.text.replace(/[^a-z]+/g, " ").trim().split(" ")[0];
    if (name === "year" && /^year to date\b/.test(join(words.slice(i, i + 3)))) {
      name = "ytd";
      while (i + 1 < words.length && !/\bdate\b/.test(words[i].text)) i++;
    }
    if (!/^(?:current|earned|actual|amount|amt|rate|monthly|fixed|arrears?|ytd|previous|annual|yearly)$/.test(name)) continue;
    const next = words[i + 1];
    if (name !== "rate" && next && next.x1 - words[i].x2 < 0.02 && /^(amount|amt)$/.test(next.text)) i++;
    columns.push({ ...word, x2: words[i].x2, name });
  }
  return columns;
}

function currentColumn(columns) {
  for (const names of [["actual", "earned", "current"], ["amount", "amt"], ["monthly"]]) {
    const matches = columns.filter(c => names.includes(c.name));
    if (matches.length) return matches.length === 1 ? columns.indexOf(matches[0]) : -1;
  }
  return -1;
}

function payRow(words) {
  const labels = [];
  const amounts = [];
  for (const word of words) {
    const parsed = amount(word);
    if (parsed) amounts.push(parsed);
    else if (!amounts.length) labels.push(word);
  }
  return { label: join(labels), amounts };
}

function payItem(rows, start) {
  let label = "", amounts = [];
  for (let i = start; i < rows.length && i < start + 3; i++) {
    const row = rows[i];
    if (amounts.length && row.amounts.length) break;
    if (row.amounts.length) amounts = row.amounts;
    label += " " + row.label;
    const key = payKey(label);
    if (key && amounts.length) return { key, amounts, end: i };
  }
}

function readRows(rows, slip, labels) {
  let columns = [];
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (!row.amounts.length) {
      const headings = payColumns(row.words);
      if (headings.length) {
        columns = headings;
        continue;
      }
    }
    const item = payItem(rows, i);
    if (!item) continue;
    const { key, amounts, end } = item;
    if (key === "pf" && /\bemployer(?:['’]s)?$/.test(rows[i - 1]?.label || "")) continue;
    i = end;
    labels.add(key);
    if (!amounts.length) continue;
    if (amounts.length > Math.max(1, columns.length)) return "unclear_column";
    const index = currentColumn(columns);
    if (columns.length && index < 0) return "unclear_column";
    let value = columns.length ? inColumn(amounts, columns, index) : amounts[0].value;
    if (value == null) continue;
    if (["cuts", "pf", "tds", "prof_tax"].includes(key)) value = Math.abs(value);
    if (slip[key] != null && slip[key] !== value) return "unclear_column";
    slip[key] = value;
  }
  return null;
}

function slipTables(lines) {
  const tables = [[], [], []];
  let split = null;
  for (const { words, text } of lines) {
    if (/\btax (?:computation|statement|summary|sheet|worksheet|projection|working)\b/.test(text)) break;
    if (/\bearnings\b.*\bdeductions\b/.test(text) && !/\d/.test(text)) {
      const right = words.find(w => /^deductions\b/.test(w.text));
      if (right) split = right.x1 - 0.01;
    }
    function add(index, cells) {
      if (cells.length) tables[index].push({ words: cells, ...payRow(cells) });
    }
    if (split == null) add(0, words);
    else if (payKey(payRow(words).label) === "net" && words[0].x1 < split && words.at(-1).x1 >= split) {
      // A single net figure often spans both halves of the table.
      add(2, words);
    } else {
      add(0, words.filter(w => w.x1 < split));
      add(1, words.filter(w => w.x1 >= split));
    }
  }
  return tables;
}

function readSlip(lines, slip, labels) {
  slip.month = payMonth(lines);
  if (slip.month) labels.add("month");
  for (const table of slipTables(lines)) {
    const problem = readRows(table, slip, labels);
    if (problem) return problem;
  }
  const { gross, cuts, net } = slip;
  if (gross == null || cuts == null || net == null) return "totals_missing";
  if (gross - cuts !== net) return "does_not_add_up";
  return slip.month ? null : "month_missing";
}

const summary = /summary of amount paid\s*\/\s*credited/;
const salaryDetails = /details of salary paid|1\s*\.\s*gross salary/;
const partB = /\bpart\s*-?\s*b\b/;

function missingPage(pages) {
  let previous = 0, total = 0;
  const first = join(pages[0]);
  const startsWithSalary = salaryDetails.test(first) && !summary.test(first);
  for (const lines of pages) {
    if (!lines.length) return true;
    const page = /\bpage\s*(?:no\.?\s*)?[:#]?\s*(\d+)\s*(?:of|\/)\s*(\d+)/.exec(join(lines));
    if (!page) continue;
    const number = +page[1], count = +page[2];
    // Parts can be numbered separately or cut out of a single numbered file.
    if (!previous && startsWithSalary) previous = number - 1;
    if (number === 1 && previous === total) previous = 0;
    if (number !== previous + 1 || number > count || (previous && total && count !== total)) return true;
    previous = number;
    total = count;
  }
  return previous !== total;
}

function period(text, form) {
  const year = /assessment year\D{0,80}(\d{4})\s*-\s*(\d{2,4})/.exec(text);
  if (year && +year[2].slice(-2) === (+year[1] + 1) % 100) {
    form.year = (+year[1] - 1) + "-" + year[1].slice(-2);
  }
  const start = text.indexOf("period with the employer");
  if (start < 0) return;
  const dates = text.slice(start, start + 160).matchAll(/\b(\d{1,2})[\s./-]+([a-z]+|\d{1,2})[\s./-]+(\d{4})\b/g);
  const [from, to] = [...dates].map(match => dateOf(...match.slice(1)));
  form.from = from ?? null;
  form.to = to ?? null;
}

function deducted(lines) {
  for (const [i, line] of lines.entries()) {
    if (!summary.test(join(lines.slice(i, i + 3)))) continue;
    for (const row of lines.slice(i, i + 18)) {
      if (!/^total\s*\(?\s*rs\b/.test(row.text)) continue;
      const amounts = row.words.map(amount).filter(Boolean);
      return amounts.length === 3 ? amounts[1].value : null;
    }
  }
  return null;
}

function regime(text) {
  const question = /whether opting\b.{0,110}?115bac\s*\(1a\)\s*\??(?:\s*[:.-]?\s*(?:yes|no)\b)?/.exec(text);
  if (!question) return null;
  const answer = /\b(yes|no)\b/.exec(question[0]);
  if (!answer) return null;
  const label = question[0].replace(answer[0], "").replace(/\s+/g, " ");
  if (label.includes("opting out of taxation")) return answer[0] === "no";
  if (label.includes("opting for taxation")) return answer[0] === "yes";
  return null;
}

function formRows(lines) {
  const rows = new Map();
  let section, row, lastY;
  for (const { text, words, y } of lines) {
    if (y < lastY || /^verification\b/.test(text)) row = null;
    lastY = y;
    const number = /^(\d{1,2})(?:[.)]\s*|\s+|(?=\(\s*[a-z]\s*\)))(?=[a-z(])/.exec(text);
    const item = /^\(\s*([a-z])\s*\)/.exec(text.slice(number?.[0].length || 0));
    if (number) section = Number(number[1]);
    if (number || item) {
      row = { text: "", amounts: [] };
      rows.set(section + (item?.[1] || ""), row);
    }
    if (!row || /\b(?:page \d|certificate no|assessment year|form no\.? 16)\b/.test(text)) continue;
    for (const [i, word] of words.entries()) {
      // Section numbers at the end of a wrapped label can look like rupees.
      const before = words[i - 1];
      const reference = before?.text === "section" && word.x1 - before.x2 < 0.025;
      const value = word.x1 >= 0.45 && !reference && amount(word);
      if (value) row.amounts.push(value);
      else row.text += " " + word.text;
    }
  }
  return rows;
}

function deductionColumns(lines) {
  for (const { words } of lines) {
    const gross = words.find(w => /^gross\b/.test(w.text));
    const deductible = words.find(w => /^deductible\b/.test(w.text));
    if (gross && deductible) return [gross, deductible];
  }
  return [];
}

function salaryRows(lines, form) {
  const rows = formRows(lines);
  function value(key, pattern) {
    const row = rows.get(key);
    if (!row || !pattern.test(row.text) || row.amounts.length !== 1) return null;
    return row.amounts[0].value;
  }
  const columns = deductionColumns(lines);
  function deduction(key, pattern) {
    const row = rows.get(key);
    if (!row || !pattern.test(row.text) || !columns.length) return null;
    return inColumn(row.amounts, columns, 1);
  }
  const salary = value("1a", /17\s*\(1\)/);
  const benefits = value("1b", /17\s*\(2\)/);
  const profits = value("1c", /17\s*\(3\)/);
  form.salary = value("1d", /\btotal\b/);
  form.other_employer = value("1e", /other employer/);
  form.exempt = value("2i", /total amount of exemption/);
  form.hra_exempt = value("2e", /house rent allowance/);
  form.lta_exempt = value("2a", /travel concession/);
  form.prof_tax = value("4c", /tax on employment/);
  form.interest = value("7b", /\binterest\b/);
  form.saved123 = deduction("10d", /total deduction.*80c\b/);
  form.own_nps = deduction("10e", /80ccd\s*\(1b\)/);
  form.employer_nps = deduction("10f", /80ccd\s*\(2\)/);
  form.health = deduction("10g", /\b80d\b/);
  form.employer_tax = value("19", /net tax payable/);
  if (!rows.has("1") || !rows.has("10") || !rows.has("19")) return "page_missing";
  if ([salary, benefits, profits, form.salary].includes(null)) return "totals_missing";
  if (salary + benefits + profits !== form.salary) return "does_not_add_up";
  return null;
}

function readForm(pages, form) {
  const lines = pages.flat();
  const text = join(lines);
  period(text, form);
  const start = lines.findIndex(line => partB.test(line.text) || salaryDetails.test(line.text));
  form.tds = deducted(start < 0 ? lines : lines.slice(0, start));
  if (start < 0) return "part_b_missing";
  if (missingPage(pages)) return "page_missing";
  form.new_regime = regime(text);
  return salaryRows(lines.slice(start), form);
}

export function readPaper(pages) {
  const sheets = Array.isArray(pages) ? pages.map(linesOf) : [];
  const first = sheets[0] || [];
  const text = join(first);
  const labels = new Set();
  const details = {};
  let kind = "other", payslip = null, form16 = null;
  let problem = sheets.some(page => page.length) ? "not_a_paper" : "no_text";
  if (/\bform\s*(?:no\.?\s*)?16\b/.test(text) || summary.test(text) || salaryDetails.test(text)) {
    kind = "form16";
    form16 = { year: null, from: null, to: null, salary: null, other_employer: null, exempt: null,
      hra_exempt: null, lta_exempt: null, prof_tax: null, saved123: null, own_nps: null, employer_nps: null,
      health: null, interest: null, tds: null, employer_tax: null, new_regime: null };
    problem = readForm(sheets, form16);
    for (const [key, value] of Object.entries(form16)) if (value != null) labels.add(key);
  } else if (slipTitle.test(text) && !annual.test(text)) {
    kind = "payslip";
    payslip = { month: null, gross: null, cuts: null, net: null, tds: null, pf: null,
      prof_tax: null, basic: null, hra: null };
    if (sheets.slice(1).some(page => slipTitle.test(join(page)))) details.more = true;
    problem = readSlip(first, payslip, labels);
  }
  details.labels = [...labels];
  return { kind, ok: !problem, problem, details, payslip, form16 };
}
