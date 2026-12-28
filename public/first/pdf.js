// Reads the text of a PDF on this phone. Nothing here uses the network once `prepare` is done.
const HOME = "/vendor/pdfjs/";
const MOST_PAGES = 80;
let library;

export class PdfProblem extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

/** Fetches the reader ahead of time, so that a file can be opened in flight mode. */
export const prepare = () => (library ??= load().catch((error) => {
  library = undefined;
  throw error;
}));

async function load() {
  const [pdf, worker] = await Promise.all([
    import(`${HOME}pdf.min.js`),
    fetch(`${HOME}pdf.worker.min.js`).then((reply) => reply.blob()),
  ]);
  pdf.GlobalWorkerOptions.workerSrc = URL.createObjectURL(new Blob([worker], { type: "text/javascript" }));
  return pdf;
}

async function wordsOf(pdf, page) {
  const view = page.getViewport({ scale: 1 });
  const { items } = await page.getTextContent();
  return items.filter((item) => item.str?.trim()).map((item) => {
    const [, , c, d, x, y] = pdf.Util.transform(view.transform, item.transform);
    const height = Math.hypot(c, d);
    return { text: item.str, x1: x / view.width, x2: (x + item.width) / view.width, y1: (y - height) / view.height, y2: y / view.height };
  });
}

/** The words of every page with their places, as `readStatement` wants them. */
export async function pagesOf(file, { password, reading = () => {} }) {
  const pdf = await prepare().catch(() => {
    throw new PdfProblem("offline");
  });
  const task = pdf.getDocument({ data: await file.arrayBuffer(), isEvalSupported: false });
  let tries = 0;
  task.onPassword = async (use) => use(await password(tries++ > 0));
  const book = await task.promise.catch(() => {
    throw new PdfProblem("file");
  });
  const pages = [];
  for (let n = 1; n <= Math.min(book.numPages, MOST_PAGES); n++) {
    reading(n, book.numPages);
    const page = await book.getPage(n);
    pages.push({ words: await wordsOf(pdf, page) });
    page.cleanup();
  }
  await book.destroy();
  if (!pages.some((page) => page.words.length > 12)) throw new PdfProblem("not_text");
  return pages;
}
