// Turns whatever a person adds into upright JPEG pictures. The server reads exactly
// these, so the boxes it sends back fit them.
import { Problem } from "./api.js";

const LONGEST = 1800;
const PAGES = 3;
const PDF = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.10.38/";

const toBlob = (canvas, quality) => new Promise((done) => canvas.toBlob(done, "image/jpeg", quality));

async function finish(canvas, limit) {
  let blob = await toBlob(canvas, 0.82);
  for (let quality = 0.7; blob.size > limit && quality > 0.3; quality -= 0.15) blob = await toBlob(canvas, quality);
  if (blob.size > limit) throw new Problem("too_big");
  return { blob, url: URL.createObjectURL(blob) };
}

function drawn(source, width, height) {
  const scale = Math.min(1, LONGEST / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const paper = canvas.getContext("2d");
  paper.fillStyle = "#fff";
  paper.fillRect(0, 0, canvas.width, canvas.height);
  paper.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

async function fromPhoto(file, limit) {
  // An <img> turns a phone photo upright by itself.
  const image = new Image();
  image.src = URL.createObjectURL(file);
  try {
    await image.decode();
  } catch {
    throw new Problem("wrong_type");
  }
  const picture = await finish(drawn(image, image.naturalWidth, image.naturalHeight), limit);
  URL.revokeObjectURL(image.src);
  return [picture];
}

async function fromPdf(file, limit, askPassword, most) {
  const pdf = await import(`${PDF}pdf.min.mjs`);
  // A worker from another site must be started from a blob.
  const starter = new Blob([`import "${PDF}pdf.worker.min.mjs";`], { type: "text/javascript" });
  pdf.GlobalWorkerOptions.workerSrc = URL.createObjectURL(starter);
  const task = pdf.getDocument({ data: await file.arrayBuffer(), isEvalSupported: false });
  task.onPassword = async (use) => use(await askPassword());
  const book = await task.promise.catch(() => {
    throw new Problem("pdf");
  });
  const pictures = [];
  for (let n = 1; n <= Math.min(book.numPages, most); n++) {
    const page = await book.getPage(n);
    const size = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: LONGEST / Math.max(size.width, size.height) });
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    await page.render({ canvasContext: canvas.getContext("2d"), viewport, background: "#fff" }).promise;
    const { items } = await page.getTextContent();
    const words = items.filter((item) => item.str?.trim()).map((item) => {
      const [, , c, d, x, y] = pdf.Util.transform(viewport.transform, item.transform);
      const [left, foot] = [x / viewport.width, y / viewport.height];
      const box = { x1: left, x2: left + item.width * viewport.scale / viewport.width, y1: foot - Math.hypot(c, d) / viewport.height, y2: foot };
      return { text: item.str, ...box };
    });
    pictures.push({ ...(await finish(canvas, limit)), words });
    canvas.width = 0;
  }
  await book.destroy();
  return pictures;
}

export async function picturesFrom(file, { kind, askPassword }) {
  const most = kind === "passbook" ? PAGES : 1;
  const limit = 3_600_000 / most;
  const isPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
  return isPdf ? fromPdf(file, limit, askPassword, most) : fromPhoto(file, limit);
}
