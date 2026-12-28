// The PDF reader, served by us. Its helper runs from memory, so files can be read without a network.
const HOME = "/vendor/pdfjs/";

// iPhones got this function only in 2024. The reader and its helper both need it.
const OLDER_PHONES = `Promise.withResolvers ??= function () {
  let resolve, reject;
  const promise = new this((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
};
`;

function patch() {
  Promise.withResolvers ??= function () {
    let resolve;
    let reject;
    const promise = new this((yes, no) => {
      resolve = yes;
      reject = no;
    });
    return { promise, resolve, reject };
  };
}

export async function pdfLibrary() {
  patch();
  const [pdf, helper] = await Promise.all([
    import(`${HOME}pdf.min.js`),
    fetch(`${HOME}pdf.worker.min.js`).then((reply) => {
      if (!reply.ok) throw new Error("no helper");
      return reply.blob();
    }),
  ]);
  pdf.GlobalWorkerOptions.workerSrc = URL.createObjectURL(new Blob([OLDER_PHONES, helper], { type: "text/javascript" }));
  return pdf;
}
