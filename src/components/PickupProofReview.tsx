import { lazy, Suspense, useCallback, useEffect, useId, useRef, useState } from 'react';
import { pickupProofPreviewUrl, pickupProofUrl } from '../data/api';
import { hydrateFromBackend, reviewPickupProof } from '../data/db';
import type { Peminjaman, VerifikasiBuktiPengambilan } from '../types';
import { fmtShortDate } from '../utils';

export const proofFormats = { 'application/pdf': 'PDF', 'image/jpeg': 'JPG', 'image/png': 'PNG' } as const;
const PickupProofPdf = lazy(() => import('./PickupProofPdf'));
const reviewLabels = { unggah: 'Surat diunggah', ganti: 'Surat pengganti diunggah', terima: 'Surat diverifikasi', tolak: 'Perbaikan diminta', revisi: 'Pengajuan direvisi' };
const eventDate = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Jakarta' });
type ProofFormat = typeof proofFormats[keyof typeof proofFormats];
type Preview = { version: number } & (
  { status: 'ready'; url: string; format: ProofFormat } | { status: 'unreadable' }
);

function eventTime(event: VerifikasiBuktiPengambilan['riwayat'][number]) {
  return `${eventDate.format(new Date(event.waktu))} WIB`;
}

function ProofHistory({ proof }: { proof?: VerifikasiBuktiPengambilan | null }) {
  const events = proof?.riwayat;
  if (!events?.length) return null;

  const recent = events.at(-1)!;
  return (
    <section className="sip-proof-review-card">
      <h4>Riwayat bukti</h4>
      <p className="mt-1 break-words text-[13px] font-semibold">{reviewLabels[recent.aksi]}</p>
      <p className="sip-muted break-words text-xs">Versi {proof?.versi} · {eventTime(recent)}</p>
      <details className="mt-2 border-t border-[var(--sip-border)] pt-1 text-xs">
        <summary className="sip-muted min-h-8 cursor-pointer py-2 font-medium">Lihat riwayat ({events.length})</summary>
        <ul className="space-y-2">
          {events.map((event, index) => <li key={index} className="break-words">
            {reviewLabels[event.aksi]} · {event.petugas} · {eventTime(event)}
            {event.catatan && <p className="mt-0.5 whitespace-pre-wrap">{event.catatan}</p>}
          </li>)}
        </ul>
      </details>
    </section>
  );
}

export default function PickupProofReview({ loan, proofEligible, openRequest }: { loan: Peminjaman; proofEligible: boolean; openRequest?: number }) {
  const proof = loan.verifikasi_bukti;
  const version = proof?.versi ?? 0;
  const attached = Boolean(loan.bukti_pengambilan);
  const verified = proof?.status === 'terverifikasi';
  const needsCorrection = proof?.status === 'perlu_perbaikan';
  const canReview = proofEligible && attached && !verified && !needsCorrection;
  const canOpen = canReview || (verified && attached);
  const [file, setFile] = useState<Preview | null>(null);
  const [busy, setBusy] = useState<'open' | 'submit' | null>(null);
  const [checked, setChecked] = useState(false);
  const [visibleDocument, setVisibleDocument] = useState(false);
  const [imageError, setImageError] = useState(false);
  const revealDocument = useCallback(() => setVisibleDocument(true), []);
  const [changing, setChanging] = useState(false);
  const [note, setNote] = useState('');
  const [approvalNote, setApprovalNote] = useState('');
  const [error, setError] = useState('');
  const controller = useRef<AbortController | null>(null);
  const handledOpenRequest = useRef<number | undefined>(undefined);
  const viewerHeading = useRef<HTMLHeadingElement>(null);
  const statusMessage = useRef<HTMLDivElement>(null);
  const noteInput = useRef<HTMLTextAreaElement>(null);
  const correctionButton = useRef<HTMLButtonElement>(null);
  const focusDecision = useRef(false);
  const noteErrorId = useId();
  const preview = canOpen && file?.version === version ? file : null;
  const fileUrl = file?.status === 'ready' ? file.url : null;
  const archived = verified ? proof.riwayat.filter(event => event.aksi === 'terima').at(-1) : undefined;

  useEffect(() => () => { if (fileUrl) URL.revokeObjectURL(fileUrl); }, [fileUrl]);
  useEffect(() => () => controller.current?.abort(), []);
  useEffect(() => {
    if (!preview) return;
    viewerHeading.current?.focus({ preventScroll: true });
    viewerHeading.current?.scrollIntoView({ block: 'start' });
  }, [preview]);
  useEffect(() => {
    const heading = viewerHeading.current;
    if (visibleDocument && document.activeElement === heading) heading?.scrollIntoView({ block: 'start' });
  }, [visibleDocument]);
  useEffect(() => {
    if (changing) noteInput.current?.focus();
  }, [changing]);
  useEffect(() => {
    if (preview || !focusDecision.current) return;
    focusDecision.current = false;
    statusMessage.current?.focus();
  }, [preview, busy]);

  const open = useCallback(async () => {
    if (!canOpen || busy || controller.current) return;
    const request = new AbortController();
    controller.current = request;
    setFile(null);
    setChecked(false);
    setVisibleDocument(false);
    setImageError(false);
    setChanging(false);
    setNote('');
    setApprovalNote('');
    setError('');
    setBusy('open');
    try {
      const response = await fetch(pickupProofPreviewUrl(loan.id, version), { credentials: 'include', signal: request.signal });
      if (response.status === 422) {
        setFile({ status: 'unreadable', version });
        return;
      }
      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        if (response.status === 401 || response.status === 409) void hydrateFromBackend();
        throw new Error(payload.error || 'Surat belum dapat dibuka.');
      }
      const contents = await response.blob();
      if (request.signal.aborted) return;
      const format = proofFormats[contents.type as keyof typeof proofFormats];
      if (!format) {
        setFile({ status: 'unreadable', version });
        return;
      }
      setFile({ status: 'ready', version, url: URL.createObjectURL(contents), format });
    } catch (error) {
      if (!request.signal.aborted) setError(error instanceof Error ? error.message : 'Surat belum dapat dibuka.');
    } finally {
      if (!request.signal.aborted) setBusy(null);
      if (controller.current === request) controller.current = null;
    }
  }, [busy, canOpen, loan.id, version]);

  useEffect(() => {
    if (openRequest === undefined || handledOpenRequest.current === openRequest || !canReview || busy) return;
    const frame = requestAnimationFrame(() => {
      handledOpenRequest.current = openRequest;
      if (preview?.status === 'ready') {
        viewerHeading.current?.focus();
      } else {
        void open();
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [busy, canReview, open, openRequest, preview]);

  async function decide(action: 'terima' | 'tolak') {
    if (!canReview || !preview || busy || (action === 'terima' && (preview.status !== 'ready' || !visibleDocument || !checked))) return;
    setError('');
    if (action === 'tolak' && !note.trim()) {
      setError('Jelaskan bagian surat yang perlu diperbaiki.');
      noteInput.current?.focus();
      return;
    }
    setBusy('submit');
    try {
      await reviewPickupProof(loan.id, action, preview.version, action === 'tolak' ? note.trim() : approvalNote.trim());
      focusDecision.current = true;
      setFile(null);
      setChecked(false);
      setChanging(false);
      setNote('');
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Keputusan belum tersimpan.');
      void hydrateFromBackend();
    } finally {
      setBusy(null);
    }
  }

  const label = verified ? 'Surat terverifikasi' : !attached ? 'Belum diunggah'
    : needsCorrection ? 'Perlu perbaikan' : !proofEligible ? 'Menunggu konfirmasi pengambilan' : 'Menunggu verifikasi TU';
  const download = pickupProofUrl(loan.id, version);

  return (
    <section className="sip-panel min-w-0 overflow-hidden text-left text-sm" data-proof-reader={preview ? '' : undefined}>
      <div className={preview ? 'sip-proof-review-heading' : 'space-y-3 p-3 sm:p-4'}>
        <h3 ref={viewerHeading} tabIndex={-1} className="font-semibold">{preview ? (canReview ? 'Periksa surat bukti pengambilan' : 'Surat bukti pengambilan') : 'Surat bukti pengambilan'}</h3>
        {!preview && (
          <>
            <div ref={statusMessage} role="status" tabIndex={-1} className={`sip-proof-notice sip-proof-notice--${verified ? 'success' : needsCorrection ? 'warning' : 'info'}`}>
              <strong className="block">{label}</strong>
              {verified && <p><span>Surat sudah diarsipkan</span>{archived ? ` · ${eventTime(archived)}` : ''}
                {loan.status === 'disetujui' && ' · Pengambilan dapat dicatat sesuai jadwal dan ketersediaan barang.'}</p>}
              {needsCorrection && proof.catatan && <p className="whitespace-pre-wrap break-words">{proof.catatan}</p>}
            </div>
            <div className="flex flex-wrap gap-2">
              {canOpen && <button type="button" className={canReview ? 'sip-button' : 'sip-button-secondary'} disabled={Boolean(busy)} onClick={() => void open()}>
                {busy === 'open' ? 'Membuka surat…' : canReview ? 'Tampilkan surat untuk diperiksa' : 'Lihat surat'}
              </button>}
              {attached && !canReview && <a className="sip-proof-link" href={download}>Unduh surat</a>}
            </div>
            <ProofHistory proof={proof} />
          </>
        )}
      </div>
      {preview && (
        <div className="sip-proof-review-layout p-3 sm:p-4">
          <section aria-label="Pratinjau surat bertanda tangan" className="sip-panel min-w-0 overflow-hidden">
            {preview.status === 'ready' ? <>
              <div className="sip-proof-viewer-toolbar">
                <div className="flex min-w-0 items-center gap-2 text-[13px] font-semibold">
                  <span className="sip-proof-format">{preview.format}</span>
                  <span>Surat bukti pengambilan</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  <a className="sip-proof-link" href={preview.url} target="_blank" rel="noreferrer" onClick={revealDocument}>Buka di tab baru</a>
                  <a className="sip-button-secondary" href={preview.url} download={`bukti-pengambilan-${loan.kode}.${preview.format.toLowerCase()}`}>Unduh surat</a>
                </div>
              </div>
              {preview.format === 'PDF'
                ? <Suspense fallback={<p className="sip-proof-document" role="status">Memuat pratinjau PDF…</p>}><PickupProofPdf key={preview.url} url={preview.url} onPageRendered={revealDocument} /></Suspense>
                : <div className="sip-proof-document">
                  {imageError ? <p className="sip-proof-notice sip-proof-notice--warning" role="alert">Gambar tidak bisa ditampilkan. Gunakan Buka di tab baru untuk memeriksa surat.</p>
                    : <img src={preview.url} onLoad={revealDocument} onError={() => setImageError(true)} alt="Surat bukti pengambilan yang diunggah peminjam" />}
                </div>}
            </> : (
              <div role="status" className="sip-proof-notice sip-proof-notice--warning m-3">
                <strong className="block">Surat tidak dapat dibuka</strong>
                <p>{canReview ? 'Minta peminjam mengunggah foto atau scan yang bisa dibaca.' : 'Coba unduh berkas yang diarsipkan.'}</p>
              </div>
            )}
          </section>
          <aside className="grid min-w-0 gap-3" aria-label="Data dan keputusan pemeriksaan">
            <section className="sip-proof-review-card">
              <h4>Data transaksi</h4>
              <span className="sip-proof-format my-2">{label}</span>
              <dl className="sip-proof-data">
                <div><dt>Kode transaksi</dt><dd>{loan.kode}</dd></div>
                <div><dt>Peminjam</dt><dd>{loan.peminjam_nama}</dd></div>
                <div><dt>Barang diambil</dt><dd>{loan.tgl_ambil_aktual ? fmtShortDate(loan.tgl_ambil_aktual) : '—'}</dd></div>
                <div><dt>Versi surat</dt><dd>{version ? `Versi ${version}` : 'Berkas awal'}</dd></div>
              </dl>
            </section>
            {canReview && <section className="sip-proof-review-card space-y-2">
              {changing ? <>
                <h4>Catatan untuk peminjam</h4>
                <label className="block text-[13px] font-medium">
                  Bagian yang perlu diperbaiki
                  <textarea ref={noteInput} className="mt-1 block w-full rounded-lg border border-[var(--sip-border)] px-2.5 py-2" rows={3} maxLength={1000}
                    value={note} disabled={Boolean(busy)} aria-invalid={Boolean(error) || undefined} aria-describedby={error ? noteErrorId : undefined}
                    onChange={event => { setNote(event.target.value); setError(''); }} />
                </label>
                <p className="sip-muted text-xs">Catatan ini tampil di dekat tombol Unggah ulang.</p>
                <div className="flex flex-wrap gap-2">
                  <button type="button" className="sip-button" disabled={Boolean(busy)} onClick={() => void decide('tolak')}>Kirim permintaan perbaikan</button>
                  <button type="button" className="sip-button-link" disabled={Boolean(busy)} onClick={() => {
                    setChanging(false); setError('');
                    requestAnimationFrame(() => correctionButton.current?.focus());
                  }}>Batal</button>
                </div>
              </> : <>
                <h4>Keputusan pemeriksaan</h4>
                {preview.status === 'ready' && <>
                  <label className="flex min-h-11 items-start gap-2 rounded-lg border border-[var(--sip-border)] bg-slate-50 p-2.5 text-[13px] font-semibold">
                    <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-[var(--sip-blue)]" checked={checked}
                      disabled={!visibleDocument || Boolean(busy)} onChange={event => setChecked(event.target.checked)} />
                    Saya sudah memeriksa kecocokan surat dan tanda tangannya.
                  </label>
                  <p className="sip-muted text-xs">{visibleDocument ? 'Centang setelah memeriksa surat agar tombol verifikasi aktif.' : 'Tunggu pratinjau atau buka surat di tab baru untuk memeriksanya.'}</p>
                  {checked && <details>
                    <summary className="sip-muted cursor-pointer py-1 text-xs font-medium">Tambah catatan pemeriksaan (opsional)</summary>
                    <textarea aria-label="Catatan pemeriksaan" className="mt-1 block w-full rounded-lg border border-[var(--sip-border)] px-2.5 py-2"
                      rows={2} maxLength={1000} value={approvalNote} onChange={event => setApprovalNote(event.target.value)} disabled={Boolean(busy)} />
                  </details>}
                  <button type="button" className="sip-button w-full" disabled={!visibleDocument || !checked || Boolean(busy)} onClick={() => void decide('terima')}>Verifikasi dan arsipkan</button>
                </>}
                <button ref={correctionButton} type="button" className="sip-button-secondary w-full" disabled={Boolean(busy)} onClick={() => { setChanging(true); setError(''); }}>Minta perbaikan</button>
              </>}
            </section>}
            <ProofHistory proof={proof} />
          </aside>
        </div>
      )}
      {error && <p id={noteErrorId} role="alert" className="sip-proof-notice sip-proof-notice--error mx-3 mb-3 sm:mx-4">{error}</p>}
    </section>
  );
}
