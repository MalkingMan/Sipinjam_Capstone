import { clearLoanDraft, readLoanDraft, writeLoanDraft } from '../loanDraft';
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from "react";
import {
  User,
  Barang,
  Peminjaman,
  DetailPeminjaman,
  KategoriKegiatan,
} from "../types";
import {
  getBarang,
  getOrganisasi,
  getPenanggungJawab,
  getServiceCalendar,
  createLoan,
} from "../data/db";
import { fmtShortDate } from "../utils";
import LoanDateInput from './LoanDateInput';
import { getLocalDateString, getLoanScheduleFieldIssue, type LoanSchedule, type ScheduleAvailability } from "../dateAvailability";
import LoanScheduleFields from "./LoanScheduleFields";
import { ApiError } from '../data/api';
import { CIVIL_TIME_OPTIONS, activityScheduleIssue, loanDeadlines } from '../../shared/loan-time.js';
import SchoolTimePicker from './SchoolTimePicker';
import {
  ArrowRight,
  CalendarDays,
  ArrowLeft,
  Send,
  CheckCircle,
  AlertTriangle,
  Info,
  Printer,
} from "lucide-react";

interface FormPeminjamanProps {
  currentUser: User;
  daftarPinjam: DetailPeminjaman[];
  schedule: LoanSchedule;
  onScheduleChange: (schedule: LoanSchedule) => void;
  scheduleIssue: string | null;
  stockForSchedule: ScheduleAvailability;
  onUpdateQty: (barangId: string, jumlah: number) => void;
  onRemoveItem: (barangId: string) => void;
  clearDaftarPinjam: () => void;
  onSuccess: () => void;
  onPrintSurat: (loanId: string) => void;
  onCancel: () => void;
}

export default function FormPeminjaman({
  currentUser,
  daftarPinjam,
  schedule,
  onScheduleChange,
  scheduleIssue,
  stockForSchedule,
  onUpdateQty,
  onRemoveItem,
  clearDaftarPinjam,
  onSuccess,
  onPrintSurat,
  onCancel,
}: FormPeminjamanProps) {
  const allBarang = getBarang().filter((b) => b.status === "aktif");

  const [savedDraft] = useState(() => readLoanDraft(currentUser.id));
  const [step, setStep] = useState<1 | 2>(savedDraft?.pending ? 2 : 1);
  const pendingRequest = useRef<(Peminjaman & { persetujuan_pembina: boolean }) | null>(savedDraft?.pending ?? null);
  const pending = pendingRequest.current;
  const { tglMulai, tglKembali, jamAmbil, jamKembali } = pending && step === 2 ? {
    tglMulai: pending.tgl_mulai, tglKembali: pending.tgl_kembali_rencana,
    jamAmbil: pending.jam_ambil || '', jamKembali: pending.jam_kembali || '',
  } : schedule;
  const [keperluan, setKeperluan] = useState(savedDraft?.fields.keperluan ?? "");
  const [organisasiId, setOrganisasiId] = useState(savedDraft?.fields.organisasiId ?? 'osis');
  const organisasi = getOrganisasi().filter(o => o.aktif && !o.induk_id);
  const selectedOrganisasi = organisasi.find(o => o.id === organisasiId);
  const kategoriKegiatan = selectedOrganisasi?.jenis || 'osis';
  const [ekstraNama, setEkstraNama] = useState(savedDraft?.fields.ekstraNama ?? "");
  const [kelasId, setKelasId] = useState(savedDraft?.fields.kelasId ?? '');
  const pilihanKelas = getOrganisasi().filter(o => o.aktif && o.induk_id === organisasiId && o.jenis === 'kelas');
  const ekstrakurikuler = getOrganisasi().filter(o => o.aktif && o.induk_id === organisasiId).map(o => o.nama);
  const [catatan, setCatatan] = useState(savedDraft?.fields.catatan ?? "");

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [validation, setValidation] = useState<{ firstId: string } | null>(null);
  const [submittedLoan, setSubmittedLoan] = useState<Peminjaman | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const errorRef = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const previousStep = useRef(step);
  useEffect(() => {
    if (errorMsg) errorRef.current?.focus();
  }, [errorMsg]);
  useEffect(() => {
    if (submittedLoan || previousStep.current !== step) headingRef.current?.focus();
    previousStep.current = step;
  }, [step, submittedLoan]);
  useEffect(() => {
    if (!validation || step !== 1) return;
    const field = document.getElementById(validation.firstId);
    field?.focus({ preventScroll: true });
    field?.scrollIntoView({ block: 'center' });
  }, [step, validation]);
  const requestId = useRef(savedDraft?.pending?.id || crypto.randomUUID());
  const submitting = useRef(false);

  const [suratNamaKegiatan, setSuratNamaKegiatan] = useState(savedDraft?.fields.suratNamaKegiatan ?? "");
  const [suratTanggal, setSuratTanggal] = useState(savedDraft?.fields.suratTanggal ?? savedDraft?.fields.tglMulai ?? '');
  const HARI_ID = ['Minggu','Senin','Selasa','Rabu','Kamis','Jumat','Sabtu'];
  const derivedHari = suratTanggal
    ? HARI_ID[new Date(suratTanggal + 'T12:00:00').getDay()]
    : 'Senin';
  const [suratWaktuMulai, setSuratWaktuMulai] = useState(savedDraft?.fields.suratWaktuMulai ?? "07:00");
  const [suratWaktuSelesai, setSuratWaktuSelesai] = useState(savedDraft?.fields.suratWaktuSelesai ?? "15:30");
  const eventStartTimes = CIVIL_TIME_OPTIONS.filter(time => time < '23:59' && (suratTanggal !== tglMulai || time >= jamAmbil) && (suratTanggal !== tglKembali || !jamKembali || time < jamKembali));
  const eventEndTimes = CIVIL_TIME_OPTIONS.filter(time => time > suratWaktuMulai && (suratTanggal !== tglKembali || !jamKembali || time <= jamKembali));
  const [suratTempat, setSuratTempat] = useState(savedDraft?.fields.suratTempat ?? "SMAN 1 Sentolo");
  const [suratKetua, setSuratKetua] = useState(savedDraft?.fields.suratKetua ?? '');
  const [personId, setPersonId] = useState(savedDraft?.fields.personId ?? '');
  const people = getPenanggungJawab().filter(p => p.aktif && p.jenis === (kategoriKegiatan === 'kelas' ? 'guru' : 'pelatih'));
  const person = people.find(p => p.id === personId);
  const chairName = kategoriKegiatan === 'osis' ? suratKetua : person?.nama || '';
  const suratNisKetua = person?.nip || '';
  const identityType = kategoriKegiatan === 'osis' ? 'nis' : kategoriKegiatan === 'kelas' && person?.nip ? 'nip' : 'lainnya';
  const [hasPembinaApproval, setHasPembinaApproval] = useState(savedDraft?.fields.hasPembinaApproval ?? false);

  const [draftSaved, setDraftSaved] = useState(Boolean(savedDraft));
  const [draftError, setDraftError] = useState(false);
  const draftFields = { tglMulai, tglKembali, keperluan, organisasiId, ekstraNama, kelasId, catatan, suratNamaKegiatan,
    jamAmbil, jamKembali, suratTanggal, suratWaktuMulai, suratWaktuSelesai, suratTempat, suratKetua, personId, hasPembinaApproval };
  const initialDraftFields = useRef(JSON.stringify(draftFields));
  useEffect(() => {
    if (submittedLoan || (!savedDraft && !pendingRequest.current && initialDraftFields.current === JSON.stringify(draftFields))) return;
    const saved = writeLoanDraft(currentUser.id, draftFields, pendingRequest.current);
    setDraftSaved(saved); setDraftError(!saved);
  }, [tglMulai, tglKembali, keperluan, organisasiId, ekstraNama, kelasId, catatan, suratNamaKegiatan, jamAmbil, jamKembali, suratTanggal, suratWaktuMulai, suratWaktuSelesai, suratTempat, suratKetua, personId, hasPembinaApproval, currentUser.id, submittedLoan]);

  const needsSuratData = true;
  const inclusiveDurationDays = tglMulai && tglKembali
    ? Math.floor((new Date(tglKembali + 'T12:00:00').getTime() - new Date(tglMulai + 'T12:00:00').getTime()) / 86400000) + 1
    : 0;
  const personLabel = kategoriKegiatan === 'kelas' ? 'Nama Guru Penanggung Jawab' : kategoriKegiatan === 'ekskul' ? 'Nama Pembina / Pelatih' : 'Nama Siswa Penanggung Jawab';

  const pickupScheduleIssue = getLoanScheduleFieldIssue(schedule, new Date(), getServiceCalendar());
  const validate = () => {
    const issues = new Map<string, string>();
    if (!selectedOrganisasi) issues.set('kategori_kegiatan', 'Pilih organisasi aktif yang tersedia.');
    if (!keperluan.trim()) issues.set('keperluan_field', 'Isi keperluan kegiatan peminjaman.');
    if (kategoriKegiatan === 'ekskul' && !ekstrakurikuler.includes(ekstraNama)) issues.set('ekstra_nama', 'Pilih nama ekstrakurikuler.');
    if (kategoriKegiatan === 'kelas' && !pilihanKelas.some(o => o.id === kelasId)) issues.set('kelas_peminjaman', 'Pilih kelas yang tersedia. Jika daftar kosong, hubungi admin TU.');
    if (!suratNamaKegiatan.trim()) issues.set('surat_nama_kegiatan', 'Isi nama kegiatan untuk surat.');
    if (!suratTempat.trim()) issues.set('surat_tempat', 'Isi tempat kegiatan untuk surat.');
    if (!suratTanggal) {
      issues.set('surat_tanggal', 'Pilih tanggal pelaksanaan kegiatan.');
    } else if (!pickupScheduleIssue) {
      const activityIssue = activityScheduleIssue({ tgl_mulai: tglMulai, tgl_kembali_rencana: tglKembali, jam_ambil: jamAmbil, jam_kembali: jamKembali,
        surat_tanggal_kegiatan: suratTanggal, surat_waktu_mulai: suratWaktuMulai, surat_waktu_selesai: suratWaktuSelesai });
      if (activityIssue) {
        const noStartTimes = activityIssue.id === 'surat_waktu_mulai' && !eventStartTimes.length;
        const noEndTimes = activityIssue.id === 'surat_waktu_selesai' && !eventEndTimes.length;
        if (noStartTimes || (noEndTimes && !eventStartTimes.length)) {
          issues.set('surat_tanggal', 'Pilih tanggal yang memiliki waktu untuk kegiatan dalam jadwal pinjam.');
        } else if (noEndTimes) {
          issues.set('surat_waktu_mulai', 'Pilih jam mulai yang lebih awal agar jam selesai masih dalam jadwal pinjam.');
        } else {
          issues.set(activityIssue.id, activityIssue.message);
        }
      }
    }
    if (kategoriKegiatan !== 'osis' && !person) {
      issues.set('surat_ketua', kategoriKegiatan === 'kelas' ? 'Pilih guru penanggung jawab dari daftar.' : 'Pilih pelatih ekstrakurikuler dari daftar.');
    } else if (!chairName.trim()) {
      issues.set('surat_ketua', `Isi ${personLabel.toLowerCase()}.`);
    } else if (identityType === 'nip' && !/^\d{18}$/.test(suratNisKetua)) {
      issues.set('surat_ketua', 'NIP penanggung jawab harus terdiri dari 18 digit.');
    }
    if (pickupScheduleIssue) issues.set(pickupScheduleIssue.id, pickupScheduleIssue.message);
    if (inclusiveDurationDays > 7 && !hasPembinaApproval) {
      issues.set('persetujuan_pembina', 'Konfirmasikan persetujuan wali kelas atau pembina.');
    }
    if (daftarPinjam.length === 0) issues.set('form-items', 'Daftar pinjam kosong. Kembali ke katalog untuk memilih barang.');
    for (const item of daftarPinjam) {
      const match = allBarang.find(barang => barang.id === item.barang_id);
      const id = `jumlah-${item.barang_id}`;
      if (!match) {
        issues.set(id, 'Barang ini tidak tersedia. Hapus dari daftar pinjam.');
      } else if (!pickupScheduleIssue) {
        const available = stockForSchedule(match) ?? 0;
        if (item.jumlah > available) {
          issues.set(id, `Diminta ${item.jumlah} unit, tersedia ${available} untuk jadwal ini.`);
        }
      }
    }
    return issues;
  };
  const issues = validation && step === 1 ? validate() : null;
  const fieldAttrs = (id: string) => ({
    'aria-invalid': issues?.has(id) || undefined,
    'aria-describedby': issues?.has(id) ? id + '-issue' : undefined,
  });
  const fieldError = (id: string) => issues?.has(id)
    ? <p id={id + '-issue'} className="mt-1 text-sm text-red-700">{issues.get(id)}</p>
    : null;

  const reviewFields = () => {
    setErrorMsg(null);
    const firstId = validate().keys().next().value;
    if (firstId) {
      setValidation({ firstId });
      setStep(1);
      return false;
    }
    setValidation(null);
    return true;
  };

  const handleSubmit = async () => {
    if (step !== 2 || submitting.current) return;
    if (!pendingRequest.current && !reviewFields()) return;

    setIsSubmitting(true);
    const newPeminjaman: Peminjaman = {
      id: requestId.current,
      kode: '', // Assigned by the server after the request is accepted.
      peminjam_id: currentUser.id,
      peminjam_nama: currentUser.nama,
      peminjam_role: currentUser.role,
      peminjam_kelas: currentUser.kelas_jabatan,
      status: needsSuratData ? 'menunggu_surat' : 'menunggu_verifikasi',
      tgl_pengajuan: getLocalDateString(),
      tgl_mulai: tglMulai,
      tgl_kembali_rencana: tglKembali,
      jam_ambil: jamAmbil,
      jam_kembali: jamKembali,
      keperluan: keperluan.trim(),
      kategori_kegiatan: kategoriKegiatan,
      organisasi_id: organisasiId,
      kelas_id: kategoriKegiatan === 'kelas' ? kelasId : undefined,
      ekstra_nama: kategoriKegiatan === 'ekskul' ? ekstraNama : undefined,
      catatan_peminjam: catatan.trim(),
      items: daftarPinjam,
      surat_nama_kegiatan: needsSuratData ? suratNamaKegiatan.trim() : undefined,
      surat_hari: needsSuratData ? derivedHari : undefined,
      surat_tanggal_kegiatan: needsSuratData ? suratTanggal : undefined,
      surat_waktu_mulai: suratWaktuMulai,
      surat_waktu_selesai: suratWaktuSelesai,
      surat_tempat: needsSuratData ? suratTempat.trim() : undefined,
      surat_ketua_panitia: needsSuratData ? chairName.trim() : undefined,
      surat_nis_ketua: kategoriKegiatan === 'osis' ? '' : needsSuratData ? suratNisKetua.trim() : undefined,
      surat_identitas_jenis: kategoriKegiatan === 'osis' ? 'nis' : identityType,
      penanggung_jawab_id: kategoriKegiatan !== 'osis' ? personId : undefined,
    };

    // Ketersediaan dihitung dari stok total dan semua jadwal yang bertabrakan.
    // Stok global tidak dikurangi hanya karena tanggal peminjaman berada di masa depan.
    try {
      submitting.current = true;
      pendingRequest.current ||= { ...newPeminjaman, persetujuan_pembina: hasPembinaApproval };
      writeLoanDraft(currentUser.id, draftFields, pendingRequest.current);
      const saved = await createLoan(pendingRequest.current);
      clearLoanDraft(currentUser.id);
      clearDaftarPinjam();
      setSubmittedLoan(saved.loan);
    } catch (error) {
      if (error instanceof ApiError && error.status >= 400 && error.status < 500 && ![401, 403, 429].includes(error.status)) {
        pendingRequest.current = null; requestId.current = crypto.randomUUID();
        writeLoanDraft(currentUser.id, draftFields);
      }
      setErrorMsg(pendingRequest.current ? 'Hasil pengiriman belum dapat dipastikan. Tekan Kirim lagi untuk memeriksa pengajuan yang sama.' : error instanceof Error ? error.message : 'Pengajuan belum dapat dikirim. Coba lagi.');
    } finally {
      submitting.current = false;
      setIsSubmitting(false);
    }
  };

  const reviewItems = pendingRequest.current?.items ?? daftarPinjam;

  const inputClass = "w-full min-h-11 rounded-[7px] border border-[var(--sip-border)] bg-white px-3 text-sm text-[var(--sip-ink)]";
  const selectClass = inputClass;
  const labelClass = "mb-1.5 block text-sm font-medium text-[var(--sip-ink)]";

  if (submittedLoan) {
    return (
      <div className="sip-page">
        <section aria-labelledby="form-success" className="sip-panel mx-auto max-w-2xl overflow-hidden">
          <header className="space-y-3 bg-[var(--sip-navy)] p-5 text-white sm:p-8">
            <CheckCircle className="h-8 w-8" aria-hidden="true" />
            <h1 ref={headingRef} tabIndex={-1} id="form-success" className="text-2xl font-semibold sm:text-3xl">Pengajuan berhasil dikirim</h1>
            <p className="text-sm text-[var(--sip-tint)]">Pengajuan {submittedLoan.kode} tercatat di sistem TU Sarpras.</p>
          </header>
          <div className="space-y-5 p-5 sm:p-8">
            <dl className="grid gap-2 text-sm sm:grid-cols-[auto_minmax(0,1fr)] sm:gap-x-6">
              <dt className="sip-muted">Jadwal pengambilan</dt>
              <dd className="font-semibold">{fmtShortDate(submittedLoan.tgl_mulai)}{submittedLoan.jam_ambil && ` · ${submittedLoan.jam_ambil} WIB`}</dd>
            </dl>
            <div className="rounded-[10px] bg-[var(--sip-tint)] p-4">
              <h2 className="font-semibold text-[var(--sip-navy)]">Cetak dan serahkan surat fisik</h2>
              <p className="sip-muted mt-1 text-sm">
                Serahkan surat ke TU sebelum {fmtShortDate(submittedLoan.tgl_mulai)} pukul {loanDeadlines(submittedLoan).letter.slice(-5)} WIB. Pantau status di Peminjaman Saya.
              </p>
            </div>
            <div className="grid gap-2 sm:flex sm:flex-wrap">
              <button type="button" onClick={() => onPrintSurat(submittedLoan.id)} className="sip-button">
                <Printer className="h-4 w-4" aria-hidden="true" />
                Cetak surat
              </button>
              <button type="button" onClick={onSuccess} className="sip-button-secondary">Lihat Peminjaman Saya</button>
            </div>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div id="form_peminjaman_view" className="sip-page space-y-5 sm:space-y-6">
      <header>
        <button type="button" onClick={onCancel} className="sip-button-link mb-2">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Kembali ke katalog
        </button>
        <h1 ref={headingRef} tabIndex={-1} className="sip-title">Form peminjaman</h1>
        <p className="sip-muted mt-2 text-sm sm:text-base">
          Langkah {step} dari 2 · {step === 1 ? 'Data kegiatan' : 'Tinjau pengajuan'}
        </p>
      </header>

      <ol aria-label="Tahap pengajuan" className="grid max-w-2xl grid-cols-2 gap-2 sm:gap-3">
        {['Data kegiatan', 'Tinjau dan kirim'].map((label, index) => (
          <li key={label} aria-current={step === index + 1 ? 'step' : undefined}
            className={`flex min-w-0 items-center gap-2 rounded-[7px] border px-2.5 py-2 text-sm font-medium sm:px-3 ${step === index + 1 ? 'border-[var(--sip-blue)] bg-[var(--sip-tint)] text-[var(--sip-navy)]' : 'border-[var(--sip-border)] bg-white text-[var(--sip-muted)]'}`}>
            <span className={`grid size-6 shrink-0 place-items-center rounded-full text-xs ${step === index + 1 ? 'bg-[var(--sip-navy)] text-white' : 'bg-[var(--sip-paper)] text-[var(--sip-muted)]'}`}>{index + 1}</span>
            {label}
          </li>
        ))}
      </ol>

      {draftError ? <p role="status" className="text-sm text-amber-800">Draft belum bisa disimpan di browser ini.</p> : draftSaved && <p className="text-sm text-gray-600">Draft tersimpan di perangkat ini.</p>}
      {pendingRequest.current && <p className="text-sm text-amber-800">Pengiriman sebelumnya belum terkonfirmasi. Ajukan kembali untuk memeriksa pengajuan yang sama.</p>}
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (step === 2) void handleSubmit();
          else if (reviewFields()) setStep(2);
        }}
        className="space-y-5"
      >
        {errorMsg && (
          <div ref={errorRef} tabIndex={-1} role="alert" className="flex items-start gap-2 rounded-[7px] border border-red-200 bg-red-50 p-3 text-sm text-red-700">
            <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{errorMsg}</span>
          </div>
        )}
        {step === 1 && (
          <>
            {inclusiveDurationDays > 7 && (
              <div role="status" aria-live="polite" className="flex items-start gap-2 rounded-[7px] border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                <AlertTriangle aria-hidden="true" className="w-4 h-4 shrink-0 mt-0.5" />
                <span>Durasi melebihi tujuh hari. Siapkan persetujuan wali kelas atau pembina untuk diperiksa TU.</span>
              </div>
            )}

            <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
              <section aria-labelledby="form-activity" className="sip-panel min-w-0 space-y-4 p-4 sm:p-5">
                <h2 id="form-activity" className="text-lg font-semibold text-[var(--sip-navy)]">Data kegiatan</h2>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label htmlFor="kategori_kegiatan" className={labelClass}>Organisasi atau sifat kegiatan</label>
                    <select
                      id="kategori_kegiatan"
                      {...fieldAttrs('kategori_kegiatan')}
                      value={organisasiId}
                      onChange={(e) => { setOrganisasiId(e.target.value); setEkstraNama(''); setKelasId(''); setPersonId(''); setSuratKetua(''); }}
                      className={selectClass}
                    >
                      <option value="">Pilih organisasi</option>
                      {organisasi.map(o => <option key={o.id} value={o.id}>{o.nama} ({o.kode})</option>)}
                    </select>
                    {fieldError('kategori_kegiatan')}
                  </div>
                  <div>
                    <label htmlFor="keperluan_field" className={labelClass}>Keperluan</label>
                    <input
                      id="keperluan_field"
                      {...fieldAttrs('keperluan_field')}
                      type="text"
                      placeholder="Contoh: Dokumentasi Upacara Bendera SMAN 1"
                      value={keperluan}
                      onChange={(e) => setKeperluan(e.target.value)}
                      className={inputClass}
                      required
                    />
                    {fieldError('keperluan_field')}
                  </div>
                </div>

                {kategoriKegiatan === 'ekskul' && (
                  <div>
                    <label htmlFor="ekstra_nama" className={labelClass}>Nama Ekstrakurikuler</label>
                    <select id="ekstra_nama" {...fieldAttrs('ekstra_nama')} value={ekstraNama} onChange={(e) => setEkstraNama(e.target.value)} className={selectClass} required>
                      <option value="">Pilih ekstrakurikuler</option>
                      {ekstrakurikuler.map((nama) => <option key={nama} value={nama}>{nama}</option>)}
                    </select>
                    {fieldError('ekstra_nama')}
                  </div>
                )}

                {kategoriKegiatan === 'kelas' && <div>
                  <label htmlFor="kelas_peminjaman" className={labelClass}>Nama Kelas</label>
                  <select id="kelas_peminjaman" {...fieldAttrs('kelas_peminjaman')} value={kelasId} onChange={e => setKelasId(e.target.value)} className={selectClass} required>
                    <option value="">Pilih kelas</option>
                    {pilihanKelas.map(o => <option key={o.id} value={o.id}>{o.nama}</option>)}
                  </select>
                  {fieldError('kelas_peminjaman')}
                  {pilihanKelas.length === 0 && <p className="mt-1 text-xs text-amber-800">Belum ada kelas aktif. Hubungi admin TU untuk menambahkan kelas.</p>}
                </div>}
                {/* Data surat wajib untuk semua kategori. */}
                {needsSuratData ? (
                <div className="space-y-4 rounded-[10px] border border-[var(--sip-border)] bg-[var(--sip-paper)] p-3 sm:p-4">
                  <h3 className="text-base font-semibold text-[var(--sip-navy)]">Data surat pengajuan</h3>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label htmlFor="surat_nama_kegiatan" className={labelClass}>Nama Kegiatan (Untuk Surat)</label>
                      <input id="surat_nama_kegiatan"
                        {...fieldAttrs('surat_nama_kegiatan')}
                        type="text"
                        placeholder="Contoh: Hari Kartini"
                        value={suratNamaKegiatan}
                        onChange={(e) => setSuratNamaKegiatan(e.target.value)}
                        className={inputClass}
                        required
                      />
                      {fieldError('surat_nama_kegiatan')}
                    </div>
                    <div>
                      <label htmlFor="surat_tempat" className={labelClass}>Tempat Kegiatan</label>
                      <input id="surat_tempat"
                        {...fieldAttrs('surat_tempat')}
                        type="text"
                        placeholder="Contoh: SMAN 1 Sentolo"
                        value={suratTempat}
                        onChange={(e) => setSuratTempat(e.target.value)}
                        className={inputClass}
                        required
                      />
                      {fieldError('surat_tempat')}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-4">
                    <div>
                      <label htmlFor="surat_tanggal" className={labelClass}>Tanggal pelaksanaan kegiatan</label>
                      <LoanDateInput id="surat_tanggal" min={tglMulai} max={tglKembali} value={suratTanggal} onChange={setSuratTanggal} className={inputClass} error={issues?.get('surat_tanggal')} />
                      <p className="mt-1 text-xs text-gray-600">Tanggal kegiatan boleh sesudah tanggal pengambilan.</p>
                    </div>
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <SchoolTimePicker id="surat_waktu_mulai" label="Jam mulai kegiatan (WIB)" value={suratWaktuMulai} onChange={setSuratWaktuMulai} allowed={eventStartTimes} error={issues?.get('surat_waktu_mulai')} />
                    <SchoolTimePicker id="surat_waktu_selesai" label="Jam selesai kegiatan (WIB)" value={suratWaktuSelesai} onChange={setSuratWaktuSelesai} allowed={eventEndTimes} error={issues?.get('surat_waktu_selesai')} />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-gray-200">
                    <div>
                      <label htmlFor="surat_ketua" className={labelClass}>{personLabel}</label>
                      {kategoriKegiatan === 'osis' ? (
                        <input id="surat_ketua" {...fieldAttrs('surat_ketua')} type="text" placeholder={personLabel} value={suratKetua} onChange={(e) => setSuratKetua(e.target.value)} className={inputClass} maxLength={100} required />
                      ) : (
                        <select id="surat_ketua" {...fieldAttrs('surat_ketua')} value={personId} className={selectClass} required onChange={e => setPersonId(e.target.value)}>
                          <option value="">{kategoriKegiatan === 'kelas' ? 'Pilih guru' : 'Pilih pelatih'}</option>
                          {people.map(p => <option key={p.id} value={p.id}>{p.nama}</option>)}
                        </select>
                      )}
                      {fieldError('surat_ketua')}
                      {kategoriKegiatan !== 'osis' && people.length === 0 && <p className="mt-1 text-xs text-amber-800">Daftar belum tersedia. Hubungi admin TU untuk menambahkan data.</p>}
                    </div>
                  </div>
                </div>
                ) : (
                  <div className="bg-blue-50/60 border border-blue-100 rounded-lg p-4 text-xs text-slate-700">
                    Data ketua panitia dan surat organisasi tidak diperlukan untuk peminjaman kelas. Penanggung jawab transaksi adalah {currentUser.nama}.
                  </div>
                )}
                <div>
                  <label htmlFor="catatan_field" className={labelClass}>
                    Catatan (opsional)
                  </label>
                  <textarea
                    id="catatan_field"
                    rows={3}
                    maxLength={200}
                    placeholder="Tulis catatan untuk TU"
                    value={catatan}
                    onChange={(e) => setCatatan(e.target.value)}
                    className="w-full resize-y rounded-[7px] border border-[var(--sip-border)] bg-white px-3 py-2 text-sm text-[var(--sip-ink)]"
                  />
                </div>
              </section>
              <div className="min-w-0 space-y-5">
                <section aria-labelledby="form-schedule" className="sip-panel space-y-3 p-4 sm:p-5">
                  <h2 id="form-schedule" className="flex items-center gap-2 text-lg font-semibold text-[var(--sip-navy)]">
                    <CalendarDays className="h-5 w-5 shrink-0" aria-hidden="true" />
                    Jadwal pengambilan dan pengembalian
                  </h2>
                  <LoanScheduleFields schedule={schedule} onChange={onScheduleChange} compact issue={issues && pickupScheduleIssue} />
                  <p role="status" className={scheduleIssue && !issues ? "text-sm text-amber-900" : "sip-muted text-sm"}>{(!issues && scheduleIssue) || 'Stok dihitung dari waktu pengambilan sampai pengembalian. TU harus menerima surat sebelum waktu pengambilan.'}</p>
                </section>
                {tglMulai && tglKembali && inclusiveDurationDays > 7 && (
                  <div className="rounded-[7px] border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                    <label className="flex min-h-11 cursor-pointer items-start gap-2">
                      <input id="persetujuan_pembina" {...fieldAttrs('persetujuan_pembina')} type="checkbox"
                        checked={hasPembinaApproval} onChange={(e) => setHasPembinaApproval(e.target.checked)}
                        className="mt-0.5 size-4 shrink-0 accent-[var(--sip-blue)]" />
                      <span>Saya telah memperoleh persetujuan wali kelas atau pembina untuk peminjaman lebih dari 7 hari.</span>
                    </label>
                    {fieldError('persetujuan_pembina')}
                  </div>
                )}
                <section aria-labelledby="form-items" className="sip-panel space-y-2 p-4 sm:p-5">
                  <h2 id="form-items" tabIndex={-1} aria-describedby={fieldAttrs('form-items')['aria-describedby']} className="text-lg font-semibold text-[var(--sip-navy)]">Barang yang akan dipinjam</h2>
                  {fieldError('form-items')}
                  {daftarPinjam.length === 0 && !issues?.has('form-items') && <p className="sip-muted text-sm">Daftar kosong. Tambahkan barang dari katalog.</p>}
                  <div className="divide-y divide-[var(--sip-border)]">
                    {daftarPinjam.map((item) => {
                      const matchedProp = allBarang.find((b) => b.id === item.barang_id);
                      const available = matchedProp ? stockForSchedule(matchedProp) : 0;
                      const update = (quantity: number) => { setErrorMsg(null); onUpdateQty(item.barang_id, quantity); };
                      return (
                        <div key={item.barang_id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                          <div className="min-w-0 flex-1">
                            <p className="break-words text-sm font-semibold text-[var(--sip-navy)]">{matchedProp ? matchedProp.nama : "Barang tidak dikenal"}</p>
                            <p className="sip-muted text-xs">{matchedProp?.kode}</p>
                            {available !== null && !issues?.has(`jumlah-${item.barang_id}`) && (
                              <p className={`text-sm ${item.jumlah > available ? 'text-red-700' : 'text-slate-700'}`}>
                                {available} unit tersedia pada jadwal ini{item.jumlah > available && ' · Sesuaikan jumlah atau jadwal'}
                              </p>
                            )}
                            {fieldError(`jumlah-${item.barang_id}`)}
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <label className="text-xs text-gray-600" htmlFor={`jumlah-${item.barang_id}`}>Jumlah</label>
                            <button type="button" aria-label={`Kurangi jumlah ${matchedProp?.nama || 'barang'}`} disabled={item.jumlah <= 1} onClick={() => update(item.jumlah - 1)} className="min-h-11 min-w-11 rounded-[7px] border border-[var(--sip-border)] text-lg text-[var(--sip-navy)] hover:bg-[var(--sip-tint)] disabled:opacity-40">−</button>
                            <input id={`jumlah-${item.barang_id}`} {...fieldAttrs(`jumlah-${item.barang_id}`)} type="text" inputMode="numeric" pattern="[0-9]*" value={item.jumlah} onChange={(e) => { const qty = Number(e.target.value); if (Number.isSafeInteger(qty) && qty > 0 && qty <= (available ?? 0)) update(qty); }} className="h-11 w-14 rounded-[7px] border border-[var(--sip-border)] px-2 text-center text-sm" />
                            <button type="button" aria-label={`Tambah jumlah ${matchedProp?.nama || 'barang'}`} disabled={item.jumlah >= (available ?? 0)} onClick={() => update(item.jumlah + 1)} className="min-h-11 min-w-11 rounded-[7px] border border-[var(--sip-border)] text-lg text-[var(--sip-navy)] hover:bg-[var(--sip-tint)] disabled:opacity-40">+</button>
                            <button type="button" onClick={() => { setErrorMsg(null); onRemoveItem(item.barang_id); }} className="min-h-11 rounded-[7px] border border-red-200 px-3 text-xs text-red-700 hover:bg-red-50" aria-label={`Hapus ${matchedProp?.nama || 'barang'} dari daftar`}>Hapus</button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              </div>
            </div>

            <div className="flex flex-wrap justify-between gap-3">
              <button type="button" onClick={onCancel} className="sip-button-secondary">Batalkan</button>
              <button type="submit" className="sip-button">
                Tinjau pengajuan
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </>
        )}

        {step === 2 && (
          <div className="space-y-5">
            <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
              <section aria-labelledby="review-items" className="sip-panel min-w-0 space-y-3 p-4 sm:p-5">
                <h2 id="review-items" className="text-lg font-semibold text-[var(--sip-navy)]">Rincian barang</h2>
                <ul className="divide-y divide-[var(--sip-border)]">
                  {reviewItems.map(item => {
                    const matched = allBarang.find(barang => barang.id === item.barang_id);
                    return (
                      <li key={item.barang_id} className="flex items-center justify-between gap-3 py-3">
                        <div className="min-w-0">
                          <p className="break-words font-semibold text-[var(--sip-navy)]">{matched?.nama || item.barang_nama || 'Barang tidak dikenal'}</p>
                          {matched && <p className="sip-muted text-sm">{matched.kode}</p>}
                        </div>
                        <span className="shrink-0 rounded-[7px] bg-[var(--sip-tint)] px-2.5 py-1 text-sm font-medium text-[var(--sip-navy)]">{item.jumlah} unit</span>
                      </li>
                    );
                  })}
                </ul>
                <p className="sip-muted border-t border-[var(--sip-border)] pt-3 text-sm">
                  {reviewItems.length} jenis · {reviewItems.reduce((total, item) => total + item.jumlah, 0)} unit
                </p>
              </section>
              <section aria-labelledby="review-summary" className="sip-panel min-w-0 space-y-3 p-4 sm:p-5">
                <h2 id="review-summary" className="text-lg font-semibold text-[var(--sip-navy)]">Jadwal dan data kegiatan</h2>
                <dl className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] gap-x-3 gap-y-2 text-sm">
                  <dt className="sip-muted">Ambil</dt><dd>{fmtShortDate(tglMulai)} · {jamAmbil} WIB</dd>
                  <dt className="sip-muted">Kembali</dt><dd>{fmtShortDate(tglKembali)} · {jamKembali} WIB</dd>
                  <dt className="sip-muted">Waktu pelaksanaan</dt><dd>{fmtShortDate(suratTanggal)} · {suratWaktuMulai}–{suratWaktuSelesai} WIB</dd>
                  <dt className="sip-muted">Organisasi</dt><dd className="break-words">{selectedOrganisasi?.nama} ({selectedOrganisasi?.kode})</dd>
                  {kategoriKegiatan === 'ekskul' && <><dt className="sip-muted">Ekstrakurikuler</dt><dd className="break-words">{ekstraNama}</dd></>}
                  {kategoriKegiatan === 'kelas' && <><dt className="sip-muted">Kelas</dt><dd className="break-words">{pilihanKelas.find(o => o.id === kelasId)?.nama}</dd></>}
                  <dt className="sip-muted">Penanggung jawab</dt><dd className="break-words">{chairName}</dd>
                </dl>
                <div className="rounded-[7px] bg-[var(--sip-tint)] p-3 text-sm text-[var(--sip-navy)]">
                  Jika jadwal atau jumlah berubah sebelum pengambilan, pilih Revisi Pengajuan di Peminjaman Saya. Cetak ulang surat setelah revisi.
                </div>
              </section>
            </div>

            <div className="flex flex-wrap justify-between gap-3">
              <button
                type="button"
                disabled={isSubmitting || Boolean(pendingRequest.current)}
                onClick={() => { setErrorMsg(null); setStep(1); }}
                className="sip-button-secondary"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                Kembali ke data kegiatan
              </button>
              <button type="submit" disabled={isSubmitting} className="sip-button">
                <Send className="h-4 w-4" aria-hidden="true" />
                {isSubmitting ? 'Mengirim…' : pendingRequest.current ? 'Coba kirim lagi' : 'Kirim pengajuan'}
              </button>
            </div>
          </div>
        )}
      </form>
    </div>
  );
}
