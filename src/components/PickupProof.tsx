import { useEffect, useId, useRef, useState } from 'react';
import type { Peminjaman } from '../types';
import { pickupProofUrl } from '../data/api';
import { getPeminjaman, uploadPickupProof } from '../data/db';
import { canUploadPickupProof } from '../../shared/loan-time.js';
import PickupProofReview, { proofFormats } from './PickupProofReview';

function proofFileError(file: File) {
  if (file.size > 2 * 1024 * 1024) return 'Ukuran berkas melebihi 2 MB. Pilih berkas yang lebih kecil.';
  if (!file.size) return 'Berkas kosong. Pilih foto atau scan surat yang bisa dibuka.';
  if (!/\.(pdf|jpe?g|png)$/i.test(file.name)) return 'Format berkas tidak didukung. Pilih PDF, JPG, atau PNG.';
  return '';
}

function BorrowerProof({ loan, editable, proofEligible }: {
  loan: Peminjaman; editable: boolean; proofEligible: boolean;
}) {
  const proof = loan.verifikasi_bukti;
  const attached = Boolean(loan.bukti_pengambilan);
  const verified = proof?.status === 'terverifikasi';
  const needsCorrection = proof?.status === 'perlu_perbaikan';
  const canEdit = editable && proofEligible && !verified;
  const [replacing, setReplacing] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [uploadedVersion, setUploadedVersion] = useState<number | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const feedback = useRef<HTMLDivElement>(null);
  const replaceButton = useRef<HTMLButtonElement>(null);
  const pickerButton = useRef<HTMLButtonElement>(null);
  const focusReturn = useRef(false);
  const feedbackId = useId();
  const correctionId = useId();
  const showingPicker = canEdit && (!attached || needsCorrection || replacing);
  const receipt = uploadedVersion !== null && proof?.versi === uploadedVersion && proof.status === 'menunggu_verifikasi';
  const format = proofFormats[loan.bukti_pengambilan as keyof typeof proofFormats];

  useEffect(() => {
    if (receipt) feedback.current?.focus();
  }, [receipt]);
  useEffect(() => {
    if (replacing) pickerButton.current?.focus();
    else if (focusReturn.current) {
      focusReturn.current = false;
      replaceButton.current?.focus();
    }
  }, [replacing]);

  async function upload() {
    if (!showingPicker || !file || sending || proofFileError(file)) return;
    setSending(true);
    setError('');
    try {
      const result = await uploadPickupProof(loan.id, file);
      setUploadedVersion(result.verifikasi_bukti.versi);
      setFile(null);
      setReplacing(false);
      if (input.current) input.current.value = '';
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Lampiran belum tersimpan. Coba unggah kembali.');
    } finally {
      setSending(false);
    }
  }

  function cancelReplacement() {
    focusReturn.current = true;
    setReplacing(false);
    setFile(null);
    setError('');
  }

  const status = verified ? {
    title: 'Surat terverifikasi', message: 'TU sudah memeriksa surat dan menyimpannya sebagai arsip.', tone: 'success',
  } : needsCorrection ? {
    title: 'Perlu perbaikan', message: proofEligible ? 'Perbaiki surat, lalu kirim untuk diperiksa kembali.'
      : loan.status === 'disetujui' ? 'Batas pengambilan sudah lewat. Hubungi TU untuk memeriksa transaksi.'
        : 'Hubungi TU atau tunggu pengajuan revisi disetujui sebelum mengunggah ulang.', tone: 'warning',
  } : !proofEligible ? {
    title: 'Menunggu konfirmasi pengambilan', message: 'Lampiran sudah tersimpan.', tone: 'info',
  } : receipt ? {
    title: 'Surat berhasil diunggah', message: <><strong>Menunggu verifikasi TU.</strong> {loan.status === 'disetujui'
      ? 'Tunggu verifikasi sebelum mengambil barang. Cek hasilnya di Peminjaman Saya.'
      : 'Kamu boleh menutup dialog ini dan cek kembali di Peminjaman Saya.'}</>, tone: 'success',
  } : attached ? {
    title: 'Menunggu verifikasi TU', message: 'Suratmu sudah tersimpan. Cek kembali di Peminjaman Saya untuk melihat hasil pemeriksaan.', tone: 'info',
  } : {
    title: 'Belum diunggah', message: loan.status === 'disetujui' ? 'Pilih surat bertanda tangan untuk diverifikasi TU sebelum mengambil barang.' : 'Pilih surat yang sudah ditandatangani saat serah terima.', tone: 'info',
  };

  return (
    <section className="sip-panel min-w-0 space-y-3 p-3 text-left sm:p-4" data-borrower-proof>
      <h3 className="text-[15px] font-semibold text-[var(--sip-ink)]">Surat bukti pengambilan</h3>
      <div ref={feedback} role="status" tabIndex={-1} className={`sip-proof-notice sip-proof-notice--${status.tone}`}>
        <strong className="block">{status.title}</strong>
        <p>{status.message}</p>
      </div>
      {attached && (
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-lg border border-[var(--sip-border)] px-2.5 py-1.5">
          <div className="flex min-w-0 items-center gap-2 text-[13px] font-semibold">
            {format && <span className="sip-proof-format">{format}</span>}
            <span>{verified ? 'Surat yang diperiksa' : 'Surat bukti pengambilan'}</span>
          </div>
          <a className="sip-proof-link" href={pickupProofUrl(loan.id)}>Unduh surat</a>
        </div>
      )}
      {proof?.catatan && needsCorrection && <div id={correctionId} className="border-l-2 border-amber-500 bg-amber-50 px-3 py-2 text-[13px] text-amber-900">
        <p className="font-semibold">Catatan TU</p>
        <p className="mt-0.5 whitespace-pre-wrap break-words">{proof.catatan}</p>
      </div>}
      {verified && proof.catatan && <p className="sip-muted whitespace-pre-wrap break-words text-[13px]">Catatan TU: {proof.catatan}</p>}
      {canEdit && !showingPicker && (
        <button ref={replaceButton} type="button" className="sip-button-secondary" onClick={() => { setUploadedVersion(null); setReplacing(true); }}>Ganti surat</button>
      )}
      {showingPicker && (
        <div className="space-y-2" aria-busy={sending}>
          <p className="sip-muted text-[13px]">PDF, JPG, atau PNG · Maks. 2 MB. PDF hingga 20 halaman.</p>
          <input ref={input} type="file" hidden accept=".pdf,.jpg,.jpeg,.png" disabled={sending} aria-label="Berkas surat bukti pengambilan"
            onChange={event => {
              const selected = event.target.files?.[0] ?? null;
              setFile(selected);
              setError(selected ? proofFileError(selected) : '');
              event.target.value = '';
            }} />
          {error && <div id={feedbackId} role="alert" className="sip-proof-notice sip-proof-notice--error">
            <strong className="block">{attached ? 'Surat pengganti belum tersimpan' : 'Surat belum diunggah'}</strong>
            <p>{error}</p>
          </div>}
          {file && <p className="break-all rounded-lg border border-[var(--sip-border)] px-3 py-2 text-[13px] font-medium">{file.name}</p>}
          <div className="flex flex-wrap gap-2">
            <button ref={pickerButton} type="button" disabled={sending} className={file && !proofFileError(file) ? 'sip-button-secondary' : 'sip-button'}
              aria-describedby={[error ? feedbackId : '', needsCorrection && proof?.catatan ? correctionId : ''].filter(Boolean).join(' ') || undefined}
              onClick={() => input.current?.click()}>{file ? 'Pilih berkas lain' : needsCorrection ? 'Unggah ulang' : 'Pilih berkas'}</button>
            {file && !proofFileError(file) && <button type="button" className="sip-button" disabled={sending}
              aria-describedby={needsCorrection && proof?.catatan ? correctionId : undefined} onClick={() => void upload()}>
              {sending ? 'Mengunggah…' : needsCorrection ? 'Unggah ulang' : 'Unggah surat'}
            </button>}
            {replacing && <button type="button" className="sip-button-link" disabled={sending} onClick={cancelReplacement}>Batal ganti surat</button>}
          </div>
        </div>
      )}
    </section>
  );
}

export default function PickupProof({ loan, editable = false, reviewable = false, openReviewRequest }: {
  loan: Peminjaman; editable?: boolean; reviewable?: boolean; openReviewRequest?: number;
}) {
  const current = getPeminjaman().find(item => item.id === loan.id) ?? loan;
  const proofEligible = canUploadPickupProof(current);
  if (!current.bukti_pengambilan && !proofEligible) return null;

  if (reviewable) return <PickupProofReview key={current.id} loan={current} proofEligible={proofEligible} openRequest={openReviewRequest} />;
  return <BorrowerProof key={current.id} loan={current} editable={editable} proofEligible={proofEligible} />;
}
