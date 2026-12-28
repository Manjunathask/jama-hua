class StatementError extends Error {}

function requireValue(condition, problem) {
  if (!condition) throw new StatementError(problem);
}

const middle = word => (word.x1 + word.x2) / 2;
const height = word => word.y2 - word.y1;
const join = words => words.map(w => w.text).join(" ");

function linesOf(page) {
  requireValue(Array.isArray(page?.words), "bad_page");
  const words = [];
  for (const w of page.words) {
    requireValue(typeof w?.text === "string" && [w.x1, w.y1, w.x2, w.y2].every(Number.isFinite), "bad_word");
    const text = w.text.trim().replace(/\s+/g, " ");
    if (text) words.push({ ...w, text, y: (w.y1 + w.y2) / 2 });
  }
  const lines = [];
  for (const word of words.sort((a, b) => a.y - b.y)) {
    let line = lines.at(-1);
    if (!line || word.y - line.y > Math.max(0.002, height(word) * 0.45)) {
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

function heading(text) {
  const label = text.toLowerCase().replace(/[^\w]+/g, " ").trim();
  if (/\b(date|dt)\b/.test(label)) return /\bvalue\b/.test(label) ? "value" : "date";
  if (/\b(cheque|chq|ref|reference|branch|instrument|mode|init|id|type)\b/.test(label)) return "ignore";
  if (/\b(narration|description|particulars|details|remarks)\b/.test(label)) return "text";
  if (/\b(balance|bal)\b/.test(label)) return "balance";
  const debit = /\b(withdrawals?|debits?)\b/.test(label);
  const credit = /\b(deposits?|credits?)\b/.test(label);
  if (debit && credit) return "amount";
  if (debit || /^dr( amt| amount)?$/.test(label)) return "out";
  if (credit || /^cr( amt| amount)?$/.test(label)) return "in";
  if (/^(dr cr|cr dr)$/.test(label)) return "direction";
  if (/\b(amount|amt)\b/.test(label)) return "amount";
  if (/^(sr|sl|s no|serial)\b/.test(label) || text === "#") return "serial";
}

function extend(cell, word) {
  cell.text += " " + word.text;
  cell.x1 = Math.min(cell.x1, word.x1);
  cell.x2 = Math.max(cell.x2, word.x2);
}

// "Value" and "Date" name one column, even when the words stand far apart.
const opener = /^(value|txn|tran|trans|transaction|posting|post|init|cheque|chq|ref|reference|branch|closing|available|withdrawals?|deposits?|debits?|credits?|serial|sr|sl|s)\W*$/i;
const closer = /^\W*(date|dt|type|id|details|code|br|no|number|amt|amount|balance|bal|remarks)\b\W*$/i;

function headingParts(words) {
  const parts = [];
  for (const word of words) {
    const prev = parts.at(-1);
    const gap = prev && word.x1 - prev.x2;
    const pair = prev && opener.test(prev.text) && closer.test(word.text);
    const key = heading(word.text);
    const separate = prev && !pair && heading(prev.text) && key && key !== "amount" &&
      !/^\(/.test(word.text) && !/\/$/.test(prev.text);
    if (prev && !separate && gap <= height(word) * (pair ? 3.2 : 1.15)) extend(prev, word);
    else parts.push({ ...word });
  }
  return parts;
}

function alignment(a, b) {
  return Math.min(Math.abs(a.x1 - b.x1), Math.abs(a.x2 - b.x2), Math.abs(middle(a) - middle(b)));
}

function header(lines, index, details) {
  const parts = [];
  for (let end = index; end < lines.length && end < index + 3; end++) {
    const line = lines[end];
    if (/\d/.test(line.text) || !/\b(date|dt|txn|tran|transaction|value|particulars|description|remarks|narration|details|debit|credit|deposits?|withdrawals?|balance|amount|inr|amt|cheque|number)\b/i.test(line.text)) break;
    const above = [...parts];
    for (const part of headingParts(line.words)) {
      const nearest = [...above].sort((a, b) => alignment(a, part) - alignment(b, part))[0];
      if (nearest && alignment(nearest, part) < 0.022) extend(nearest, part);
      else parts.push(part);
    }
    const columns = parts.map(p => ({ ...p, key: heading(p.text) })).filter(c => c.key).sort((a, b) => a.x1 - b.x1);
    const keys = columns.map(c => c.key);
    if (!keys.includes("date")) continue;
    if (keys.length > details.headings.length) details.headings = [...new Set(keys)];
    const separate = keys.includes("out") && keys.includes("in");
    if (!keys.includes("text") || !keys.includes("balance") || !(separate || keys.includes("amount"))) continue;
    const layout = separate ? (/withdraw/i.test(join(columns)) ? "withdrawal" : keys.includes("value") ? "value_date" : "debit")
      : keys.includes("serial") ? "serial" : "amount";
    const active = columns.filter(c => !separate || c.key !== "amount");
    return { layout, columns: active, end };
  }
}

const datePattern = /^(\d{1,2})[\s./-]+(\d{1,2}|[a-z]{3})[\s./-]+(\d{4}|\d{2})(?:\s+\d{1,2}:\d{2}(?::\d{2})?\s*(?:am|pm)?)?$/i;
const shortDate = /^\d{1,2}\s+[a-z]{3}$/i;
const time = /^\d{1,2}:\d{2}(?::\d{2})?\s*(?:am|pm)?$/i;
const monthNames = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

function dateOf(text) {
  const parts = datePattern.exec(text);
  requireValue(parts, "bad_date");
  const day = Number(parts[1]);
  const month = Number(parts[2]) || monthNames.indexOf(parts[2].toLowerCase()) + 1;
  const year = Number(parts[3]) + (parts[3].length === 2 ? 2000 : 0);
  const iso = new Date(Date.UTC(year, month - 1, day)).toISOString().slice(0, 10);
  requireValue(Number(iso.slice(5, 7)) === month && Number(iso.slice(-2)) === day, "bad_date");
  return iso;
}

function money(text) {
  if (!text) return null;
  const value = text.replace(/^(?:₹|rs\.?|inr)\s*/i, "");
  const parts = /^([+-]?)\s*(\d+|\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})+,\d{3})(?:\.(\d{1,2}))?(?:\s*(?:\((dr|cr)\.?\)|(dr|cr))\.?)?$/i.exec(value);
  if (!parts) return null;
  const marker = (parts[4] || parts[5])?.toLowerCase();
  const sign = marker ? (marker === "dr" ? -1 : 1) : parts[1] ? (parts[1] === "-" ? -1 : 1) : 0;
  if ((sign === 1 && parts[1] === "-") || (sign === -1 && parts[1] === "+")) return null;
  const amount = Number(parts[2].replaceAll(",", "")) * 100 + Number((parts[3] || "").padEnd(2, "0"));
  if (!Number.isSafeInteger(amount)) return null;
  return { amount, sign, value: sign < 0 ? -amount : amount };
}

function fragments(words) {
  const parts = [];
  for (const word of words) {
    const prev = parts.at(-1);
    const near = prev && word.x1 - prev.x2 <= height(word) * 1.2;
    const combined = near && prev.text + " " + word.text;
    if (near && (datePattern.test(combined) || /^\d{1,2} [a-z]{3}$/i.test(combined) ||
      time.test(combined) || money(combined))) extend(prev, word);
    else parts.push({ ...word });
  }
  return parts;
}

function cellsOf(words, columns) {
  const cells = {};
  const name = columns.find(c => c.key === "text");
  const after = columns[columns.indexOf(name) + 1];
  let previous;
  for (const word of fragments(words)) {
    let col = columns.reduce((a, b) => alignment(a, word) <= alignment(b, word) ? a : b);
    // Between its heading and the next one, everything that is not an amount is narration.
    const under = word.x1 > name.x1 - 0.012 && (!after || word.x1 < after.x1 - 0.005);
    const continuation = previous && word.x1 - previous.x2 <= height(word) * 1.2 && (!after || word.x1 < after.x1 - 0.005);
    if (((under || continuation) && !money(word.text)) || Math.abs(word.x1 - name.x1) < 0.012) col = name;
    previous = col === name ? word : null;
    let key = col.key;
    if (key === "out" || key === "in") {
      const other = columns.find(c => c.key === (key === "out" ? "in" : "out"));
      if (other && Math.abs(alignment(other, word) - alignment(col, word)) < 0.004) key = "amount";
    }
    cells[key] = cells[key] ? cells[key] + " " + word.text : word.text;
  }
  if (cells.date) {
    const withoutSerial = cells.date.replace(/^\d+[.)]?\s+/, "");
    if (datePattern.test(withoutSerial) || shortDate.test(withoutSerial)) cells.date = withoutSerial;
  }
  return cells;
}

function balanceOf(cells, columns) {
  const sign = columns.at(-1).key === "direction" ? cells.direction : "";
  if (!cells.balance) return;
  const whole = money(cells.balance + (sign || ""));
  if (whole) return whole.value;
  // Some banks print a branch number behind the balance, without a heading of its own.
  const words = cells.balance.split(" ");
  for (let end = words.length - 1; end > 0; end--) {
    const first = money(words.slice(0, end).join(" "));
    if (first && /\.\d\d/.test(cells.balance)) return first.value;
  }
}

function transaction(cells, table, page) {
  const date = dateOf(cells.date);
  const balance = balanceOf(cells, table.columns);
  requireValue(balance != null, "missing_balance");
  const amounts = [];
  for (const key of ["out", "in", "amount"]) {
    let text = cells[key];
    if (!text || /^[-–—]+$/.test(text)) continue;
    if (key === "amount" && table.columns.at(-1).key !== "direction") text += cells.direction || "";
    const parsed = money(text);
    requireValue(parsed, "bad_amount");
    const sign = parsed.sign || (key === "out" ? -1 : key === "in" ? 1 : 0);
    if (parsed.amount) amounts.push({ amount: parsed.amount, sign });
  }
  requireValue(amounts.length === 1, "bad_amount");
  return { date, ...amounts[0], balance, page };
}

function attachText(lines) {
  const anchors = lines.flatMap((line, i) => line.row ? [i] : []);
  let start = 0;
  return anchors.map((anchor, i) => {
    const next = anchors[i + 1];
    let end = lines.length;
    // The largest space between dates usually separates their narration blocks.
    if (next !== undefined) {
      const mid = (lines[anchor].y + lines[next].y) / 2;
      let largest = 0;
      for (let j = anchor + 1; j <= next; j++) {
        const gap = lines[j].y - lines[j - 1].y;
        if (gap > largest + 0.001 || (gap >= largest - 0.001 && lines[j - 1].y <= mid)) {
          largest = gap;
          end = j;
        }
      }
    }
    const { row, size } = lines[anchor];
    const nearby = (j, step) => Math.abs(lines[j].size - size) <= size * 0.3 &&
      Math.abs(lines[j].y - lines[j + step].y) <= size * 2.8;
    let left = anchor, right = anchor;
    while (left > start && nearby(left - 1, 1)) left--;
    while (right + 1 < end && nearby(right + 1, -1)) right++;
    const text = lines.slice(left, right + 1)
      .map(l => l.text).filter(Boolean).join(" ").slice(0, 200);
    start = end;
    return { ...row, text };
  });
}

function summaryKey(label) {
  if (/opening/i.test(label)) return "opening";
  if (/closing/i.test(label)) return "closing";
  if (/count/i.test(label)) return /^d/i.test(label) ? "debits" : "credits";
  return /debit|withdrawal/i.test(label) ? "out" : "in";
}

function summaryLine(lines, i, checks) {
  const text = lines[i].text;
  const labels = [...text.matchAll(/\b(?:(?:opening|closing)\s+(?:balance|bal)|(?:dr|cr|debit|credit)\s*count|(?:total\s+)?(?:withdrawals?|deposits?|debits?|credits?)(?:\s+(?:amount|amt))?)\b/gi)];
  if (!labels.length) return 1;
  let values = labels.map((label, j) =>
    text.slice(label.index + label[0].length, labels[j + 1]?.index).replace(/^[\s:.]+/, "").trim());
  const inline = values.some(Boolean);
  if (!inline) {
    values = lines[i + 1]?.text.match(/(?:(?:INR|₹|Rs\.?)\s+)?\S+(?:\s+\(?(?:dr|cr)\.?\)?)?/gi);
    if (values?.length !== labels.length || !values.every(v => money(v))) return 1;
  }
  for (const [j, label] of labels.entries()) {
    const key = summaryKey(label[0]);
    const parsed = money(values[j]);
    if (!parsed) continue;
    if (key === "debits" || key === "credits") {
      if (/^\d+$/.test(values[j])) checks.push({ [key]: Number(values[j]) });
    } else checks.push({ [key]: key === "in" || key === "out" ? parsed.amount : parsed.value });
  }
  return inline ? 1 : 2;
}

function totalLine(text, cells, columns, checks, totals) {
  const page = /^page/i.test(text);
  const total = {};
  for (const key of ["in", "out"]) {
    const parsed = money(cells[key]);
    if (parsed) total[key] = parsed.amount;
  }
  if (cells.amount) {
    const pair = cells.amount.match(/^(.+?dr\.?\)?)\s+(.+?cr\.?\)?)$/i);
    if (pair && money(pair[1]) && money(pair[2])) {
      total.out = money(pair[1]).amount;
      total.in = money(pair[2]).amount;
    }
  }
  const balance = balanceOf(cells, columns);
  if (balance != null) total[page ? "end" : "closing"] = balance;
  if (Object.keys(total).length) (page ? totals : checks).push(total);
}

function checkpoint(text, cells, table, checks, totals) {
  const label = datedLine(cells) ? cells.text || "" : text;
  if (/^(?:opening|closing) bal(?:ance)?\b/i.test(label)) {
    const balance = balanceOf(cells, table.columns);
    if (balance != null) checks.push({ [/^opening/i.test(label) ? "opening" : "closing"]: balance });
    return true;
  }
  if (/^(?:balance )?[bc]\s*\/\s*f\b/i.test(label)) {
    const balance = balanceOf(cells, table.columns);
    if (balance != null) totals.push({ [/^c|^balance c/i.test(label) ? "end" : "start"]: balance });
    return true;
  }
  if (/^(?:page |grand |statement |transaction )?totals?\b/i.test(label)) {
    totalLine(label, cells, table.columns, checks, totals);
    return true;
  }
  return false;
}

const summaryStart = /^(?:statement |account |transaction )?summary\b/i;
const figures = /^(?:opening|closing) bal(?:ance)?\b|^(?:total )?(?:debits?|credits?|withdrawals?|deposits?|dr|cr)\b/i;
const footer = /^(?:\*+\s*closing balance|this is a computer|gst|registered office|regd\.? office|legends?|end of statement|reward points|account (?:number|no|details)|currency\b)/i;
const pageNumber = /\bpage\s*(?:no\.?\s*)?[:#]?\s*(\d+)(?:\s*(?:of|\/)\s*(\d+))?\b/i;

function datedLine(cells) {
  return datePattern.test(cells.date) || shortDate.test(cells.date);
}

function hasAmount(cells) {
  return [cells.out, cells.in, cells.amount].some(v => v && !/^[-–—]+$/.test(v) && money(v)?.amount !== 0);
}

function completeDate(cells, next, table) {
  if (!next || (!shortDate.test(cells.date) && cells.balance)) return false;
  const below = cellsOf(next.words, table.columns);
  if (shortDate.test(cells.date) && /^\d{2,4}$/.test(below.date)) cells.date += " " + below.date;
  else if (!time.test(below.date)) return false;
  if (!below.balance || cells.balance) return false;
  requireValue(!hasAmount(cells) || !hasAmount(below), "bad_amount");
  const text = [cells.text, below.text].filter(Boolean).join(" ");
  Object.assign(cells, below, { date: cells.date, text });
  return true;
}

function readPage(page, state) {
  const { details, checks } = state;
  const lines = linesOf(page);
  const body = [];
  const totals = [];
  let summary = false;
  for (let i = 0; i < lines.length; i++) {
    const { words, text, y } = lines[i];
    const label = !/^\d/.test(text) && pageNumber.exec(text);
    if (label) {
      state.labels.push({ page: details.page, number: +label[1], count: Number(label[2]) });
      continue;
    }
    if (footer.test(text)) continue;
    const found = header(lines, i, details);
    if (found) {
      requireValue(!state.table || state.table.layout === found.layout, "unknown_layout");
      state.table = found;
      details.headings = [...new Set(found.columns.map(c => c.key))];
      i = found.end;
      summary = false;
      continue;
    }
    const { table } = state;
    const title = summaryStart.test(text);
    if (title) summary = true;
    if (title || figures.test(text) || (summary && !/\d/.test(text))) {
      i += summaryLine(lines, i, checks) - 1;
      continue;
    }
    if (/^(?:(?:txn|transaction|trans?|value) )?date\b(?!\s*(?:of|:|range|\d))/i.test(text) && words.length > 1) {
      throw new StatementError("unknown_layout");
    }
    if (!table) continue;
    const cells = cellsOf(words, table.columns);
    const dated = datedLine(cells);
    if ((!dated || !hasAmount(cells)) && checkpoint(text, cells, table, checks, totals)) continue;
    const amount = cells.out || cells.in || cells.amount;
    const size = height(words[0]);
    if (dated) {
      details.rows_seen++;
      if (completeDate(cells, lines[i + 1], table)) i++;
      const row = transaction(cells, table, details.page);
      body.push({ y, row, size, text: cells.text });
    } else if (!summary && amount && cells.balance && (money(cells.balance) || money(amount))) {
      throw new StatementError("bad_date");
    } else if (cells.text && !summary && !amount && !cells.balance && (!cells.date || time.test(cells.date) || /^\d{4}$/.test(cells.date))) {
      body.push({ y, size, text: cells.text });
    }
  }
  return { rows: attachText(body), totals };
}

function totalsAgree(checks, rows, opening, reverse) {
  const closing = rows.at(-1).balance;
  const amounts = {
    opening, closing, start: reverse ? closing : opening, end: reverse ? opening : closing,
    out: 0, in: 0, debits: 0, credits: 0,
  };
  for (const row of rows) {
    amounts.out += row.out;
    amounts.in += row.in;
    if (row.out) amounts.debits++;
    if (row.in) amounts.credits++;
  }
  return checks.every(check => Object.keys(check).every(key => check[key] === amounts[key]));
}

function rupees(paise) {
  return Math.sign(paise) * Math.round(Math.abs(paise) / 100) || 0;
}

function reconcile(tables, checks, reverse, details) {
  const ordered = reverse ? [...tables].reverse() : tables;
  const first = reverse ? ordered[0].rows.at(-1) : ordered[0].rows[0];
  const edge = reverse ? "end" : "start";
  const printed = checks.find(c => "opening" in c)?.opening ?? ordered[0].totals.find(c => edge in c)?.[edge];
  if (printed == null && !first.sign) return null;
  const opening = printed ?? first.balance - first.amount * first.sign;
  if (!Number.isSafeInteger(opening)) return null;
  const rows = [];
  let previous = opening;
  for (const table of ordered) {
    const start = previous;
    const page = [];
    for (const row of reverse ? [...table.rows].reverse() : table.rows) {
      const { date, text, balance } = row;
      const change = balance - previous;
      if (Math.abs(change) !== row.amount || date < rows.at(-1)?.date) {
        details.page = row.page;
        return null;
      }
      const result = { date, text, out: Math.max(0, -change), in: Math.max(0, change), balance, page: row.page };
      rows.push(result);
      page.push(result);
      previous = balance;
    }
    if (!totalsAgree(table.totals, page, start, reverse)) {
      details.page = page[0].page;
      return null;
    }
  }
  if (!totalsAgree(checks, rows, opening, reverse)) return null;
  return {
    opening: rupees(opening), opening_derived: printed == null, closing: rupees(previous),
    rows: rows.map(row => ({ ...row, out: rupees(row.out), in: rupees(row.in), balance: rupees(row.balance) })),
  };
}

function checkPageNumbers({ labels, details }, tables) {
  const numbered = new Set(labels.map(label => label.page));
  const required = new Set(tables.map(t => t.rows[0].page));
  const total = labels.find(label => label.count)?.count;
  let previous = 0, number = 0;
  // Covers and inserts may be outside the bank's numbering.
  for (const label of labels) {
    details.page = label.page;
    let minimum = 0;
    for (let i = previous + 1; i <= label.page; i++) {
      if (required.has(i) || numbered.has(i)) minimum++;
    }
    const gap = label.number - number;
    requireValue(gap >= minimum && gap <= label.page - previous, "page_order");
    if (label.count) requireValue(label.count === total, "page_order");
    previous = label.page;
    number = label.number;
  }
  if (total) {
    const remaining = tables.filter(t => t.rows[0].page > previous).length;
    requireValue(total >= number + remaining && total <= number + details.pages - previous, "page_order");
  }
}

function parse(pages, details) {
  requireValue(Array.isArray(pages) && pages.length, "empty_statement");
  const state = { checks: [], labels: [], details };
  const tables = [];
  const signatures = new Set();
  for (const [i, page] of pages.entries()) {
    details.page = i + 1;
    const table = readPage(page, state);
    if (!table.rows.length) continue;
    const signature = JSON.stringify(table.rows.map(({ page, ...row }) => row));
    requireValue(!signatures.has(signature), "duplicate_page");
    signatures.add(signature);
    tables.push(table);
  }
  requireValue(tables.length, "unknown_layout");
  checkPageNumbers(state, tables);
  const first = tables[0].rows[0];
  const last = tables.at(-1).rows.at(-1);
  for (const reverse of [false, true]) {
    if (reverse ? first.date < last.date : first.date > last.date) continue;
    const result = reconcile(tables, state.checks, reverse, details);
    if (result) {
      details.page = pages.length;
      return { ok: true, layout: state.table.layout, ...result, problem: null, details };
    }
  }
  throw new StatementError("balance_mismatch");
}

export function readStatement(pages) {
  const details = { page: 0, headings: [], pages: Array.isArray(pages) ? pages.length : 0, rows_seen: 0 };
  try {
    return parse(pages, details);
  } catch (error) {
    if (!(error instanceof StatementError)) throw error;
    return { ok: false, layout: null, rows: [], opening: null, closing: null, opening_derived: null, problem: error.message, details };
  }
}
