// pdf.js ships no types for its worker bundle; the plugin only hands it to pdf.js as its fake worker.
declare module "pdfjs-dist/build/pdf.worker.min.mjs" {
  export const WorkerMessageHandler: unknown;
}
