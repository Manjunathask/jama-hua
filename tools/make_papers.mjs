import { mkdirSync, writeFileSync } from "node:fs";

const folder = new URL("../tests/first/papers/", import.meta.url);
mkdirSync(folder, { recursive: true });

function save(name, sheets) {
  const pages = sheets.map(({ words }) => ({ words }));
  writeFileSync(new URL(name + ".json", folder), JSON.stringify(pages) + "\n");
}

function sheet(split) {
  const words = [];
  function cell(x, y, text, right = false) {
    const start = right ? x - text.length * 4 : x;
    const runs = split ? text.matchAll(/\S+/g) : [{ 0: text, index: 0 }];
    for (const run of runs) {
      const left = start + run.index * 4;
      const top = y + words.length % 3;
      words.push({ text: run[0], x1: +(left / 600).toFixed(6), y1: +(top / 840).toFixed(6),
        x2: +((left + run[0].length * 4) / 600).toFixed(6), y2: +((top + 9) / 840).toFixed(6) });
    }
  }
  return { cell, words };
}

function money(value, digits = 2) {
  return value.toLocaleString("en-IN", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

const slips = [
  ["side", "Payslip for the month of November 2026", ["Amount"], true],
  ["stacked", "Salary Slip - Nov 2026", ["Amount"]],
  ["signed", "Pay Period 01-11-2026 to 30-11-2026", ["Amount"]],
  ["rate", "Payslip Nov'26", ["Rate", "Amount"], true],
  ["earned", "Salary Slip for November 2026", ["Fixed", "Earned", "Arrears"]],
  ["current", "Payslip - November 2026", ["Current", "YTD"]],
  ["actual", "Pay Slip | Nov 2026", ["Monthly", "Actual"]],
  ["bonus", "Salary Slip - Oct 2026", ["Current", "YTD"], true],
  ["loss", "Payslip - Nov 2026", ["Fixed", "Earned", "Arrears"]],
  ["bilingual", "वेतन पर्ची / Salary Slip - November 2026", ["Amount"], true],
  ["fortnight", "Pay Period 01-11-2026 to 14-11-2026", ["Rate", "Amount"]],
  ["reimbursement", "Payslip for Nov 2026", ["Amount"]],
];

function payslip([name, title, columns, side], i) {
  const page = sheet(i % 3 !== 0 && name !== "stacked" && name !== "reimbursement");
  const { cell } = page;
  const bonus = name === "bonus";
  const half = name === "fortnight";
  const signed = name === "signed";
  const factor = half ? 0.5 : name === "loss" ? 0.9 : 1;
  const extra = bonus ? 60000 : name === "bilingual" ? 0.75 : 0;
  const tax = half ? 0 : bonus ? 10000 : name === "reimbursement" ? null : 2000;
  const gross = 58000 * factor + extra;
  const cuts = 2000 + (tax ?? 0);
  const earnings = [
    ["Basic Salary", 30000 * factor, 32000],
    [i % 2 ? "House Rent Allowance" : "HRA", 12000 * factor, 12800],
    ["Special Allowance", 16000 * factor + (bonus ? 0 : extra), 19200],
  ];
  if (bonus) earnings.push(["Performance Bonus", extra, 0]);
  const deductions = [
    [["PF", "EPF", "Provident Fund", "Employee PF", "Prov. Fund"][i % 5], 1800, 2400],
    [i % 2 ? "PT" : "Professional Tax", 200, 200],
  ];
  if (tax !== null) {
    const label = ["Income Tax", "TDS", "Tax Deducted at Source", "IT"][i % 4];
    deductions.push([half ? "Tax Deducted\nat Source" : label, tax, 3000]);
  }
  const grossName = ["Gross Earnings", "Gross Salary", "Total Earnings", "Gross Pay", "Total (A)"][i % 5];
  const cutName = i % 5 === 4 ? "Total (B)" : i % 2 ? "Gross Deductions" : "Total Deductions";
  const netName = ["Net Pay", "Net Salary", "Take Home", "Net Payable", "NET PAY (A - B)"][i % 5];
  earnings.push([grossName, gross, 64000]);
  deductions.push([cutName, cuts, 5600]);

  cell(28, 25, "Namoona Software");
  cell(28, 51, title);
  cell(28, 81, "Employee   Asha R");
  cell(340, 81, "Payment Month: " + (bonus ? "Nov" : "Dec") + " 2026");
  cell(28, 102, "Paid days: " + (half ? 14 : name === "loss" ? 27 : 30));
  cell(340, 102, "Loss of pay days: " + (name === "loss" ? 3 : 0));

  function format(value) {
    if (name === "stacked" || half) return String(value);
    return money(value, name === "side" || bonus ? 0 : 2);
  }

  function row(x, y, label, value, fixed, debit) {
    const parts = label.split("\n");
    parts.forEach((part, j) => cell(x, y + 12 * j, part));
    columns.forEach((column, j) => {
      const right = (side ? x + 246 : 570) - (columns.length - 1 - j) * (side ? 77 : 150);
      let text = column;
      if (value != null) {
        const values = { Fixed: fixed, Rate: fixed, Monthly: fixed, Arrears: 0, YTD: value * 7 };
        text = format(values[column] ?? value);
        if (signed) text = (debit ? "- " : "+ ") + text;
      }
      cell(right, y + (parts.length - 1) * 12, text, true);
    });
  }

  let y = 150;
  row(28, y, signed ? "Particulars" : "Earnings");
  earnings.forEach((entry, j) => row(28, y + (j + 1) * 30, ...entry));
  if (!side) y += (earnings.length + 1) * 30;
  const x = side ? 324 : 28;
  if (!signed) row(x, y, "Deductions");
  deductions.forEach((entry, j) => row(x, y + (j + 1) * 30, ...entry, true));
  y += (Math.max(earnings.length, deductions.length) + 2) * 30;
  if (side) {
    cell(28, y, netName);
    cell(570, y, "INR " + format(gross - cuts), true);
  } else row(28, y, name === "reimbursement" ? "Net Pay" : netName, gross - cuts, 58400);
  if (name === "side") cell(28, y + 22, "Net Pay in words: Rupees Fifty Four Thousand Only");
  if (name === "reimbursement") {
    cell(28, y + 20, "Travel reimbursement");
    cell(570, y + 20, "1,300.00", true);
    cell(28, y + 40, "Total payable");
    cell(570, y + 40, "57,300.00", true);
  }
  cell(28, y + 70, "Employer's PF (for information only)");
  cell(570, y + 70, "1,250.00", true);
  if (name === "stacked") {
    cell(28, 670, "Annual Tax Computation FY 2026-27");
    cell(28, 695, "Gross Salary");
    cell(570, 695, "696000", true);
    cell(28, 720, "Income Tax");
    cell(570, 720, "24000", true);
  }
  return page;
}

slips.forEach((slip, i) => save(slip[0], [payslip(slip, i)]));

function formPage(data, part, number, count) {
  const page = sheet(data.split);
  const { cell } = page;
  cell(25, 25, "TRACES");
  cell(230, 25, "FORM NO. 16");
  cell(570, 25, "PART " + part, true);
  cell(25, 48, "Certificate No. SAMPLE16");
  cell(25, 70, "Name and address of the Employer");
  cell(330, 70, "Name and address of the Employee");
  cell(25, 86, "Namoona Software");
  cell(330, 86, "Asha R");
  cell(25, 112, "Assessment Year");
  cell(310, 112, "Period with the Employer");
  cell(25, 132, "2026-27");
  cell(310, 132, "From");
  cell(352, 132, data.august ? "01-Aug-2025" : "01-Apr-2025");
  cell(452, 132, "To");
  cell(490, 132, "31-Mar-2026");
  cell(570, 805, "Page " + number + " of " + count, true);
  return page;
}

function partA(data) {
  const summary = formPage(data, "A", 1, 2);
  const { cell } = summary;
  cell(25, 180, "Summary of amount paid/credited and tax deducted at source thereon");
  cell(25, 193, "in respect of the employee");
  cell(25, 225, "Quarter");
  cell(110, 225, "Receipt number");
  cell(330, 225, "Amount paid/credited", true);
  cell(450, 225, "Amount of tax deducted", true);
  cell(570, 225, "Amount of tax deposited", true);
  const paid = data.august ? [0, 150000, 225000, 225000] : Array(4).fill(data.salary / 4);
  const deposited = data.tds === 142000 ? 141000 : data.tds;
  for (let i = 0; i < 4; i++) {
    const y = 255 + i * 30;
    cell(25, y, "Q" + (i + 1));
    cell(110, y, "DEMO0" + (i + 1));
    cell(330, y, money(paid[i]), true);
    cell(450, y, money(data.tds / 4), true);
    cell(570, y, money(deposited / 4), true);
  }
  cell(25, 375, "Total (Rs.)");
  cell(330, 375, money(data.salary), true);
  cell(450, 375, money(data.tds), true);
  cell(570, 375, money(deposited), true);
  cell(25, 425, "I. Details of tax deducted and deposited through book adjustment");
  cell(25, 450, "NIL");
  const deposits = formPage(data, "A", 2, 2);
  deposits.cell(25, 180, "II. Details of tax deducted and deposited through challan");
  deposits.cell(25, 215, "Challan identification number (CIN)");
  for (let i = 0; i < 4; i++) {
    deposits.cell(25, 250 + i * 30, "SAMPLE00" + i);
    deposits.cell(570, 250 + i * 30, money(deposited / 4), true);
  }
  deposits.cell(25, 375, "Total (Rs.)");
  deposits.cell(570, 375, money(deposited), true);
  deposits.cell(25, 420, "Verification");
  deposits.cell(25, 445, "I certify that the particulars given above are true and correct.");
  return [summary, deposits];
}

function partB(data) {
  const { salary, old, previous, nps, tax, rebate, cess } = data;
  const exempt = old ? 220000 : 0;
  const standard = old ? 50000 : 75000;
  const professional = old ? 2400 : 0;
  const income = salary + previous - exempt - standard - professional;
  const other = old ? 1730 : data.interest;
  const deductions = nps + (old ? 215000 : 0);
  const pages = [1, 2, 3].map(i => formPage(data, "B", i, 3));
  let page = pages[0];
  let y = 170;
  let first = data.split;
  function row(label, amount, deductible) {
    const lines = label.split("\n");
    lines.forEach((text, j) => page.cell(25, y + j * 13, text));
    const at = first ? y : y + (lines.length - 1) * 13;
    first = !first;
    if (amount != null) page.cell(deductible == null ? 570 : 425, at, money(amount), true);
    if (deductible != null) page.cell(570, at, money(deductible), true);
    y += lines.length * 13 + 11;
  }

  row("Details of Salary Paid and any other income and tax deducted");
  page.cell(570, y, old || data.august ? "No" : "Yes", true);
  row(data.august ? "Whether opting out of taxation u/s 115BAC(1A)?" : "Whether opting for taxation u/s 115BAC(1A)?");
  row("1. Gross Salary");
  row("(a) Salary as per provisions contained in\nsection 17(1)", salary - 18000);
  row("(b) Value of perquisites under section 17(2)\n(as per Form No. 12BA, wherever\napplicable)", 12000);
  row("(c) Profits in lieu of salary under section 17(3)", 6000);
  row("(d) Total", salary);
  row("(e) Reported total amount of salary received from\nother employer(s)", previous);
  row("2. Less: Allowances to the extent exempt under section 10:");
  row("(a) Travel concession or assistance under\nsection 10(5)", old ? 30000 : 0);
  row("(b) Death-cum-retirement gratuity under section 10(10)", 0);
  row("(c) Commuted value of pension under section 10(10A)", 0);
  row("(d) Cash equivalent of leave salary under section 10(10AA)", 0);
  row("(e) House rent allowance under section\n10(13A)", old ? 180000 : 0);
  row("(f) Other special allowances under section 10(14)", 0);
  row("(g) Any other exemption under section 10", old ? 10000 : 0);
  row("(h) Total amount of any other exemption under section 10", old ? 10000 : 0);
  row("(i) Total amount of exemption claimed\nunder section 10", exempt);
  row("3. Total amount of salary received from current employer", salary - exempt);

  page = pages[1];
  y = 170;
  row("4. Less: Deductions under section 16:");
  row("(a) Standard deduction under section 16(ia)", standard);
  row("(b) Entertainment allowance under section 16(ii)", 0);
  row("(c) Tax on employment under\nsection 16(iii)", professional);
  row("5. Total amount of deductions under section 16", standard + professional);
  row("6. Income chargeable under the head \"Salaries\"", income);
  row("7. Add: Any other income reported by the employee:");
  row("(a) Income (or admissible loss) from house property", 0);
  row("(b) Income under the head Other Sources offered for TDS" + (data.interest ? "\n(Bank interest)" : ""), other);
  row("8. Total amount of other income reported by the employee", other);
  row("9. Gross total income", income + other);
  row("10. Deductions under Chapter VI-A");
  page.cell(425, y, "Gross Amount", true);
  page.cell(570, y, "Deductible Amount", true);
  y += 30;
  row("(a) Deduction in respect of life insurance premia,\ncontributions to provident fund etc. under section 80C", 170000, old ? 140000 : 0);
  row("(b) Deduction in respect of contribution to annuity plan\nunder section 80CCC", 10000, old ? 10000 : 0);
  row("(c) Deduction in respect of contribution to pension scheme\nunder section 80CCD(1)", 0, 0);
  row("(d) Total deduction under section 80C,\n80CCC and 80CCD(1)", 180000, old ? 150000 : 0);
  row("(e) Contribution by employee under section 80CCD(1B)", 40000, old ? 40000 : 0);
  row("(f) Contribution by employer under\nsection 80CCD(2)", nps, nps);
  row("(g) Deduction in respect of health insurance premia\nunder section 80D", 32000, old ? 25000 : 0);

  page = pages[2];
  y = 170;
  row("(h) Deduction in respect of interest on loan under section 80E", 0, 0);
  row("11. Aggregate of deductible amount under Chapter VI-A", deductions);
  row("12. Total taxable income", income + other - deductions);
  row("13. Tax on total income", tax);
  row("14. Rebate under section 87A", rebate);
  row("15. Surcharge", 0);
  row("16. Health and education cess", cess);
  row("17. Tax payable", tax - rebate + cess);
  row("18. Less: Relief under section 89", 0);
  row("19. Net tax payable", tax - rebate + cess);
  row("Verification");
  return pages;
}

const forms = {
  zero: { salary: 900000, tax: 22500, rebate: 22500 },
  taxed: { salary: 1800000, nps: 60000, interest: 15000, tax: 136000, cess: 5440, tds: 142000, split: true },
  old: { salary: 1500000, old: true, nps: 30000, tax: 109366, cess: 4375, tds: 114000 },
  august: { salary: 600000, august: true, tax: 6250, rebate: 6250, split: true },
  previous: { salary: 600000, august: true, previous: 300000, tax: 22500, rebate: 22500 },
};

for (const [name, values] of Object.entries(forms)) {
  const data = { nps: 0, interest: 0, previous: 0, rebate: 0, cess: 0, tds: 0, ...values };
  save(name, [...partA(data), ...partB(data)]);
}
