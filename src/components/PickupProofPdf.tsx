/// <reference types="vite/client" />
import { useEffect, useRef, useState } from 'react';
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist';
import { getDocument, GlobalWorkerOptions, VerbosityLevel } from 'pdfjs-dist/legacy/build/pdf.mjs';
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';

GlobalWorkerOptions.workerSrc = workerUrl;

const resources = import.meta.glob<string>(
  '../../node_modules/pdfjs-dist/{cmaps,standard_fonts,wasm}/*.{bcmap,ttf,pfb,wasm}',
  { eager: true, import: 'default', query: '?url&no-inline' },
);
const resourceFolders = { cMapUrl: 'cmaps', standardFontDataUrl: 'standard_fonts', wasmUrl: 'wasm' };

class PreviewBinaryData {
  async fetch({ kind, filename }: { kind: keyof typeof resourceFolders; filename: string }) {
    const url = resources[`../../node_modules/pdfjs-dist/${resourceFolders[kind]}/${filename}`];
    if (!url) throw new Error('Sumber daya PDF tidak tersedia.');
    const response = await fetch(url);
    if (!response.ok) throw new Error('Sumber daya PDF tidak dapat dimuat.');
    return new Uint8Array(await response.arrayBuffer());
  }
}

export default function PickupProofPdf({ url, onPageRendered }: { url: string; onPageRendered: () => void }) {
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [page, setPage] = useState(1);
  const [painted, setPainted] = useState(0);
  const [error, setError] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    let cancelled = false;
    const task = getDocument({
      url, stopAtErrors: true, maxImageSize: 36_000_000,
      verbosity: VerbosityLevel.ERRORS, useWorkerFetch: false, BinaryDataFactory: PreviewBinaryData,
    });
    task.promise.then((loaded: PDFDocumentProxy) => {
      if (!cancelled) setPdf(loaded);
    }).catch(() => {
      if (!cancelled) setError(true);
    });
    return () => {
      cancelled = true;
      void task.destroy().catch(() => {});
    };
  }, [url]);

  useEffect(() => {
    const target = canvas.current;
    if (!pdf || !target) return;
    let cancelled = false;
    let render: RenderTask | undefined;
    setError(false);
    async function draw() {
      const documentPage = await pdf!.getPage(page);
      if (cancelled || !target) return;
      const { width, height } = documentPage.getViewport({ scale: 1 });
      const viewport = documentPage.getViewport({ scale: 1280 / Math.max(width, height) });
      target.width = Math.ceil(viewport.width);
      target.height = Math.ceil(viewport.height);
      render = documentPage.render({ canvas: target, viewport });
      await render.promise;
      if (!cancelled) {
        setPainted(page);
        onPageRendered();
      }
    }
    void draw().catch(() => {
      if (!cancelled) setError(true);
    });
    return () => {
      cancelled = true;
      render?.cancel();
    };
  }, [page, pdf, onPageRendered]);

  const label = pdf ? `Halaman ${page} dari ${pdf.numPages}` : '';
  return (
    <>
      <div className="sip-proof-document">
        <canvas ref={canvas} role="img" aria-label={label || 'Pratinjau PDF'} hidden={painted !== page || error} />
        {error ? <p className="sip-proof-notice sip-proof-notice--warning" role="alert">Pratinjau PDF tidak dapat dimuat. Gunakan Buka di tab baru untuk memeriksa surat.</p>
          : painted !== page && <p className="sip-muted text-sm" role="status">Memuat halaman PDF…</p>}
      </div>
      {pdf && (
        <div className="sip-proof-viewer-footer">
          <span className="sip-muted text-xs" aria-live="polite">{label}</span>
          {pdf.numPages > 1 && <div className="flex flex-wrap gap-2">
            <button type="button" className="sip-button-secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>Halaman sebelumnya</button>
            <button type="button" className="sip-button-secondary" disabled={page >= pdf.numPages} onClick={() => setPage(page + 1)}>Halaman berikutnya</button>
          </div>}
        </div>
      )}
    </>
  );
}
