// The rubber stamp: a double frame, the word for "deposited", and the bank's date.
const NS = "http://www.w3.org/2000/svg";

function shape(name, attributes, text) {
  const node = document.createElementNS(NS, name);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  if (text) node.textContent = text;
  return node;
}

export function stamp(word, date) {
  const svg = shape("svg", { viewBox: "0 0 200 96", class: "stamp", role: "img", "aria-label": [word, date].join(" ") });
  const ink = shape("g", { filter: "url(#ink)" });
  const longWord = word.length > 7;
  ink.append(
    shape("rect", { x: 4, y: 4, width: 192, height: 88, rx: 9, class: "frame thick" }),
    shape("rect", { x: 12, y: 12, width: 176, height: 72, rx: 4, class: "frame" }),
    shape("text", { x: 100, y: date ? 51 : 62, class: longWord ? "word long" : "word" }, word),
  );
  if (date) ink.append(shape("text", { x: 100, y: 75, class: "date" }, date));
  svg.append(ink);
  return svg;
}
