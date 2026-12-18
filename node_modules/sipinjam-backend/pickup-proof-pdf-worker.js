import { fileURLToPath } from 'node:url';
import { parentPort, workerData } from 'node:worker_threads';
import { getDocument, VerbosityLevel } from 'pdfjs-dist/legacy/build/pdf.mjs';

const resources = new URL('../../', import.meta.resolve('pdfjs-dist/legacy/build/pdf.mjs'));
const resourcePath = name => `${fileURLToPath(new URL(name, resources))}/`;
const maxPages = 20;
const maxRenderedSide = 512;

function hasUnreadableImage(objects) {
  // PDF.js resolves an image that failed asynchronous decoding to null and may still finish the render.
  for (const [, decoded] of objects) if (decoded === null) return true;
  return false;
}

async function canRender({ data, maxPixels }) {
  const task = getDocument({
    data, stopAtErrors: true, maxImageSize: maxPixels, verbosity: VerbosityLevel.ERRORS,
    cMapUrl: resourcePath('cmaps'), standardFontDataUrl: resourcePath('standard_fonts'),
    iccUrl: resourcePath('iccs'), wasmUrl: resourcePath('wasm'),
  });
  try {
    const pdf = await task.promise;
    if (pdf.numPages < 1 || pdf.numPages > maxPages) return false;
    for (let number = 1; number <= pdf.numPages; number++) {
      const page = await pdf.getPage(number);
      const { width, height } = page.getViewport({ scale: 1 });
      if (![width, height].every(side => Number.isFinite(side) && side > 0)) return false;
      const viewport = page.getViewport({ scale: Math.min(1, maxRenderedSide / Math.max(width, height)) });
      const canvas = pdf.canvasFactory.create(Math.ceil(viewport.width), Math.ceil(viewport.height));
      try {
        await page.render({ canvas: canvas.canvas, viewport }).promise;
        if (hasUnreadableImage(page.objs) || hasUnreadableImage(page.commonObjs)) return false;
      } finally {
        pdf.canvasFactory.destroy(canvas);
        page.cleanup();
      }
    }
    return true;
  } finally {
    await task.destroy();
  }
}

try {
  parentPort.postMessage(await canRender(workerData));
} catch {
  parentPort.postMessage(false);
}
