// Finds the place of each passbook row. Sarvam reads every row, but mostly gives one wide box
// for the whole table. So the lines are found here: from the words inside a PDF, or from the
// ink in a photo. This only decides what the proof shows, never what the answer is.
import { el } from "./dom.js";

const ACROSS = 900; // pixels, enough to tell the lines of a table apart
const found = new WeakMap();

const squash = (text) => (text ?? "").replace(/\s+/g, "").toLowerCase();
const range = (from, to, step) => Array.from({ length: Math.round((to - from) / step) + 1 }, (_, i) => from + i * step);

const middle = (box) => (box.y1 + box.y2) / 2;
const median = (numbers) => [...numbers].sort((a, b) => a - b)[Math.floor(numbers.length / 2)];
const around = (boxes) => ({
  x1: Math.min(...boxes.map((b) => b.x1)),
  x2: Math.max(...boxes.map((b) => b.x2)),
  y1: Math.min(...boxes.map((b) => b.y1)),
  y2: Math.max(...boxes.map((b) => b.y2)),
});

// --- A PDF knows its own words ---

function fromWords(words, rows) {
  const holds = (word, text) => squash(word.text).includes(text);
  const near = (word, reach) => words.filter((other) => Math.abs(middle(other) - middle(word)) < reach);
  const dayOf = (row) => squash(row.credited_on.raw).slice(0, 5);
  // One word names each row: its month, or else its date.
  const names = rows.map((row) => {
    const label = squash(row.wage_month.raw ?? row.credited_on.raw);
    const matches = words.filter((word) =>
      label && holds(word, label) && near(word, (word.y2 - word.y1) * 1.5).some((other) => holds(other, dayOf(row))));
    return matches.length === 1 ? matches[0] : null;
  });
  if (!names.length || !names.every(Boolean)) return null;
  // Cells can wrap, so a row is every word nearer to its own name than to the next one.
  const heights = names.map(middle).sort((a, b) => a - b);
  const apart = median(heights.slice(1).map((y, i) => y - heights[i])) ?? (names[0].y2 - names[0].y1) * 3;
  return rows.map((row, i) => {
    const line = near(names[i], apart / 2);
    const day = line.find((word) => holds(word, dayOf(row)));
    const cell = (word) => around(line.filter((other) => other.x1 < word.x2 && other.x2 > word.x1));
    const amount = (word) => Math.round(Number(word.text.replace(/[^\d.]/g, "")));
    const label = row.wage_month.raw ? names[i] : line.find((word) => holds(word, "due"));
    const all = around(line);
    const more = (names[i].y2 - names[i].y1) / 2;
    return {
      row: { ...all, y1: all.y1 - more, y2: all.y2 + more },
      month: label && cell(label),
      date: cell(day),
      share: line.find((word) => word.x1 > day.x2 && amount(word) === row.employee_share.value),
    };
  });
}

// --- A photo only has ink ---

async function inkIn(picture, area) {
  const image = new Image();
  image.src = picture.url;
  await image.decode();
  const { naturalWidth, naturalHeight } = image;
  const scale = ACROSS / ((area.x2 - area.x1) * naturalWidth);
  const w = ACROSS;
  const h = Math.max(1, Math.round((area.y2 - area.y1) * naturalHeight * scale));
  const canvas = el("canvas", { width: w, height: h });
  const paper = canvas.getContext("2d");
  paper.drawImage(image, -area.x1 * naturalWidth * scale, -area.y1 * naturalHeight * scale, naturalWidth * scale, naturalHeight * scale);
  const { data } = paper.getImageData(0, 0, w, h);
  const grey = (x, y) => data[(y * w + x) * 4] * 0.3 + data[(y * w + x) * 4 + 1] * 0.6 + data[(y * w + x) * 4 + 2] * 0.1;
  const sums = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    for (let x = 0, line = 0; x < w; x++) {
      line += grey(x, y);
      sums[(y + 1) * (w + 1) + x + 1] = sums[y * (w + 1) + x + 1] + line;
    }
  }
  // Ink is darker than the paper right around it, so a shadow does not count.
  const ink = new Uint8Array(w * h);
  const reach = 14;
  for (let y = 0; y < h; y++) {
    const [top, end] = [Math.max(0, y - reach) * (w + 1), Math.min(h, y + reach + 1) * (w + 1)];
    const lines = (end - top) / (w + 1);
    for (let x = 0; x < w; x++) {
      const [left, right] = [Math.max(0, x - reach), Math.min(w, x + reach + 1)];
      const mean = (sums[end + right] - sums[end + left] - sums[top + right] + sums[top + left]) / (lines * (right - left));
      ink[y * w + x] = grey(x, y) < mean * 0.86 ? 1 : 0;
    }
  }
  return { ink, w, h };
}

// A photo is never quite straight: every line tilts, and by a little more or less down the page.
const heightAt = ({ w, h }, { tilt, turn }, x, y) => Math.round(y + (tilt + turn * (y / h - 0.5)) * (x - w / 2));

function along(page, lean, step) {
  const { ink, w, h } = page;
  const sums = new Float32Array(h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x += step) {
      const at = heightAt(page, lean, x, y);
      if (at >= 0 && at < h) sums[y] += ink[at * w + x] * step;
    }
  }
  return sums;
}

function leanOf(page) {
  let best = { score: -1, tilt: 0, turn: 0 };
  const search = (tilts, turns, step) => {
    for (const tilt of tilts) {
      for (const turn of turns) {
        // Lines of print give sharp peaks only when added up along their own slope.
        const score = along(page, { tilt, turn }, step).reduce((sum, n) => sum + n * n, 0);
        if (score > best.score) best = { score, tilt, turn };
      }
    }
  };
  search(range(-0.06, 0.06, 0.006), range(-0.045, 0.045, 0.015), 4);
  const { tilt, turn } = best;
  search(range(tilt - 0.006, tilt + 0.006, 0.0015), range(turn - 0.015, turn + 0.015, 0.005), 3);
  return best;
}

function bandsOf(page, lean) {
  const { w, h } = page;
  const sums = along(page, lean, 1);
  // A line drawn right across the table is a rule, not print.
  const print = sums.map((n, y) => (Math.max(sums[y - 1] ?? 0, n, sums[y + 1] ?? 0) > w * 0.5 ? 0 : n));
  const sorted = [...print].sort((a, b) => a - b);
  const [low, high] = [sorted[Math.floor(h * 0.2)], sorted[Math.floor(h * 0.93)]];
  const enough = low + (high - low) * 0.25;
  const bands = [];
  for (let y = 0; y < h; y++) {
    if (print[y] <= enough) continue;
    const last = bands.at(-1);
    if (last && y - last.y2 <= 2) last.y2 = y;
    else bands.push({ y1: y, y2: y });
  }
  return bands.filter((b) => b.y2 - b.y1 >= 4 && b.y2 - b.y1 < 45);
}

function describe(page, lean, band) {
  const { ink, w, h } = page;
  const inked = (x, y) => {
    const at = heightAt(page, lean, x, y);
    return at >= 0 && at < h && ink[at * w + x] === 1;
  };
  const some = (x, from, to) => range(from, to, 1).some((y) => inked(x, y));
  const columns = new Uint8Array(w);
  for (let x = 0; x < w; x++) {
    // An upright rule goes on above and below the print.
    const rule = some(x, band.y1 - 7, band.y1 - 4) && some(x, band.y2 + 4, band.y2 + 7);
    columns[x] = !rule && some(x, band.y1, band.y2) ? 1 : 0;
  }
  const shape = new Float32Array(75);
  columns.forEach((on, x) => (shape[Math.floor((x * 75) / w)] += on));
  const cells = [];
  const apart = Math.max(8, (band.y2 - band.y1) * 0.9);
  columns.forEach((on, x) => {
    if (!on) return;
    const last = cells.at(-1);
    if (last && x - last.x2 <= apart) last.x2 = x;
    else cells.push({ x1: x, x2: x });
  });
  return { ...band, shape, cells: cells.filter((c) => c.x2 - c.x1 >= 5) };
}

function likeness(a, b) {
  let [both, one, two] = [0, 0, 0];
  a.forEach((n, i) => {
    both += n * b[i];
    one += n * n;
    two += b[i] * b[i];
  });
  return both / Math.sqrt(one * two || 1);
}

/** Deposits look alike, and nothing else in the table looks like them. There must be exactly
 * as many matching lines as deposits read. If not, a line was missed, so nothing is marked. */
function deposits(lines, count) {
  let families = [];
  for (const line of lines) {
    const near = families.filter((family) => family.some((other) => likeness(line.shape, other.shape) > 0.82));
    families = [...families.filter((family) => !near.includes(family)), [...near.flat(), line]];
  }
  const [first, second] = families
    .filter((family) => family.length === count)
    .sort((one, two) => two[0].cells.length - one[0].cells.length);
  if (!first || first[0].cells.length === second?.[0].cells.length) return null;
  return first.sort((one, two) => one.y1 - two.y1);
}

async function fromInk(picture, area, rows) {
  if (rows.length < 3) return null; // too few to know a deposit by its looks
  const page = await inkIn(picture, area);
  const lean = leanOf(page);
  const lines = deposits(bandsOf(page, lean).map((band) => describe(page, lean, band)), rows.length);
  if (!lines) return null;
  const toBox = ({ x1, x2 }, { y1, y2 }, extra = 0) => {
    const edges = [x1, x2].flatMap((x) => [heightAt(page, lean, x, y1 - extra), heightAt(page, lean, x, y2 + extra)]);
    return {
      x1: area.x1 + (x1 / page.w) * (area.x2 - area.x1),
      x2: area.x1 + (x2 / page.w) * (area.x2 - area.x1),
      y1: area.y1 + (Math.min(...edges) / page.h) * (area.y2 - area.y1),
      y2: area.y1 + (Math.max(...edges) / page.h) * (area.y2 - area.y1),
    };
  };
  const usual = median(lines.map((line) => line.cells.length));
  return lines.map((line, i) => {
    const place = { row: toBox({ x1: 0, x2: page.w }, line, 6) };
    if (usual < 6 || line.cells.length !== usual) return place;
    // The official layout starts with the month and date, and ends with the three shares.
    // An older one has no month column. Its third cell names the month the money was due.
    const [first, second, third] = line.cells;
    const [month, date] = rows[i].wage_month.raw ? [first, second] : [third, first];
    return { ...place, month: toBox(month, line), date: toBox(date, line), share: toBox(line.cells.at(-3), line) };
  });
}

// --- What Sarvam did place exactly ---

const exact = (box) => (box && !box.wide ? box : null);

function fromReading(row) {
  const box = exact(row.box);
  if (!box) return null;
  const more = (box.y2 - box.y1) / 2;
  return {
    row: { ...box, y1: box.y1 - more, y2: box.y2 + more },
    month: exact(row.wage_month.box) ?? exact(row.due_month.box),
    date: exact(row.credited_on.box),
    share: exact(row.employee_share.box),
  };
}

function agrees({ row: line }, row) {
  const box = exact(row.box);
  return !box || (middle(box) > line.y1 && middle(box) < line.y2);
}

const tableAround = (rows) =>
  rows.flatMap((r) => [r.box, r.employee_share.box, r.wage_month.box]).find((box) => box?.wide);

async function find({ reading, pictures }) {
  const places = reading.rows.map(() => null);
  for (const [i, picture] of pictures.entries()) {
    const rows = reading.rows.filter((row) => row.kind === "contribution" && row.box?.page === i + 1);
    const table = tableAround(rows);
    let lines = picture.words && fromWords(picture.words, rows);
    lines ||= table && (await fromInk(picture, table, rows));
    if (!lines?.every((place, n) => agrees(place, rows[n]))) lines = rows.map(fromReading);
    lines.forEach((place, n) => (places[reading.rows.indexOf(rows[n])] = place && { page: i + 1, ...place }));
  }
  return places;
}

/** The place of every passbook row: boxes for the row, its month, date and share. Null where not found. */
export function placesOf(paper) {
  if (!found.has(paper.reading)) found.set(paper.reading, find(paper).catch(() => paper.reading.rows.map(() => null)));
  return found.get(paper.reading);
}
