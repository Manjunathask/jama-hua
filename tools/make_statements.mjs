import { mkdirSync, mkdtempSync, writeFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { execFileSync } from "node:child_process";

const root = fileURLToPath(new URL("../", import.meta.url));
const pagesDir = join(root, "tests/first/pages");
const samplesDir = join(root, "public/first/samples");
const args = process.argv.slice(2);
const fixtures = args.includes("--fixtures");
const print = !fixtures && args.includes("--print");
const destination = args.find(arg => !arg.startsWith("--"));
const folder = fixtures ? pagesDir : destination ? resolve(destination) : mkdtempSync(join(tmpdir(), "namoona-"));
const chrome = process.env.CHROME || "C:/Program Files/Google/Chrome/Application/chrome.exe";
const opening = 12600;
const months = ["Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const width = 595;
const height = 842;
const size = 8;
const perPage = 16;

function transactions() {
  const rows = [];
  let balance = opening;
  for (let m = 0; m < months.length; m++) {
    const last = [31, 31, 30, 31, 30, 31][m];
    function post(day, text, amount) {
      const ref = "NX" + (67001 + rows.length * 13);
      balance += amount;
      rows.push({ day: String(day).padStart(2, "0"), month: m, text: text.replace("#", ref),
        amount, balance, number: rows.length + 1 });
    }
    function upi(day, name, amount) {
      post(day, "UPI/DR/#/ " + name, -amount);
    }
    post(1, "NEFT/CR/#/ Namoona Software / Salary", 50000);
    upi(2, "HOUSE RENT", 13500);
    upi(3, "Amma", 9000);
    upi(4, "NAMMA METRO", 500);
    upi(5, "SRI TEA SHOP", 30 + 2 * m);
    post(5, "ACH/DR/NETFLIX/#", -199);
    upi(6, "SWIGGY", 250 + 19 * m);
    upi(7, "D MART", 1650 + 66 * m);
    post(8, "ATM WDL/#", -2000);
    upi(9, "Ravi", 250 + m * 15);
    upi(10, "LAKSHMI BAKERY", 70 + m * 5);
    upi(10, "UBER", 160 + m * 9);
    upi(11, "ZOMATO", 310 + 12 * m);
    upi(12, "JIO RECHARGE", 299);
    upi(13, "CHAI POINT", 89 + m * 3);
    upi(14, "BLINKIT", 620 + 7 * m);
    post(15, "CARD/DR/#/SPOTIFY", -119);
    upi(16, "NAMMA METRO", 300 + m * 50);
    upi(17, "SRI TEA SHOP", 40 + m * 5);
    upi(18, "SWIGGY", 340 + 20 * m);
    if (m === 2) post(19, "NACH AUTOPAY FAILED / Return charge / #", -295);
    else upi(19, "Sana", 450 + 30 * m);
    upi(20, "BIGBASKET", 760 + 15 * m);
    upi(21, "OLA CABS", 240 + 17 * m);
    upi(22, "CHAAT SNACKS", 60 + m * 8);
    if (m === 3) post(23, "UPI/CR/#/ SWIGGY / REFUND", 400);
    else post(23, "POS/#/APOLLO PHARMACY", -190 - 40 * m);
    upi(24, "ZOMATO", 240 + 30 * m);
    upi(25, "KIRANA STORE", 420 + 16 * m);
    upi(26, "RAPIDO", 98 + 7 * m);
    upi(27, "LAKSHMI BAKERY", 150 + m * 10);
    upi(28, "SWIGGY", 260 + m * 35);
    post(29, "SMS CHARGE", -15);
    if (m === 2 || m === 5) post(last, "SB INTEREST CREDIT", m === 2 ? 184 : 382);
    else upi(last, "SRI TEA SHOP", 40 + m * 4);
  }
  return rows;
}

const layouts = [
  { id: "withdrawal", headings: ["Date", "Narration", "Withdrawal", "Deposit", "Balance"],
    date: (d, n) => d + "/" + n + "/26" },
  { id: "debit", headings: ["Txn Date", "Description", "Debit", "Credit", "Running Balance"],
    date: (d, n) => d + "-" + n + "-2026", reverse: true, signed: true },
  { id: "value_date", headings: ["Trans Date", "Value Date", "Particulars", "Debit Amount", "Credit Amount", "Balance"],
    date: (d, n, month) => d + " " + month + " 2026", valueDate: true },
  { id: "amount", headings: ["Date", "Details", "Amount (Dr/Cr)", "Balance"],
    date: (d, n, month) => d + "-" + month + "-26", single: true, signed: true },
  { id: "serial", headings: ["Sr No", "Date", "Remarks", "Amount", "Balance"],
    date: (d, n) => d + "/" + n + "/26", single: true, serial: true, reverse: true, derive: true },
];

function money(value) {
  return Math.abs(value).toLocaleString("en-IN") + ".00";
}

function totals(rows) {
  let debit = 0;
  let credit = 0;
  for (const { amount } of rows) {
    if (amount < 0) debit -= amount;
    else credit += amount;
  }
  return [money(debit), money(credit)];
}

function sheet() {
  const words = [];
  const elements = [];
  function cell(x, y, text, right = false, font = size, bold = false) {
    const length = text.length * font * 0.6;
    if (right) x -= length;
    const word = { text, x1: x / width, y1: y / height, x2: (x + length) / width, y2: (y + font) / height };
    for (const key of ["x1", "x2", "y1", "y2"]) word[key] = +word[key].toFixed(6);
    words.push(word);
    elements.push(`<span style="left:${x}pt;top:${y}pt;font-size:${font}pt;font-weight:${bold ? 700 : 400}">${text}</span>`);
  }
  function rule(y) {
    elements.push(`<hr style="top:${y}pt">`);
  }
  return { words, elements, cell, rule };
}

function balanceText(n, layout) {
  return money(n) + (layout.signed ? " Cr" : "");
}

function pageHeader({ cell, rule }, layout, index, count, first, dateX, nameX) {
  const columns = [dateX, nameX, 390, 476, 571];
  if (layout.valueDate) columns.splice(1, 0, 94);
  if (layout.single) columns.splice(2, 1);
  if (layout.serial) columns.unshift(24);
  cell(24, 20, "Namoona Bank", false, 15, true);
  cell(571, 23, "SAMPLE - MADE UP - NOT A REAL DOCUMENT", true, 10, true);
  cell(24, 53, "Asha R", false, 11, true);
  cell(571, 54, "Savings statement   01 Jul 2026 - 31 Dec 2026", true, 9);
  cell(24, 73, "Currency   INR");
  cell(571, 73, "Page " + (index + 1) + " of " + count, true);
  rule(95);
  layout.headings.forEach((label, i) => cell(columns[i], 104, label, columns[i] > nameX, size, true));
  rule(120);
  if (index || !layout.derive || layout.reverse) {
    cell(nameX, 129, index ? "B/F" : layout.reverse ? "Closing Balance" : "Opening Balance");
    cell(571, 129, balanceText(layout.reverse ? first.balance : first.balance - first.amount, layout), true);
  }
}

function drawRow(cell, layout, row, i, index, dateX, nameX) {
  const y = 157 + i * 34;
  const month = String(row.month + 7).padStart(2, "0");
  const date = layout.date(row.day, month, months[row.month]);
  if (layout.serial) cell(24, y, String(index * perPage + i + 1));
  cell(dateX, y, date);
  if (layout.valueDate) cell(94, y, date);
  const parts = row.text.split(/(?<=\/) /);
  const wrap = parts.length > 1 && (row.number % 3 === 1 || row.text.length > 34);
  const lines = wrap ? parts : [row.text];
  const start = lines.length === 3 || (lines.length === 2 && row.number % 2 === 0) ? y - 10 : y;
  lines.forEach((line, j) => cell(nameX, start + j * 10, line));
  const debit = row.amount < 0;
  if (layout.single) {
    const suffix = layout.serial ? (debit ? " DR" : " CR") : (debit ? " (Dr)" : " (Cr)");
    cell(476, y, money(row.amount) + suffix, true);
  } else cell(debit ? 390 : 476, y, money(row.amount), true);
  cell(571, y, balanceText(row.balance, layout), true);
}

function pageTotals({ cell, rule }, layout, rows, nameX, end) {
  const last = rows.at(-1);
  rule(698);
  const [debit, credit] = totals(rows);
  cell(nameX, 709, "Page Total");
  if (layout.single) {
    cell(390, 709, debit + " DR", true);
    cell(476, 709, credit + " CR", true);
  } else {
    cell(390, 709, debit, true);
    cell(476, 709, credit, true);
  }
  if (!end || !layout.derive) {
    cell(nameX, 729, !end ? "C/F" : layout.reverse ? "Opening Balance" : "Closing Balance");
    cell(571, 729, balanceText(layout.reverse ? last.balance - last.amount : last.balance, layout), true);
  }
}

function summary({ elements, cell }, layout, all) {
  const [out, income] = totals(all);
  const closing = (layout.reverse ? all[0] : all.at(-1)).balance;
  elements.push('<div class="box"></div>');
  cell(25, 763, "Statement Summary", false, 9, true);
  const labels = ["Opening Balance", "Total Debits", "Total Credits", "Closing Balance"];
  const values = [money(opening), out, income, money(closing)];
  labels.forEach((label, i) => {
    if (!i && layout.derive) return;
    cell(25 + i * 142, 784, label);
    cell(25 + i * 142, 800, values[i]);
  });
}

function drawPage(layout, all, index) {
  const page = sheet();
  const { words, elements, cell } = page;
  const count = all.length / perPage;
  const rows = all.slice(index * perPage, (index + 1) * perPage);
  const nameX = layout.valueDate ? 164 : layout.serial ? 116 : 100;
  const dateX = layout.serial ? 58 : 24;
  const end = index + 1 === count;
  pageHeader(page, layout, index, count, rows[0], dateX, nameX);
  rows.forEach((row, i) => drawRow(cell, layout, row, i, index, dateX, nameX));
  pageTotals(page, layout, rows, nameX, end);
  if (end) summary(page, layout, all);
  return { words, html: "<section>\n" + elements.join("\n") + "\n</section>" };
}

function documentHtml(pages) {
  return `<!doctype html>
<meta charset="utf-8">
<title>Namoona Bank | Asha R</title>
<style>
@page { size: ${width}pt ${height}pt; margin: 0 }
body { margin: 0; color: #132e45; font-family: "Courier New", monospace }
section { position: relative; width: ${width}pt; height: ${height}pt; break-after: page }
section:last-child { break-after: auto }
span { position: absolute; white-space: pre; line-height: 1 }
hr { position: absolute; left: 24pt; right: 24pt; margin: 0; border: none; border-top: .6pt solid #7994a2 }
.box { position: absolute; inset: 752pt 16pt 24pt; border: .6pt solid #7994a2 }
</style>
${pages.map(p => p.html).join("\n")}`;
}

function printPdf(html, pdf) {
  execFileSync(chrome, ["--headless", "--no-pdf-header-footer", "--disable-background-networking",
    "--user-data-dir=" + mkdtempSync(join(tmpdir(), "namoona-chrome-")),
    "--print-to-pdf=" + pdf, pathToFileURL(html).href], { windowsHide: true });
  if (!statSync(pdf).size) throw new Error("empty_pdf");
}

const formats = [
  { id: "a", labels: ["Date", "Narration", "Chq./Ref.No.", "Value Dt", "Withdrawal Amt.", "Deposit Amt.", "Closing Balance"],
    fields: ["date", "text", "ref", "value", "out", "in", "balance"], x: [20, 70, 224, 293, 393, 476, 571] },
  { id: "b", labels: ["S No.", "Value\nDate", "Transaction\nDate", "Cheque\nNumber", "Transaction\nRemarks",
      "Withdrawal\nAmount\n(INR )", "Deposit\nAmount\n(INR )", "Balance\n(INR )"],
    fields: ["serial", "value", "date", "ref", "text", "out", "in", "balance"], x: [14, 47, 103, 165, 206, 420, 490, 570] },
  { id: "c", labels: ["DATE", "MODE", "PARTICULARS", "DEPOSITS", "WITHDRAWALS", "BALANCE"],
    fields: ["date", "mode", "text", "in", "out", "balance"], x: [24, 89, 148, 390, 476, 571] },
  { id: "d", labels: ["Txn\nDate", "Value\nDate", "Description", "Ref No./Cheque No.", "Debit", "Credit", "Balance"],
    fields: ["date", "value", "text", "ref", "out", "in", "balance"], x: [24, 72, 120, 278, 401, 480, 571] },
  { id: "e", labels: ["Date", "Details", "Ref No./Cheque No", "Debit", "Credit", "Balance"],
    fields: ["date", "text", "ref", "out", "in", "balance"], x: [24, 104, 262, 390, 476, 571] },
  { id: "f", labels: ["Tran Date", "Chq No", "Particulars", "Debit", "Credit", "Balance", "Init. Br"],
    fields: ["date", "ref", "text", "out", "in", "balance", "branch"], x: [24, 91, 139, 362, 432, 510, 540] },
  { id: "g", labels: ["#", "TRANSACTION DATE", "VALUE DATE", "TRANSACTION DETAILS", "CHQ / REF NO.", "DEBIT/CREDIT(₹)", "BALANCE(₹)"],
    fields: ["serial", "date", "value", "text", "ref", "amount", "balance"], x: [15, 43, 117, 179, 342, 475, 571] },
  { id: "h", labels: ["Date", "Narration", "Chq/Ref No", "Withdrawal (Dr)/ Deposit (Cr)", "Balance"],
    fields: ["date", "text", "ref", "amount", "balance"], x: [24, 93, 281, 474, 571] },
  { id: "i", labels: ["Txn Date", "Value Date", "Cheque No.", "Description", "Branch Code", "Debit", "Credit", "Balance"],
    fields: ["date", "value", "ref", "text", "branch", "out", "in", "balance"], x: [18, 73, 135, 180, 337, 423, 492, 571] },
  { id: "j", reverse: true, labels: ["S.No", "DATE", "VALUE DATE", "NARRATION", "CHQ.NO.", "WITHDRAWAL (DR)", "DEPOSIT (CR)", "BALANCE (INR)"],
    fields: ["serial", "date", "value", "text", "ref", "out", "in", "balance"], x: [12, 45, 100, 156, 310, 425, 491, 571] },
  { id: "k", reverse: true, labels: ["S.No", "Date", "Transaction Id", "Remarks", "Amount(Rs.)", "Balance(Rs.)"],
    fields: ["serial", "date", "ref", "text", "amount", "balance"], x: [24, 67, 148, 227, 470, 571] },
  { id: "l", labels: ["Date", "Value Date", "Particulars", "Tran Type", "Tran ID", "Cheque Details", "Withdrawals", "Deposits", "Balance", "DR/CR"],
    fields: ["date", "value", "text", "mode", "ref", "cheque", "out", "in", "balance", "sign"],
    x: [12, 61, 112, 269, 310, 342, 439, 494, 550, 561] },
];

function rowFields(row, id) {
  const month = String(row.month + 7).padStart(2, "0");
  const short = row.day + "/" + month + "/26";
  const numeric = row.day + "-" + month + "-2026";
  const long = row.day + " " + months[row.month] + " 2026";
  const split = Number(row.day) + " " + months[row.month] + "\n2026";
  const dates = { c: numeric, d: split, g: long + "\n10:45 AM", i: numeric + "\n10:15:23" };
  const debit = row.amount < 0;
  const value = money(row.amount);
  const marker = debit ? "(Dr)" : "(Cr)";
  const empty = id === "e" ? "-" : id === "b" ? "0.00" : "";
  let text = row.text.replace("Return charge / ", "Return charge /\n");
  if (id === "a") text = text.replace("/ ", "/\n");
  if (id === "b") text = text.replace("Namoona Software / Salary", "Namoona\nSoftware /\nSalary").replace("/ ", "/\n");
  return {
    date: dates[id] ?? short, value: id === "d" ? split : "gi".includes(id) ? long : short,
    text, serial: String(row.number), ref: String(146200 + row.number), mode: "TRF", branch: "0561", cheque: "-",
    out: debit ? value : empty, in: debit ? empty : value,
    amount: id === "g" ? (debit ? "-" : "+") + value : value + (id === "k" ? " " : "") + marker,
    balance: money(row.balance) + (id === "h" ? "(Cr)" : id === "j" ? " Cr" : ""), sign: "CR",
  };
}

function individualWords(words) {
  return words.flatMap(word => {
    const step = (word.x2 - word.x1) / word.text.length;
    return [...word.text.matchAll(/\S+/g)].map(match => ({
      ...word, text: match[0], x1: +(word.x1 + match.index * step).toFixed(6),
      x2: +(word.x1 + (match.index + match[0].length) * step).toFixed(6),
    }));
  });
}

function samplePage(format, all, index, count) {
  const { id, fields, labels, x } = format;
  const { cell, words } = sheet();
  const legend = id === "f" && index === count - 1;
  const rows = all.slice(index * perPage, (index + 1) * perPage);
  cell(24, 18, "Namoona Bank", false, 14);
  cell(570, 20, "SAMPLE - MADE UP - NOT A REAL DOCUMENT", true, 9);
  cell(24, 45, "Asha R, 17 Sample Road, Bengaluru 560001");
  cell(24, 60, "Account number XXXX1234   Savings   Currency INR");
  cell(570, 60, "Page " + (index + 1) + " of " + count, true);
  if (legend) {
    cell(24, 117, "Legends");
    cell(24, 141, "TRF means transfer. Init. Br means initiating branch.");
    cell(24, 163, "Reward points 280");
  } else {
    function line(y, data) {
      fields.forEach((field, i) => {
        if (!data[field]) return;
        const lines = data[field].split("\n");
        const above = id === "b" && field === "text" && lines.length > 1 ? 1 : 0;
        const right = ["in", "out", "amount", "balance"].includes(field);
        lines.forEach((part, j) => cell(x[i], y + (j - above) * 8, part, right, 6));
      });
    }
    if (!index || !"bfil".includes(id)) line(86, Object.fromEntries(fields.map((key, i) => [key, labels[i]])));
    if (!index && "cf".includes(id)) line(118, { text: id === "c" ? "B/F" : "OPENING BALANCE", balance: money(opening) });
    rows.forEach((row, i) => line(144 + i * 35, rowFields(row, id)));
    if (index * perPage + rows.length === all.length) {
      const [out, income] = totals(all);
      const balance = money(all.at(-1).balance);
      if (id === "a") {
        cell(24, 711, "STATEMENT SUMMARY :-");
        const headings = ["Opening Balance", "Dr Count", "Cr Count", "Debits", "Credits", "Closing Bal"];
        const debits = all.filter(r => r.amount < 0).length;
        const values = [money(opening), String(debits), String(all.length - debits), out, income, balance];
        headings.forEach((label, i) => {
          cell(24 + i * 94, 731, label);
          cell(24 + i * 94, 746, values[i]);
        });
      }
      if (id === "c") line(713, { text: "Total:", out, in: income, balance });
      if (id === "f") {
        line(713, { text: "TRANSACTION TOTAL", out, in: income });
        line(734, { text: "CLOSING BALANCE", balance });
      }
    }
  }
  cell(24, 790, "*Closing balance includes funds earmarked for hold", false, 7);
  cell(24, 805, "This is a computer generated statement", false, 7);
  return { words: "bdfhjl".includes(id) ? individualWords(words) : words };
}

function samples(format, rows) {
  const all = format.reverse ? rows.toReversed() : rows;
  const count = all.length / perPage + (format.id === "f" ? 1 : 0);
  return Array.from({ length: count }, (_, i) => samplePage(format, all, i, count));
}

mkdirSync(folder, { recursive: true });
mkdirSync(print ? samplesDir : pagesDir, { recursive: true });
const rows = transactions();
for (const layout of layouts) {
  const all = layout.reverse ? rows.toReversed() : rows;
  const pages = Array.from({ length: all.length / perPage }, (_, i) => drawPage(layout, all, i));
  const html = join(folder, layout.id + ".html");
  if (!fixtures) writeFileSync(html, documentHtml(pages));
  if (print) printPdf(html, join(samplesDir, layout.id + ".pdf"));
  else writeFileSync(join(pagesDir, layout.id + ".json"), JSON.stringify(pages.map(({ words }) => ({ words }))) + "\n");
}
if (!print) {
  for (const format of formats) {
    const pages = samples(format, rows.filter(row => row.month < 3));
    writeFileSync(join(pagesDir, "format_" + format.id + ".json"), JSON.stringify(pages) + "\n");
  }
}
console.log(folder);
