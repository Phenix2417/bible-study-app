// Loads Mozilla's PDF.js (served by the Bible Study server under /vendor/pdfjs) for the web build of the app, which
// can't import a file by its address itself (the bundler takes over import()). The app adds this as a module script
// and waits for the "pdfjs-ready" event. window.__pdfjsBase: the server's address ('' = this one).
const base = window.__pdfjsBase || '';
import(`${base}/vendor/pdfjs/pdf.min.mjs`).then((lib) => {
  lib.GlobalWorkerOptions.workerSrc = `${base}/vendor/pdfjs/pdf.worker.min.mjs`;
  window.__pdfjsLib = lib;
  window.dispatchEvent(new Event('pdfjs-ready'));
}, (e) => {
  window.__pdfjsError = String((e && e.message) || e);
  window.dispatchEvent(new Event('pdfjs-ready'));
});
