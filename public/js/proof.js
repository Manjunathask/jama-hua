// Both papers side by side, cropped around the place that matters.
import { el, icon } from "./dom.js";
import { amount, monthName, t } from "./i18n.js";
import { placesOf } from "./lines.js";

const YELLOW = "#ffe169";
const clamp = (n) => Math.min(1, Math.max(0, n));

async function crop(picture, area, marks, spill = 6) {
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
    paper.fillRect(m.x1 * w - x - spill, m.y1 * h - y - 4, (m.x2 - m.x1) * w + spill * 2, (m.y2 - m.y1) * h + 8);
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
const LOOSE = 18; // Sarvam's box around a value can cut off its first digit

/** A value on a paper with enough around it to read its label. */
export async function placeOf(paper, box) {
  const picture = paper.pictures[(box?.page ?? 1) - 1] ?? paper.pictures[0];
  if (!box) return crop(picture, WHOLE, []);
  if (box.wide) return crop(picture, around([box], { left: 0.01, right: 0.01, up: 0.01, down: 0.01 }), []);
  const height = box.y2 - box.y1;
  return crop(picture, around([box], { left: 0.4, right: 0.05, up: height * 1.5, down: height * 1.5 }), [box], LOOSE);
}

const unmarked = async (paper, box, words = t("whole_page")) => [el("p", { class: "aside" }, words), await placeOf(paper, box)];

async function payslipSide(paper) {
  const { wage_month: month, pf_cut: cut } = paper.reading;
  if (!cut.box || cut.box.wide) {
    const read = { month: monthName(month.value, { month: "long", year: "numeric" }), amount: amount(cut.value) };
    return unmarked(paper, cut.box, t("read_payslip", read));
  }
  const shown = [];
  if (month.box && !month.box.wide) {
    const height = month.box.y2 - month.box.y1;
    const top = around([month.box], { left: 0.4, right: 0.05, up: height * 0.6, down: height * 0.6 });
    shown.push(await crop(paper.pictures[month.box.page - 1], top, [month.box], LOOSE));
  }
  shown.push(await placeOf(paper, cut.box));
  return shown;
}

// The left of a passbook row says which month and when; the right says how much.
async function strip(paper, places, marks, room) {
  const picture = paper.pictures[places[0].page - 1];
  const rows = places.map((p) => p.row);
  const area = around(rows, room);
  const left = places.flatMap((p) => [p.month, p.date]).filter(Boolean);
  if (!left.length) return el("div", { class: "strip whole" }, await crop(picture, area, marks));
  const months = around(left, { left: 0.02, right: 0.02 });
  const pieces = [await crop(picture, { ...area, x1: months.x1, x2: months.x2 }, marks)];
  const amounts = places.map((p) => p.share).filter(Boolean);
  if (amounts.length) {
    const side = around(amounts, { left: 0.03, right: 0.02 });
    pieces.push(await crop(picture, { ...area, x1: side.x1, x2: side.x2 }, marks));
  }
  return el("div", { class: "strip" }, pieces);
}

/** The passbook around a month, with a pencil line where its row would be. While we are
 * still asking the person to look, the line only names the month. */
export async function passbookAround(paper, result, asking = false) {
  const places = await placesOf(paper);
  const beside = [result.row_before, result.row_after].filter((n) => n !== null);
  const near = beside.map((n) => places[n]);
  if (!near.length || !near.every(Boolean)) {
    const rows = paper.reading.rows;
    return unmarked(paper, (rows[beside[0]] ?? rows.find((r) => r.box))?.box);
  }
  const label = asking ? `${monthName(result.month)}?` : t("no_line_for", { month: monthName(result.month) });
  const line = el("p", { class: "no-line" }, el("span", {}, label));
  const marks = (place) => [place.month].filter(Boolean);
  const height = near[0].row.y2 - near[0].row.y1;
  const [before, after] = [places[result.row_before], places[result.row_after]];

  if (!before || !after || before.page !== after.page || after.row.y1 <= before.row.y1) {
    return [
      before && (await strip(paper, [before], marks(before), { up: height * 1.6, down: height * 0.6 })),
      line,
      after && (await strip(paper, [after], marks(after), { up: height * 0.6, down: height * 1.6 })),
    ];
  }
  const room = height * 1.4;
  const view = await strip(paper, near, near.flatMap(marks), { up: room, down: room });
  const top = before.row.y1 - room;
  const tall = after.row.y2 + room - top;
  line.classList.add("over");
  line.style.top = `${((before.row.y2 + after.row.y1) / 2 - top) / tall * 100}%`;
  view.append(line);
  return [view];
}

async function passbookSide(paper, result) {
  if (!result.credits.length) return passbookAround(paper, result);
  const places = await placesOf(paper);
  const found = result.credits.map((credit) => places[credit.row]);
  if (!found.every(Boolean)) return unmarked(paper, paper.reading.rows[result.credits[0].row].box);
  return Promise.all(found.map((place) => {
    const height = place.row.y2 - place.row.y1;
    const marks = place.month || place.date ? [place.month, place.date, place.share].filter(Boolean) : [place.row];
    return strip(paper, [place], marks, { up: height * 1.5, down: height * 1.5 });
  }));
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
