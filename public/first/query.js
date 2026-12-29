import { grouped } from "./lists.js";
import { nameOf, normalise, sortRow } from "./sort.js";

function monthOf(date) {
  return date.slice(0, 7);
}

function shift(month, offset) {
  const [year, number] = month.split("-").map(Number);
  return new Date(Date.UTC(year, number - 1 + offset, 1)).toISOString().slice(0, 7);
}

function daysFrom(date, days) {
  const d = new Date(date + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : Math.round((sorted[middle - 1] + sorted[middle]) / 2);
}

function included(category) {
  return !["saving", "refund"].includes(category);
}

function entries(rows, learnt, today) {
  return rows.filter(row => row.date <= today).map(row => ({
    row, category: sortRow(row, learnt), name: nameOf(row),
  }));
}

function add(totals, key, amount) {
  totals[key] = (totals[key] ?? 0) + amount;
}

function monthly(items, today) {
  if (!items.length) return [];
  const dates = items.map(item => item.row.date).sort();
  const first = dates[0];
  const last = dates.at(-1);
  const months = new Map();
  // Only the span between the first and last dated entries is known.
  for (let month = monthOf(first); month <= monthOf(last); month = shift(month, 1)) {
    const end = daysFrom(shift(month, 1) + "-01", -1);
    const whole = first <= month + "-01" && last >= end && end < today;
    months.set(month, { month, whole, in: 0, out: 0, by_category: {} });
  }
  for (const { row, category } of items) {
    const m = months.get(monthOf(row.date));
    add(m.by_category, category, row.out + row.in);
    if (included(category)) {
      m.out += row.out;
      m.in += row.in;
    }
  }
  return [...months.values()];
}

function changes(months) {
  if (months.length < 2) return [];
  const [a, b] = months.slice(-2).map(m => m.by_category);
  const result = [];
  for (const category of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (!included(category) || ["salary", "interest", "other_in"].includes(category)) continue;
    const previous = a[category] ?? 0;
    const current = b[category] ?? 0;
    if (previous !== current) result.push({ category, previous, current, change: current - previous });
  }
  return result.sort((a, b) => Math.abs(b.change) - Math.abs(a.change));
}

function similarPayments(payments, months) {
  const byMonth = grouped(payments, p => p.month);
  if (byMonth.size !== months.length) return [];
  const used = new Set();
  const result = [];
  for (const first of byMonth.get(months[0].month)) {
    const series = [first];
    let low = first.amount, high = first.amount;
    let early = first.day, late = first.day;
    for (const { month } of months.slice(1)) {
      const candidates = byMonth.get(month).filter(p =>
        !used.has(p) && Math.max(p.day, late) - Math.min(p.day, early) <= 3 &&
        Math.max(p.amount, high) * 10 <= Math.min(p.amount, low) * 11);
      if (!candidates.length) break;
      const [next] = candidates.sort((a, b) =>
        Math.abs(a.amount - first.amount) - Math.abs(b.amount - first.amount) ||
        Math.abs(a.day - first.day) - Math.abs(b.day - first.day));
      series.push(next);
      low = Math.min(low, next.amount);
      high = Math.max(high, next.amount);
      early = Math.min(early, next.day);
      late = Math.max(late, next.day);
    }
    if (series.length === months.length) {
      series.forEach(p => used.add(p));
      result.push({ amount: median(series.map(p => p.amount)), day: median(series.map(p => p.day)) });
    }
  }
  return result;
}

function recurring(items, months) {
  if (months.length < 2) return [];
  const whole = new Set(months.map(m => m.month));
  const groups = new Map();
  for (const item of items) {
    const { row, name, category } = item;
    if (!whole.has(monthOf(row.date)) || !included(category) || !name) continue;
    const direction = row.out ? "out" : "in";
    const key = direction + "/" + category + "/" + normalise(name);
    if (!groups.has(key)) groups.set(key, { name, category, direction, payments: [] });
    groups.get(key).payments.push({ day: Number(row.date.slice(-2)), month: monthOf(row.date), amount: row[direction] });
  }
  const result = [];
  for (const { payments, ...info } of groups.values()) {
    for (const payment of similarPayments(payments, months)) result.push({ ...info, ...payment });
  }
  return result.sort((a, b) => b.amount - a.amount);
}

function pageAmounts(items, whole, balance) {
  const page = { in_savings: balance };
  if (!whole.length) return page;

  const byMonth = new Map(whole.map(m => [m.month, {
    comes_in: m.in, own_costs: m.out, sent_home: 0, emi: 0, already_saving: 0,
  }]));
  for (const { row, category } of items) {
    const month = byMonth.get(monthOf(row.date));
    if (!month) continue;
    if (category === "saving") month.already_saving += row.out;
    if (category === "home") month.sent_home += row.out;
    if (category === "loan") month.emi += row.out;
  }
  const amounts = [...byMonth.values()];
  for (const m of amounts) m.own_costs -= m.sent_home + m.emi;
  for (const key of Object.keys(amounts[0])) page[key] = median(amounts.map(m => m[key]));
  return page;
}

export function overview(rows, learnt, today) {
  const items = entries(rows, learnt, today);
  const months = monthly(items, today);
  const whole = months.filter(m => m.whole);
  const typical = whole.length ? {
    in: median(whole.map(m => m.in)),
    out: median(whole.map(m => m.out)),
  } : null;
  const by_category = {};
  const charges = { rows: [], total: 0 };
  for (const { row, category } of items) {
    add(by_category, category, row.out + row.in);
    if (category === "fees") {
      charges.rows.push(row);
      charges.total += row.out;
    }
  }
  const latest = items.reduce((last, { row }) => !last || row.date >= last.date ? row : last, null);
  const latest_balance = latest?.balance ?? null;
  return {
    months, typical, by_category, repeats: recurring(items, whole), charges, biggest: changes(whole),
    latest_balance, for_page: pageAmounts(items, whole, latest_balance),
  };
}

function range(period, today, offset) {
  if (period.kind === "last_days") {
    if (!Number.isSafeInteger(period.days) || period.days <= 0) return null;
    const to = daysFrom(today, -offset * period.days);
    return { from: daysFrom(to, 1 - period.days), to };
  }
  let month = monthOf(today);
  if (period.kind === "month") {
    if (!/^\d{4}-(0[1-9]|1[012])$/.test(period.month)) return null;
    month = period.month;
  } else if (period.kind === "last_month") month = shift(month, -1);
  else if (period.kind !== "this_month") return null;
  const target = shift(month, -offset);
  return { from: target, to: target };
}

function inRange(row, period) {
  if (!period?.from) return false;
  const date = row.date.slice(0, period.from.length);
  return date >= period.from && date <= period.to;
}

function ranges(items, today, period, compare) {
  if (period.kind !== "all") {
    return [range(period, today, 0), compare ? range(period, today, 1) : null];
  }
  if (compare) {
    return monthly(items, today).filter(m => m.whole).slice(-2).reverse()
      .map(({ month }) => ({ from: month, to: month }));
  }
  const dates = items.map(item => item.row.date).sort();
  return [{ from: dates[0] ?? null, to: dates.at(-1) ?? null }];
}

export function runQuery(query, rows, learnt, today) {
  const { category, direction = "out", op, period = { kind: "all" } } = query;
  const words = normalise([query.words].flat().join(" ")).split(" ").filter(Boolean);
  const items = entries(rows, learnt, today);
  const byCategory = category && category !== "any";
  const selected = items.filter(item => {
    if (!item.row[direction]) return false;
    if (byCategory && item.category !== category) return false;
    if (!byCategory && !words.length && !included(item.category)) return false;
    const name = normalise(item.name).split(" ");
    return words.every(word => name.includes(word));
  }).map(item => item.row);

  const [currentRange, previousRange] = ranges(items, today, period, op === "compare");
  const span = { from: previousRange?.from ?? currentRange?.from ?? null, to: currentRange?.to ?? null };
  const result = selected.filter(row => inRange(row, span));
  const answer = { rows: result, period: span };
  const sum = list => list.reduce((total, row) => total + row[direction], 0);
  switch (op) {
    case "list": return answer;
    case "count": return { ...answer, count: result.length };
    case "total": return { ...answer, total: sum(result) };
    case "biggest": return { ...answer, biggest: result.reduce((best, row) =>
      !best || row[direction] > best[direction] ? row : best, null) };
    case "compare": {
      const previous = previousRange ? sum(result.filter(row => inRange(row, previousRange))) : null;
      const current = currentRange ? sum(result.filter(row => inRange(row, currentRange))) : null;
      return { ...answer, now: currentRange, previous, current, change: previous === null ? null : current - previous };
    }
    default: return { ...answer, problem: "unknown_op" };
  }
}

/** Interest that the bank paid in a tax year, with the days the statement covers of it. Null if there is none. */
export function interestIn(rows, learnt, year) {
  const start = Number(year.slice(0, 4));
  const [from, to] = [`${start}-04-01`, `${start + 1}-03-31`];
  const inYear = rows.filter(row => row.date >= from && row.date <= to);
  const amount = inYear.filter(row => sortRow(row, learnt) === "interest").reduce((total, row) => total + row.in, 0);
  if (!amount) return null;
  const dates = inYear.map(row => row.date).sort();
  return { amount, from: dates[0], to: dates[dates.length - 1] };
}
