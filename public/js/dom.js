// Builds elements. Text always goes in as text, never as HTML.
export function el(tag, options = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(options)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === "class") node.className = value;
    else if (key === "on") for (const [event, run] of Object.entries(value)) node.addEventListener(event, run);
    else if (key === "style") Object.assign(node.style, value);
    else node.setAttribute(key, value === true ? "" : value);
  }
  node.append(...children.flat(Infinity).filter((child) => child !== null && child !== undefined && child !== false));
  return node;
}

const ICONS = {
  camera: "M4 8h3.5l1.6-2.5h5.8L16.5 8H20v11H4zM12 16.5a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4z",
  mic: "M12 3.5a2.7 2.7 0 0 0-2.7 2.7v5a2.7 2.7 0 0 0 5.4 0v-5A2.7 2.7 0 0 0 12 3.5zM6 11a6 6 0 0 0 12 0M12 17v3.5M8.5 20.5h7",
  speaker: "M4 9.5h3.5L12 6v12l-4.5-3.5H4zM15.5 9a4 4 0 0 1 0 6M18 6.5a7.6 7.6 0 0 1 0 11",
  muted: "M4 9.5h3.5L12 6v12l-4.5-3.5H4zM16 9.5l5 5M21 9.5l-5 5",
  stop: "M7 7h10v10H7z",
  close: "M6 6l12 12M18 6L6 18",
  back: "M14.5 5.5L8 12l6.5 6.5",
  next: "M9.5 5.5L16 12l-6.5 6.5",
  clock: "M12 20.5a8.5 8.5 0 1 0 0-17 8.5 8.5 0 0 0 0 17zM12 7.5V12l3 2",
  pen: "M4.5 19.5l1-4L16 5l3 3L8.5 18.5zM13.5 7.5l3 3",
  again: "M5 12a7 7 0 1 0 2.2-5.1M5 4.5v3.7h3.7",
  paper: "M6.5 3.5h7.5l4 4v13H6.500zM14 3.500v4h4M9.500 12h5.500M9.500 15.500h5.500",
  page: "M6 3.500h12.500v17H6zM9 3.500v17M11.500 8.500h4.500M11.500 12h4.500",
  bag: "M5 8.500h14l-1 11.500H6zM9 8.500V7a3 3 0 0 1 6 0v1.500",
  tax: "M7 3.500h10v17l-2.500-1.500L12 20.500 9.500 19 7 20.500zM9.700 8h4.600M9.700 10.600h4.600M10.500 8c3 0 3 2.600 0 2.600l3 3.400",
  flag: "M6.500 20.500v-16M6.500 5h11l-2.500 3.700 2.500 3.800h-11",
  lock: "M6.500 11h11v9h-11zM8.800 11V8a3.200 3.200 0 0 1 6.400 0v3M12 14.500v2",
  book: "M5 5.500c3-1 5-1 7 .7 2-1.700 4-1.700 7-.7v13c-3-1-5-1-7 .7-2-1.700-4-1.700-7-.7zM12 6.200v13",
};

export function icon(name) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("class", "icon");
  const path = document.createElementNS(svg.namespaceURI, "path");
  path.setAttribute("d", ICONS[name]);
  svg.append(path);
  return svg;
}

export const wait = (ms) => new Promise((done) => setTimeout(done, ms));
export const stillness = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
