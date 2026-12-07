import { useEffect, useId, useRef, useState } from 'react';
import type { Peminjaman } from '../types';
import { pickupProofPreviewUrl, pickupProofUrl } from '../data/api';
import { getPeminjaman, hydrateFromBackend, reviewPickupProof, uploadPickupProof } from '../data/db';
import { canUploadPickupProof } from '../../shared/loan-time.js';

const reviewLabels = { unggah: 'Surat diunggah', ganti: 'Surat diganti', terima: 'Surat diverifikasi', tolak: 'Perbaikan diminta' };
const eventDate = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Jakarta' });
type ReviewFile = { loanId: string; version: number } & (
  { status: 'ready'; url: string; extension: 'pdf' | 'png' | 'jpg' } | { status: 'unreadable' }
);

export default function PickupProof({ loan, editable = false, reviewable = false }: { loan: Peminjaman; editable?: boolean; reviewable?: boolean }) {
  const [file, setFile] = useState<File | null>(null);
  const [sending, setSending] = useState(false);
  const [note, setNote] = useState('');
  const [reviewFile, setReviewFile] = useState<ReviewFile | null>(null);
  const [checkedSignature, setCheckedSignature] = useState(false);
  const [error, setError] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const correctionId = useId();
  const previewRequest = useRef<AbortController | null>(null);
  const current = getPeminjaman().find(item => item.id === loan.id) || loan;
  const attached = Boolean(current.bukti_pengambilan);
  const proof = current.verifikasi_bukti;
  const pickupConfirmed = canUploadPickupProof(current);
  const verified = proof?.status === 'terverifikasi';
  const needsCorrection = proof?.status === 'perlu_perbaikan';
  const canEdit = editable && pickupConfirmed && !verified;
  const canReview = reviewable && pickupConfirmed && attached && (!proof || proof.status === 'menunggu_verifikasi');
  const proofVersion = proof?.versi ?? 0;
  const preview = canReview && reviewFile?.loanId === loan.id && reviewFile.version === proofVersion ? reviewFile : null;
  const fileUrl = reviewFile?.status === 'ready' ? reviewFile.url : null;
  useEffect(() => () => { if (fileUrl) URL.revokeObjectURL(fileUrl); }, [fileUrl]);
  useEffect(() => () => previewRequest.current?.abort(), []);

  const upload = async () => {
    if (!canEdit || !file || sending) return;
    setError('');
    if (file.size > 2 * 1024 * 1024 || !/\.(pdf|jpe?g|png)$/i.test(file.name)) {
      setError('Pilih PDF, JPG, atau PNG berukuran maksimal 2 MB.');
      return;
    }
    setSending(true);
    try {
      await uploadPickupProof(loan.id, file);
      setFile(null);
      if (input.current) input.current.value = '';
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Lampiran belum tersimpan. Coba unggah kembali.');
    } finally {
      setSending(false);
    }
  };

  async function openReview() {
    if (!canReview || sending) return;
    const controller = new AbortController();
    previewRequest.current = controller;
    setError('');
    setCheckedSignature(false);
    setReviewFile(null);
    setSending(true);
    try {
      const identity = { loanId: loan.id, version: proofVersion };
      const response = await fetch(pickupProofPreviewUrl(loan.id, proofVersion), { credentials: 'include', signal: controller.signal });
      if (response.status === 422) {
        setReviewFile({ ...identity, status: 'unreadable' });
        return;
      }
      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        if (response.status === 401 || response.status === 409) void hydrateFromBackend();
        throw new Error(payload.error || 'Surat belum dapat dibuka.');
      }
      const contents = await response.blob();
      if (controller.signal.aborted) return;
      const extension = contents.type === 'application/pdf' ? 'pdf' : contents.type === 'image/png' ? 'png' : 'jpg';
      setReviewFile({ ...identity, status: 'ready', url: URL.createObjectURL(contents), extension });
    } catch (error) {
      if (!controller.signal.aborted) setError(error instanceof Error ? error.message : 'Surat belum dapat dibuka.');
    } finally {
      if (!controller.signal.aborted) setSending(false);
      if (previewRequest.current === controller) previewRequest.current = null;
    }
  }

  async function review(aksi: 'terima' | 'tolak') {
    if (!preview || sending || (aksi === 'terima' && (preview.status !== 'ready' || !checkedSignature))) return;
    setError('');
    if (aksi === 'tolak' && !note.trim()) {
      setError('Jelaskan bagian surat yang perlu diperbaiki.');
      return;
    }
    setSending(true);
    try {
      await reviewPickupProof(loan.id, aksi, preview.version, note.trim());
      setReviewFile(null);
      setCheckedSignature(false);
      setNote('');
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Keputusan belum tersimpan.');
      void hydrateFromBackend();
    } finally {
      setSending(false);
    }
  }

  if (!attached && !pickupConfirmed) return null;

  const statusLabel = verified ? 'Bukti terverifikasi dan diarsipkan'
    : !pickupConfirmed ? 'Lampiran tersimpan · menunggu konfirmasi pengambilan'
      : needsCorrection ? 'Perlu perbaikan'
        : attached ? 'Menunggu verifikasi TU' : 'Belum diunggah';
  const statusStyle = verified ? 'bg-green-50 text-green-800'
    : needsCorrection && pickupConfirmed ? 'bg-amber-50 text-amber-900'
      : attached ? 'bg-blue-50 text-blue-800' : 'bg-slate-100 text-slate-700';
  const inlineCorrection = canEdit && needsCorrection && Boolean(proof?.catatan);

  return (
    <section className="space-y-2 rounded-lg border border-gray-200 bg-white p-3 text-left text-sm">
      <h3 className="font-semibold text-slate-900">Surat bukti pengambilan</h3>
      <div className="flex flex-wrap items-center gap-x-3">
        <p className={`rounded-md px-2 py-1 text-xs font-semibold ${statusStyle}`} role="status">
          {statusLabel}
        </p>
        {canReview ? <button type="button" onClick={() => void openReview()} disabled={sending || Boolean(preview)}
          className="inline-flex min-h-11 items-center font-medium text-blue-800 underline disabled:opacity-50">Tampilkan surat untuk diperiksa</button>
          : attached && <a className="inline-flex min-h-11 items-center font-medium text-blue-800 underline" href={pickupProofUrl(loan.id)}>Unduh surat</a>}
      </div>
      {proof?.catatan && !inlineCorrection && <p className="whitespace-pre-wrap break-words text-slate-700">Catatan TU: {proof.catatan}</p>}
      {canEdit && (
        <div className="space-y-2">
          {!attached && <p className="text-slate-700">Wajib unggah foto atau scan surat yang sudah ditandatangani saat serah terima. TU menyimpannya sebagai arsip.</p>}
          <label className="block text-slate-700">
            Pilih PDF, JPG, atau PNG (maksimal 2 MB, PDF hingga 20 halaman)
            <input ref={input} type="file" accept=".pdf,.jpg,.jpeg,.png" disabled={sending} aria-describedby={inlineCorrection ? correctionId : undefined}
              className="mt-1 block min-h-11 w-full rounded-md border border-gray-300 p-2"
              onChange={event => { setError(''); setFile(event.target.files?.[0] ?? null); }} />
          </label>
          {inlineCorrection && <div id={correctionId} className="rounded-md bg-amber-50 p-3 text-amber-900">
            <p className="font-semibold">Catatan perbaikan dari TU</p>
            <p className="mt-1 whitespace-pre-wrap break-words">{proof?.catatan}</p>
          </div>}
          <button type="button" onClick={() => void upload()} disabled={!file || sending} aria-describedby={inlineCorrection ? correctionId : undefined}
            className="min-h-11 rounded-lg bg-slate-700 px-3 text-white hover:bg-slate-800 disabled:opacity-50">
            {sending ? 'Mengunggah…' : needsCorrection ? 'Unggah ulang' : attached ? 'Ganti surat' : 'Unggah surat bertanda tangan'}
          </button>
        </div>
      )}
      {canReview && <div className="space-y-2 border-t border-slate-200 pt-3">
        {!preview && <p className="text-slate-700" aria-live="polite">{sending ? 'Membuka surat…' : 'Buka surat versi ini sebelum mencatat keputusan.'}</p>}
        {preview?.status === 'unreadable' && <p className="rounded-md bg-amber-50 p-2 text-amber-900" role="status">Berkas ini tidak dapat dibuka. Minta peminjam mengunggah surat yang dapat dibaca.</p>}
        {preview?.status === 'ready' && <div className="space-y-2">
          {preview.extension !== 'pdf' && <img src={preview.url} alt="Pratinjau surat bukti pengambilan" className="mx-auto max-h-80 max-w-full rounded-md object-contain" />}
          <div className="flex flex-wrap gap-x-4">
            <a href={preview.url} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center font-medium text-blue-800 underline">
              {preview.extension === 'pdf' ? 'Buka PDF di tab baru' : 'Lihat gambar ukuran penuh'}
            </a>
            <a href={preview.url} download={`bukti-pengambilan-${loan.kode}.${preview.extension}`} className="inline-flex min-h-11 items-center font-medium text-blue-800 underline">Unduh surat</a>
          </div>
          <label className="flex min-h-11 items-center gap-2 text-slate-700">
            <input type="checkbox" checked={checkedSignature} onChange={event => setCheckedSignature(event.target.checked)} disabled={sending} className="h-4 w-4 shrink-0" />
            Saya sudah memeriksa kecocokan surat dan tanda tangannya.
          </label>
        </div>}
        <label className="block text-slate-700">Catatan pemeriksaan (wajib jika meminta perbaikan)
          <textarea rows={2} maxLength={1000} value={note} onChange={e => setNote(e.target.value)} disabled={sending}
            className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2" />
        </label>
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={sending || preview?.status !== 'ready' || !checkedSignature} onClick={() => void review('terima')}
            className="min-h-11 rounded-lg bg-slate-700 px-3 text-white disabled:opacity-50">Verifikasi dan Arsipkan</button>
          <button type="button" disabled={sending || !preview} onClick={() => void review('tolak')}
            className="min-h-11 rounded-lg border border-slate-300 px-3 text-slate-800 disabled:opacity-50">Minta Perbaikan</button>
        </div>
      </div>}
      {reviewable && proof?.riwayat.length ? (
        <details className="border-t border-slate-200 pt-2">
          <summary className="cursor-pointer py-2 font-medium text-slate-700">Riwayat bukti ({proof.riwayat.length})</summary>
          <ul className="space-y-2 text-xs text-slate-600">
            {proof.riwayat.map((event, index) => <li key={index}>
              {reviewLabels[event.aksi]} · {event.petugas} · {eventDate.format(new Date(event.waktu))} WIB
              {event.catatan && <p className="whitespace-pre-wrap break-words">{event.catatan}</p>}
            </li>)}
          </ul>
        </details>
      ) : null}
      {error && <p role="alert" className="text-red-700">{error}</p>}
    </section>
  );
}
