// Reads the text of a PDF on this phone. Nothing here uses the network once `prepare` is done.
import { pdfLibrary } from "../js/pdf-library.js";

export const MOST_PAGES = 150;
let library;

export class PdfProblem extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

/** Fetches the reader ahead of time, so that a file can be opened in flight mode. */
export const prepare = () => (library ??= pdfLibrary().catch((error) => {
  library = undefined;
  throw error;
}));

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
  let givenUp = null;
  task.onPassword = (use) => password(tries++ > 0).then(use, (error) => {
    givenUp = error;
    task.destroy();
  });
  const book = await task.promise.catch(() => {
    throw givenUp ?? new PdfProblem("file");
  });
  if (book.numPages > MOST_PAGES) throw new PdfProblem("too_long");
  const pages = [];
  for (let n = 1; n <= book.numPages; n++) {
    reading(n, book.numPages);
    const page = await book.getPage(n);
    pages.push({ words: await wordsOf(pdf, page) });
    page.cleanup();
  }
  await book.destroy();
  if (!pages.some((page) => page.words.length > 12)) throw new PdfProblem("not_text");
  return pages;
}
