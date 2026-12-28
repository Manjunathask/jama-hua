// Both papers side by side, cropped around the place that matters.
import { el, icon } from "./dom.js";
import { monthName, t } from "./i18n.js";

const YELLOW = "#ffe169";
const clamp = (n) => Math.min(1, Math.max(0, n));

async function crop(picture, area, marks) {
  const image = new Image();
  image.src = picture.url;
  await image.decode();
  const { naturalWidth: w, naturalHeight: h } = image;
  const [x, y] = [clamp(area.x1) * w, clamp(area.y1) * h];
  const canvas = el("canvas");
  canvas.width = Math.max(1, clamp(area.x2) * w - x);
  canvas.height = Math.max(1, clamp(area.y2) * h - y);
  const paper = canvas.getContext("2d");
  paper.drawImage(image, -x, -y);
  paper.globalCompositeOperation = "multiply";
  paper.fillStyle = YELLOW;
  for (const m of marks) {
    paper.fillRect(m.x1 * w - x - 6, m.y1 * h - y - 4, (m.x2 - m.x1) * w + 12, (m.y2 - m.y1) * h + 8);
  }
  return canvas;
}

const around = (boxes, by) => ({
  x1: Math.min(...boxes.map((b) => b.x1)) - (by.left ?? 0),
  x2: Math.max(...boxes.map((b) => b.x2)) + (by.right ?? 0),
  y1: Math.min(...boxes.map((b) => b.y1)) - (by.up ?? 0),
  y2: Math.max(...boxes.map((b) => b.y2)) + (by.down ?? 0),
});

const WHOLE = { x1: 0, y1: 0, x2: 1, y2: 1 };

/** A value on a paper with enough around it to read its label. */
export async function placeOf(paper, box) {
  const picture = paper.pictures[(box?.page ?? 1) - 1] ?? paper.pictures[0];
  if (!box) return crop(picture, WHOLE, []);
  const height = box.y2 - box.y1;
  return crop(picture, around([box], { left: 0.4, right: 0.05, up: height * 1.5, down: height * 1.5 }), [box]);
}

async function payslipSide(paper) {
  const { wage_month: month, pf_cut: cut } = paper.reading;
  if (!cut.box) return [el("p", { class: "aside" }, t("whole_page")), await placeOf(paper, null)];
  const shown = [];
  if (month.box) {
    const height = month.box.y2 - month.box.y1;
    const top = around([month.box], { left: 0.4, right: 0.05, up: height * 0.6, down: height * 0.6 });
    shown.push(await crop(paper.pictures[month.box.page - 1], top, [month.box]));
  }
  shown.push(await placeOf(paper, cut.box));
  return shown;
}

// The left of a passbook row says which month and when; the right says how much.
const monthOf = (row) => row.wage_month.box ?? row.due_month.box;
const leftOf = (row) => [monthOf(row), row.credited_on.box].filter(Boolean);

async function strip(paper, rows, marks, room) {
  const page = rows[0].box.page;
  const picture = paper.pictures[page - 1];
  marks = marks.filter((m) => m.page === page);
  const left = rows.flatMap(leftOf);
  const height = { up: room.up, down: room.down };
  const area = around(rows.map((r) => r.box), height);
  const months = around(left.length ? left : rows.map((r) => r.box), { left: 0.02, right: 0.02 });
  const pieces = [await crop(picture, { ...area, x1: months.x1, x2: months.x2 }, marks)];
  const amounts = rows.map((r) => r.employee_share.box).filter(Boolean);
  if (amounts.length) {
    const side = around(amounts, { left: 0.03, right: 0.02 });
    pieces.push(await crop(picture, { ...area, x1: side.x1, x2: side.x2 }, marks));
  }
  return el("div", { class: "strip" }, pieces);
}

/** The passbook around a month, with a pencil line where its row would be. While we are
 * still asking the person to look, the line only names the month. */
export async function passbookAround(paper, result, asking = false) {
  const rows = paper.reading.rows;
  const before = rows[result.row_before];
  const after = rows[result.row_after];
  const near = [before, after].filter((r) => r?.box);
  if (!near.length) return [el("p", { class: "aside" }, t("whole_page")), await placeOf(paper, null)];
  const label = asking ? `${monthName(result.month)}?` : t("no_line_for", { month: monthName(result.month) });
  const line = () => el("p", { class: "no-line" }, el("span", {}, label));
  const months = near.map(monthOf).filter(Boolean);
  const height = near[0].box.y2 - near[0].box.y1;
  const together = near.length === 2 && before.box.page === after.box.page && after.box.y1 > before.box.y1;

  if (!together) {
    const shown = [];
    if (before?.box) shown.push(await strip(paper, [before], months, { up: height * 1.6, down: height * 0.6 }));
    shown.push(line());
    if (after?.box) shown.push(await strip(paper, [after], months, { up: height * 0.6, down: height * 1.6 }));
    return shown;
  }
  const room = height * 1.4;
  const view = await strip(paper, [before, after], months, { up: room, down: room });
  const top = before.box.y1 - room;
  const tall = after.box.y2 + room - top;
  const mark = line();
  mark.classList.add("over");
  mark.style.top = `${((before.box.y2 + after.box.y1) / 2 - top) / tall * 100}%`;
  view.append(mark);
  return [view];
}

async function passbookSide(paper, result) {
  const found = result.credits.map((c) => paper.reading.rows[c.row]).filter((r) => r?.box);
  if (result.state === "missing" || !found.length) return passbookAround(paper, result);
  const height = found[0].box.y2 - found[0].box.y1;
  const marks = (row) => [...leftOf(row), row.employee_share.box].filter(Boolean);
  return Promise.all(found.map((row) => strip(paper, [row], marks(row), { up: height * 1.5, down: height * 1.5 })));
}

export async function openProof(result, papers) {
  const slip = papers.payslips.find((p) => p.reading.id === result.payslip_id);
  const title = t("proof_title", { month: monthName(result.month, { month: "long", year: "numeric" }) });
  const [left, right] = await Promise.all([payslipSide(slip), passbookSide(papers.passbook, result)]);
  const dialog = el(
    "dialog",
    { class: "proof", "aria-label": title },
    el(
      "header",
      {},
      el("h2", {}, title),
      el("button", { class: "round", "aria-label": t("close"), on: { click: () => dialog.close() } }, icon("close")),
    ),
    el(
      "div",
      { class: "sides" },
      el("figure", {}, el("figcaption", {}, t("on_payslip")), left),
      el("figure", {}, el("figcaption", {}, t("in_passbook")), right),
    ),
  );
  dialog.addEventListener("close", () => dialog.remove());
  dialog.addEventListener("click", (event) => event.target === dialog && dialog.close());
  document.body.append(dialog);
  dialog.showModal();
}
