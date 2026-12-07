import { Worker } from 'node:worker_threads';
import sharp from 'sharp';
import { fail } from './loan-rules.js';

const maxBytes = 2 * 1024 * 1024;
const maxPixels = 36_000_000;
const maxConcurrentValidations = 2;
const signatures = [
  ['application/pdf', Buffer.from('%PDF-')],
  ['image/png', Buffer.from('89504e470d0a1a0a', 'hex')],
  ['image/jpeg', Buffer.from('ffd8ff', 'hex')],
];
let activeValidations = 0;

export function pickupProofSignature(data) {
  if (!Buffer.isBuffer(data) || data.length > maxBytes) return null;
  return signatures.find(([, signature]) => data.subarray(0, signature.length).equals(signature))?.[0] ?? null;
}

function canRenderPdf(data) {
  return new Promise(resolve => {
    const worker = new Worker(new URL('./pickup-proof-pdf-worker.js', import.meta.url), {
      workerData: { data: Uint8Array.from(data), maxPixels },
      resourceLimits: { maxOldGenerationSizeMb: 128 },
    });
    const timeout = setTimeout(() => void worker.terminate(), 8000);
    worker.on('error', () => resolve(false));
    worker.once('message', readable => resolve(readable === true));
    worker.once('exit', () => {
      clearTimeout(timeout);
      resolve(false);
    });
  });
}

export async function pickupProofType(data) {
  const type = pickupProofSignature(data);
  if (!type) return null;
  if (activeValidations >= maxConcurrentValidations) fail('Pemeriksaan lampiran sedang sibuk. Coba lagi sebentar.', 503);
  activeValidations++;
  try {
    if (type === 'application/pdf') return await canRenderPdf(data) ? type : null;
    // Force pixel decoding, including inputs that expose valid image metadata followed by corrupt data.
    await sharp(data, { failOn: 'warning', limitInputPixels: maxPixels })
      .resize({ width: 128, height: 128, fit: 'inside', withoutEnlargement: true, fastShrinkOnLoad: false })
      .raw().timeout({ seconds: 5 }).toBuffer();
    return type;
  } catch {
    return null;
  } finally {
    activeValidations--;
  }
}
