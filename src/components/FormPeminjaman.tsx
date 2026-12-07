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
import { getLocalDateString, getLoanScheduleError, type LoanSchedule, type ScheduleAvailability } from "../dateAvailability";
import LoanScheduleFields from "./LoanScheduleFields";
import { ApiError } from '../data/api';
import { CIVIL_TIME_OPTIONS, scheduleError, loanDeadlines } from '../../shared/loan-time.js';
import SchoolTimePicker from './SchoolTimePicker';
import {
  ShoppingBag,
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
  const [submittedLoan, setSubmittedLoan] = useState<Peminjaman | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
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

  const validateRequiredFields = () => {
    if (!selectedOrganisasi) return 'Pilih organisasi aktif yang tersedia.';
    if (kategoriKegiatan !== 'osis' && !people.some(p => p.id === personId)) return kategoriKegiatan === 'kelas' ? 'Pilih guru penanggung jawab dari daftar.' : 'Pilih pelatih ekstrakurikuler dari daftar.';
    if (!tglMulai) return "Tanggal mulai wajib diisi.";
    if (!tglKembali) return "Tanggal pengembalian rencana wajib diisi.";
    const timeError = scheduleError({ tgl_mulai: tglMulai, tgl_kembali_rencana: tglKembali, jam_ambil: jamAmbil, jam_kembali: jamKembali,
      surat_tanggal_kegiatan: suratTanggal, surat_waktu_mulai: suratWaktuMulai, surat_waktu_selesai: suratWaktuSelesai }, new Date(), getServiceCalendar());
    if (timeError) return timeError;
    if (!keperluan.trim()) return "Harap isi deskripsi keperluan kegiatan peminjaman.";
    if (kategoriKegiatan === 'ekskul' && !ekstrakurikuler.includes(ekstraNama)) return 'Pilih nama ekstrakurikuler.';
    if (kategoriKegiatan === 'kelas' && !pilihanKelas.some(o => o.id === kelasId)) return 'Pilih kelas yang tersedia. Jika daftar kosong, hubungi admin TU untuk menambahkan kelas.';
    if (needsSuratData) {
      if (!suratNamaKegiatan.trim()) return "Harap isi nama kegiatan untuk surat.";
      if (!suratTanggal) return "Harap pilih tanggal pelaksanaan.";
      if (suratTanggal < tglMulai || suratTanggal > tglKembali) return "Tanggal kegiatan harus berada dalam periode peminjaman.";
      if (!suratTempat.trim()) return "Harap isi tempat kegiatan untuk surat.";
      if (!chairName.trim()) return `Harap isi ${personLabel.toLowerCase()}.`;
      if (kategoriKegiatan !== 'osis' && identityType === 'nip' && !/^\d{18}$/.test(suratNisKetua)) return 'NIP penanggung jawab harus terdiri dari 18 digit.';
    }
    return null;
  };

  const getAvailabilityError = () => {
    const currentBarang = getBarang();
    for (const item of daftarPinjam) {
      const match = currentBarang.find((barang) => barang.id === item.barang_id);
      if (!match || match.status !== "aktif") {
        return "Terdapat barang yang tidak valid atau sedang tidak tersedia. Muat ulang katalog.";
      }
      const available = (stockForSchedule(match) ?? 0);
      if (item.jumlah > available) {
        return "Stok " + match.nama + " tidak mencukupi pada rentang tanggal tersebut. Tersedia: " + available + " unit.";
      }
    }
    return null;
  };
  const handleNextStep = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const currentScheduleIssue = getLoanScheduleError(schedule, new Date(), getServiceCalendar());
    if (currentScheduleIssue) {
      setErrorMsg(currentScheduleIssue);
      return;
    }
    if (daftarPinjam.length === 0) {
      setErrorMsg("Daftar pinjam kosong. Kembali ke katalog untuk memilih barang.");
      return;
    }

    const availabilityError = getAvailabilityError();
    if (availabilityError) {
      setErrorMsg(availabilityError);
      return;
    }

    const durationDays = inclusiveDurationDays;
    if (durationDays > 7 && !hasPembinaApproval) {
      setErrorMsg('Untuk peminjaman lebih dari 7 hari, konfirmasikan persetujuan wali kelas atau pembina.');
      return;
    }

    const validationError = validateRequiredFields();
    if (validationError) {
      setErrorMsg(validationError);
      return;
    }

    setStep(2);
  };

  const handleSubmit = async () => {
    if (step !== 2 || submitting.current || (!pendingRequest.current && daftarPinjam.length === 0)) return;
    if (!pendingRequest.current) {
      const validationError = validateRequiredFields();
      if (validationError) { setErrorMsg(validationError); return; }
    }
    // Periksa lagi saat submit untuk menutup perubahan stok setelah halaman review dibuka.
    const availabilityError = pendingRequest.current ? null : getAvailabilityError();
    if (availabilityError) {
      setErrorMsg(availabilityError);
      return;
    }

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

  // ── Input classes ──
  const inputClass = "w-full h-11 px-3 bg-gray-50 border border-gray-300 rounded-md text-sm text-gray-900 placeholder-gray-500 focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500 transition-all";
  const selectClass = "w-full h-11 px-3 bg-gray-50 border border-gray-300 rounded-md text-sm text-gray-900 focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500";
  const labelClass = "block text-xs font-medium text-gray-600 mb-1";

  // ── Success page ──
  if (submittedLoan) {
    const requiresLetter = true;
    return (
      <div className="p-4 md:p-6 max-w-lg mx-auto font-sans">
        <div className="bg-white border border-gray-200 rounded-xl shadow-sm p-6 text-center space-y-5 animate-fade-in">
          <div className="w-14 h-14 bg-green-50 text-[#16A34A] border border-green-200 flex items-center justify-center rounded-xl mx-auto">
            <CheckCircle className="w-8 h-8" />
          </div>

          <div className="space-y-1">
            <h2 className="text-xl font-semibold text-gray-900">Pengajuan Berhasil Dikirim!</h2>
            <p className="text-sm text-gray-500">Formulir Anda telah terdaftar di sistem TU Sarpras.</p>
          </div>

          <div className="bg-gray-50 border border-gray-200 rounded-lg p-4 text-left space-y-2">
            <div className="flex justify-between border-b border-gray-100 pb-2 text-xs">
              <span className="text-gray-500 font-medium">Kode Transaksi:</span>
              <span className="font-semibold text-[#334155]">{submittedLoan.kode}</span>
            </div>
            <div className="flex justify-between border-b border-gray-100 pb-2 text-xs">
              <span className="text-gray-500 font-medium">Tanggal Mulai:</span>
              <span className="font-medium text-gray-700">{fmtShortDate(submittedLoan.tgl_mulai)}</span>
            </div>
            <div className="flex justify-between text-xs">
              <span className="text-gray-500 font-medium">Tahap Berikutnya:</span>
              <span className="font-medium text-gray-700">{requiresLetter ? 'Cetak dan serahkan surat fisik ke TU' : 'Verifikasi oleh petugas TU'}</span>
            </div>
          </div>

          <p className="text-xs text-gray-600 leading-relaxed bg-green-50 p-3 border border-green-100 rounded-lg text-left">
            Cetak dan serahkan surat fisik ke TU sebelum {fmtShortDate(submittedLoan.tgl_mulai)} pukul {loanDeadlines(submittedLoan).letter.slice(-5)} WIB. Pantau status di Peminjaman Saya.
          </p>


          <div className="space-y-3">
            {requiresLetter && (
              <button
                type="button"
                onClick={() => onPrintSurat(submittedLoan.id)}
                className="w-full flex items-center justify-center gap-2 bg-[#334155] hover:bg-[#1E293B] text-white font-medium min-h-11 px-4 py-2 rounded-lg text-sm transition-all cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-700"
              >
                <Printer className="w-4 h-4" aria-hidden="true" />
                Cetak Surat
              </button>
            )}
            <button
              type="button"
              onClick={onSuccess}
              className={`w-full font-medium min-h-11 px-4 py-2 rounded-lg text-sm transition-all cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-700 ${requiresLetter ? 'border border-gray-300 bg-white hover:bg-gray-50 text-slate-700' : 'bg-[#334155] hover:bg-[#1E293B] text-white'}`}
            >
              Lihat Peminjaman Saya
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div id="form_peminjaman_view" className="p-4 md:p-6 max-w-2xl mx-auto space-y-5 font-sans">

      {/* Header */}
      <div className="flex items-center gap-3">
        <button
          type="button"
          aria-label="Kembali ke katalog"
          onClick={onCancel}
          className="p-2 bg-gray-100 hover:bg-gray-200 text-gray-700 border border-gray-200 rounded-lg shrink-0 cursor-pointer transition"
        >
          <ArrowLeft className="w-4 h-4" />
        </button>
        <div>
          <h2 className="text-xl font-semibold text-gray-900 flex items-center gap-2">
            <ShoppingBag className="w-5 h-5 text-gray-500" />
            Formulir Peminjaman
          </h2>
          <span className="text-xs text-gray-500 block mt-0.5">SMAN 1 Sentolo · DI Yogyakarta</span>
        </div>
      </div>

      {/* Step Indicator */}
      <div className="flex items-center gap-2">
        <div className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-medium ${step >= 1 ? 'bg-[#334155] text-white' : 'bg-gray-200 text-gray-500'}`}>1</div>
        <div className={`flex-1 h-0.5 ${step >= 2 ? 'bg-[#334155]' : 'bg-gray-200'}`}></div>
        <div className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-medium ${step >= 2 ? 'bg-[#334155] text-white' : 'bg-gray-200 text-gray-500'}`}>2</div>
        <span className="text-xs text-gray-500">{step === 1 ? 'Data Kegiatan' : 'Review & Kirim'}</span>
      </div>

      {draftError ? <p role="status" className="text-sm text-amber-800">Draft belum bisa disimpan di browser ini.</p> : draftSaved && <p className="text-sm text-gray-600">Draft tersimpan di perangkat ini.</p>}
      {pendingRequest.current && <p className="text-sm text-amber-800">Pengiriman sebelumnya belum terkonfirmasi. Ajukan kembali untuk memeriksa pengajuan yang sama.</p>}
      <form
        noValidate
        onSubmit={(e) => { e.preventDefault(); handleSubmit(); }}
        className="bg-white rounded-2xl border border-gray-200 shadow-soft p-4 md:p-6 space-y-5"
      >
            {errorMsg && (
              <div role="alert" aria-live="assertive" className="p-3 bg-red-50 text-xs text-red-700 border border-red-200 rounded-lg flex items-start gap-2">
                <Info className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}
        {step === 1 && (
          <div className="space-y-5 animate-fade-in">
            {/* Error & Warning */}
            {inclusiveDurationDays > 7 && (
              <div role="status" aria-live="polite" className="p-3 bg-amber-50 text-xs text-amber-800 border-l-2 border-amber-400 rounded-lg flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>Durasi melebihi tujuh hari. Siapkan persetujuan wali kelas atau pembina untuk diperiksa TU.</span>
              </div>
            )}

            <section className="space-y-2">
              <h3 className="font-semibold text-slate-900">Jadwal pengambilan dan pengembalian</h3>
              <LoanScheduleFields schedule={schedule} onChange={next => { setErrorMsg(null); onScheduleChange(next); }} />
              <p className="text-sm text-slate-700">{scheduleIssue || 'Stok dihitung dari waktu pengambilan sampai pengembalian. TU harus menerima surat sebelum waktu pengambilan.'}</p>
            </section>

            {/* Barang Section */}
            <div className="space-y-2">
              <p className="text-xs font-medium text-gray-500 uppercase tracking-wide border-b border-gray-100 pb-2">
                Barang yang Akan Dipinjam
              </p>
              <div className="space-y-2">
                {daftarPinjam.map((item) => {
                  const matchedProp = allBarang.find((b) => b.id === item.barang_id);
                  const available = matchedProp ? stockForSchedule(matchedProp) : 0;
                  const update = (quantity: number) => { setErrorMsg(null); onUpdateQty(item.barang_id, quantity); };
                  return (
                    <div key={item.barang_id} className="flex flex-wrap justify-between items-center gap-2 bg-gray-50 p-2.5 rounded-lg border border-gray-200">
                      <div className="flex-1">
                        <p className="font-medium text-sm text-gray-800">{matchedProp ? matchedProp.nama : "Unknown"}</p>
                        <p className="text-xs text-gray-500">{matchedProp?.kode}</p>
                        {available !== null && (
                          <p className={`text-sm ${item.jumlah > available ? 'text-red-700' : 'text-slate-700'}`}>
                            {available} unit tersedia pada jadwal ini{item.jumlah > available && ' · Sesuaikan jumlah atau jadwal'}
                          </p>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <label className="text-xs text-gray-600" htmlFor={`jumlah-${item.barang_id}`}>Jumlah</label>
                        <button type="button" aria-label={`Kurangi jumlah ${matchedProp?.nama || 'barang'}`} disabled={item.jumlah <= 1} onClick={() => update(item.jumlah - 1)} className="min-w-11 min-h-11 rounded-lg border border-gray-300 text-lg disabled:opacity-40">−</button>
                        <input id={`jumlah-${item.barang_id}`} type="text" inputMode="numeric" pattern="[0-9]*" value={item.jumlah} onChange={(e) => { const qty = Number(e.target.value); if (Number.isSafeInteger(qty) && qty > 0 && qty <= (available ?? 0)) update(qty); }} className="w-14 h-11 rounded border border-gray-300 px-2 text-sm text-center" />
                        <button type="button" aria-label={`Tambah jumlah ${matchedProp?.nama || 'barang'}`} disabled={item.jumlah >= (available ?? 0)} onClick={() => update(item.jumlah + 1)} className="min-w-11 min-h-11 rounded-lg border border-gray-300 text-lg disabled:opacity-40">+</button>
                        <button type="button" onClick={() => { setErrorMsg(null); onRemoveItem(item.barang_id); }} className="min-h-10 rounded border border-red-200 px-3 text-xs text-red-700 hover:bg-red-50" aria-label={`Hapus ${matchedProp?.nama || 'barang'} dari daftar`}>Hapus</button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label htmlFor="kategori_kegiatan" className={labelClass}>Organisasi / Sifat</label>
                <select
                  id="kategori_kegiatan"
                  value={organisasiId}
                  onChange={(e) => { setOrganisasiId(e.target.value); setEkstraNama(''); setKelasId(''); setPersonId(''); setSuratKetua(''); }}
                  className={selectClass}
                >
                  <option value="">Pilih organisasi</option>
                  {organisasi.map(o => <option key={o.id} value={o.id}>{o.nama} ({o.kode})</option>)}
                </select>
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="keperluan_field" className={labelClass}>Keperluan Rinci / Nama Kegiatan</label>
                <input
                  id="keperluan_field"
                  type="text"
                  placeholder="Contoh: Dokumentasi Upacara Bendera SMAN 1"
                  value={keperluan}
                  onChange={(e) => setKeperluan(e.target.value)}
                  className={inputClass}
                  required
                />
              </div>
            </div>

            {kategoriKegiatan === 'ekskul' && (
              <div>
                <label htmlFor="ekstra_nama" className={labelClass}>Nama Ekstrakurikuler</label>
                <select id="ekstra_nama" value={ekstraNama} onChange={(e) => setEkstraNama(e.target.value)} className={selectClass} required>
                  <option value="">Pilih ekstrakurikuler</option>
                  {ekstrakurikuler.map((nama) => <option key={nama} value={nama}>{nama}</option>)}
                </select>
              </div>
            )}

            {kategoriKegiatan === 'kelas' && <div><label htmlFor="kelas_peminjaman" className={labelClass}>Nama Kelas</label><select id="kelas_peminjaman" value={kelasId} onChange={e => setKelasId(e.target.value)} className={selectClass} required><option value="">Pilih kelas</option>{pilihanKelas.map(o => <option key={o.id} value={o.id}>{o.nama}</option>)}</select>{pilihanKelas.length === 0 && <p className="mt-1 text-xs text-amber-800">Belum ada kelas aktif. Hubungi admin TU untuk menambahkan kelas.</p>}</div>}
            {/* Data surat wajib untuk semua kategori. */}
            {needsSuratData ? (
            <div className="bg-gray-50 border border-gray-200 rounded-lg p-4 space-y-4">
              <p className="text-xs font-medium text-gray-500 uppercase tracking-wide border-b border-gray-200 pb-2">
                Data Surat Cetak
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="surat_nama_kegiatan" className={labelClass}>Nama Kegiatan (Untuk Surat)</label>
                  <input id="surat_nama_kegiatan"
                    type="text"
                    placeholder="Contoh: Hari Kartini"
                    value={suratNamaKegiatan}
                    onChange={(e) => setSuratNamaKegiatan(e.target.value)}
                    className={inputClass}
                    required
                  />
                </div>
                <div>
                  <label htmlFor="surat_tempat" className={labelClass}>Tempat Kegiatan</label>
                  <input id="surat_tempat"
                    type="text"
                    placeholder="Contoh: SMAN 1 Sentolo"
                    value={suratTempat}
                    onChange={(e) => setSuratTempat(e.target.value)}
                    className={inputClass}
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4">
                <div>
                  <label htmlFor="surat_tanggal" className={labelClass}>Tanggal pelaksanaan kegiatan</label>
                  <LoanDateInput id="surat_tanggal" min={tglMulai} max={tglKembali} value={suratTanggal} onChange={setSuratTanggal} className={inputClass} />
                  <p className="mt-1 text-xs text-gray-600">Tanggal kegiatan boleh sesudah tanggal pengambilan.</p>
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <SchoolTimePicker id="surat_waktu_mulai" label="Jam mulai kegiatan (WIB)" value={suratWaktuMulai} onChange={setSuratWaktuMulai} allowed={eventStartTimes} />
                <SchoolTimePicker id="surat_waktu_selesai" label="Jam selesai kegiatan (WIB)" value={suratWaktuSelesai} onChange={setSuratWaktuSelesai} allowed={eventEndTimes} />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-gray-200">
                <div>
                  <label htmlFor="surat_ketua" className={labelClass}>{personLabel}</label>
                  {kategoriKegiatan === 'osis' ? <input id="surat_ketua" type="text" placeholder={personLabel} value={suratKetua} onChange={(e) => setSuratKetua(e.target.value)} className={inputClass} maxLength={100} required /> : <><select id="surat_ketua" value={personId} className={selectClass} required onChange={e => setPersonId(e.target.value)}><option value="">{kategoriKegiatan === 'kelas' ? 'Pilih guru' : 'Pilih pelatih'}</option>{people.map(p => <option key={p.id} value={p.id}>{p.nama}</option>)}</select>{people.length === 0 && <p className="mt-1 text-xs text-amber-800">Daftar belum tersedia. Hubungi admin TU untuk menambahkan data.</p>}</>}
                </div>
              </div>
            </div>
            ) : (
              <div className="bg-blue-50/60 border border-blue-100 rounded-lg p-4 text-xs text-slate-700">
                Data ketua panitia dan surat organisasi tidak diperlukan untuk peminjaman kelas. Penanggung jawab transaksi adalah {currentUser.nama}.
              </div>
            )}

            {tglMulai && tglKembali && inclusiveDurationDays > 7 && (
              <label className="flex items-start gap-2 p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900 cursor-pointer">
                <input
                  type="checkbox"
                  checked={hasPembinaApproval}
                  onChange={(e) => setHasPembinaApproval(e.target.checked)}
                  className="mt-0.5"
                />
                <span>Saya telah memperoleh persetujuan wali kelas atau pembina untuk peminjaman lebih dari 7 hari.</span>
              </label>
            )}

            {/* Catatan */}
            <div>
              <label htmlFor="catatan_field" className={labelClass}>
                Alasan Khusus & Catatan Tambahan (Opsional)
              </label>
              <textarea
                id="catatan_field"
                rows={3}
                maxLength={200}
                placeholder="Tuliskan kelengkapan tambahan yang dibutuhkan (Maks 200 karakter)..."
                value={catatan}
                onChange={(e) => setCatatan(e.target.value)}
                className="w-full px-3 py-2 bg-gray-50 border border-gray-300 rounded-md text-sm text-gray-900 placeholder-gray-500 focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500 resize-none"
              />
            </div>

            {/* Buttons */}
            <div className="pt-4 border-t border-gray-100 flex justify-between items-center gap-3">
              <button
                type="button"
                onClick={onCancel}
                className="px-4 py-2.5 bg-white hover:bg-gray-50 border border-gray-200 text-gray-700 text-sm font-medium rounded-lg transition cursor-pointer"
              >
                Batalkan
              </button>
              <button
                type="button"
                onClick={handleNextStep}
                className="px-6 py-2.5 bg-[#334155] hover:bg-[#1E293B] text-white text-sm font-medium rounded-lg flex items-center gap-1.5 active:scale-95 transition cursor-pointer"
              >
                Review Akhir →
              </button>
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-5 animate-fade-in">
            <h3 className="text-base font-semibold text-gray-900 border-b border-gray-100 pb-3">Review Akhir Peminjaman</h3>

            {/* Rincian Barang */}
            <div className="space-y-2">
              <p className="text-xs font-medium text-gray-500 uppercase tracking-wide">
                Rincian Barang yang Dipinjam
              </p>
              <div className="space-y-2">
                {reviewItems.map((item, index) => {
                  const matched = allBarang.find((b) => b.id === item.barang_id);
                  return (
                    <div key={index} className="flex justify-between items-center bg-gray-50 p-2.5 rounded-lg border border-gray-200">
                      <div className="flex-1">
                        <p className="font-medium text-sm text-gray-800">{matched ? matched.nama : "Barang tidak dikenal"}</p>
                        <p className="text-xs text-gray-500">{matched?.kode}</p>
                      </div>
                      <div className="bg-[#334155] text-white px-2.5 py-1 rounded-lg text-xs font-medium min-w-[3.5rem] text-center">
                        {item.jumlah} unit
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="bg-gray-50 border border-gray-200 rounded-lg p-4 space-y-2.5">
              <div className="flex justify-between border-b border-gray-100 pb-2">
                <span className="text-xs text-gray-500 font-medium">Total Jenis Barang</span>
                <span className="text-xs font-semibold text-gray-800">{reviewItems.length} Jenis</span>
              </div>
              <div className="flex justify-between border-b border-gray-100 pb-2">
                <span className="text-xs text-gray-500 font-medium">Total Unit Barang</span>
                <span className="text-xs font-semibold text-gray-800">{reviewItems.reduce((acc, curr) => acc + curr.jumlah, 0)} Unit</span>
              </div>
              <div className="flex justify-between border-b border-gray-100 pb-2">
                <span className="text-xs text-gray-500 font-medium">Waktu Pelaksanaan</span>
                <span className="text-xs font-semibold text-gray-800">{fmtShortDate(suratTanggal)}, {suratWaktuMulai}–{suratWaktuSelesai}</span>
              </div>
              <p className="text-sm">Ambil {fmtShortDate(tglMulai)} pukul {jamAmbil} WIB · Kembali {fmtShortDate(tglKembali)} pukul {jamKembali} WIB</p>
              <div className="flex justify-between gap-3 border-b border-gray-100 pb-2"><span className="text-xs text-gray-500 font-medium">Organisasi</span><span className="text-xs font-semibold text-gray-800">{selectedOrganisasi?.nama} ({selectedOrganisasi?.kode})</span></div>
              {kategoriKegiatan === 'ekskul' && <div className="flex justify-between border-b border-gray-100 pb-2"><span className="text-xs text-gray-500 font-medium">Ekstrakurikuler</span><span className="text-xs font-semibold text-gray-800">{ekstraNama}</span></div>}
              {kategoriKegiatan === 'kelas' && <div className="flex justify-between border-b border-gray-100 pb-2"><span className="text-xs text-gray-500 font-medium">Kelas</span><span className="text-xs font-semibold text-gray-800">{pilihanKelas.find(o => o.id === kelasId)?.nama}</span></div>}
              <div className="flex justify-between text-xs pt-1">
                <span className="text-gray-500 font-medium">Penanggung Jawab:</span>
                <span className="text-[#334155] font-semibold">{chairName}</span>
              </div>
            </div>

            <div className="p-3 bg-amber-50 border-l-2 border-amber-400 rounded-lg text-xs text-amber-800">
              Jika perlu mengubah jadwal atau jumlah sebelum pengambilan, buka Peminjaman Saya dan pilih Revisi Pengajuan. Cetak ulang surat setelah revisi.
            </div>

            <div className="pt-4 border-t border-gray-100 flex justify-between items-center gap-3">
              <button
                type="button"
                disabled={isSubmitting || Boolean(pendingRequest.current)}
                onClick={() => { setErrorMsg(null); setStep(1); }}
                className="px-4 py-2.5 bg-white hover:bg-gray-50 border border-gray-200 text-gray-700 text-sm font-medium rounded-lg transition cursor-pointer"
              >
                ← Kembali Edit
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="flex-1 max-w-sm bg-[#334155] hover:bg-[#1E293B] text-white text-sm font-medium rounded-lg py-2.5 flex justify-center items-center gap-1.5 active:scale-95 transition cursor-pointer"
              >
                <Send className="w-4 h-4" />
                {isSubmitting ? 'Menyinkronkan...' : 'Ajukan Peminjaman'}
              </button>
            </div>
          </div>
        )}
      </form>
    </div>
  );
}
