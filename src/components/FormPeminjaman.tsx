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
  getPeminjaman,
  getOrganisasi,
  getPenanggungJawab,
  createLoan,
} from "../data/db";
import { fmtTgl } from "../utils";
import { getAvailableQuantityForPeriod, getLocalDateString } from "../dateAvailability";
import { ApiError } from '../data/api';
import { LOAN_TIME_OPTIONS, loanTimeError, schoolClock, earliestLoanDate } from '../../shared/loan-time.js';
import SchoolTimePicker from './SchoolTimePicker';
import {
  ShoppingBag,
  Calendar,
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
  onUpdateQty,
  onRemoveItem,
  clearDaftarPinjam,
  onSuccess,
  onPrintSurat,
  onCancel,
}: FormPeminjamanProps) {
  const allBarang = getBarang().filter((b) => b.status === "aktif");

  const todayStr = getLocalDateString();
  const twoDaysLater = new Date();
  twoDaysLater.setDate(twoDaysLater.getDate() + 2);
  const defaultEndStr = getLocalDateString(twoDaysLater);

  const [step, setStep] = useState<1 | 2>(1);

  const [tglMulai, setTglMulai] = useState(() => earliestLoanDate());
  const [tglKembali, setTglKembali] = useState(defaultEndStr);
  const [keperluan, setKeperluan] = useState("");
  const [organisasiId, setOrganisasiId] = useState('osis');
  const organisasi = getOrganisasi().filter(o => o.aktif && !o.induk_id);
  const selectedOrganisasi = organisasi.find(o => o.id === organisasiId);
  const kategoriKegiatan = selectedOrganisasi?.jenis || 'osis';
  const [ekstraNama, setEkstraNama] = useState("");
  const [kelasId, setKelasId] = useState('');
  const pilihanKelas = getOrganisasi().filter(o => o.aktif && o.induk_id === organisasiId && o.jenis === 'kelas');
  const ekstrakurikuler = getOrganisasi().filter(o => o.aktif && o.induk_id === organisasiId).map(o => o.nama);
  const [catatan, setCatatan] = useState("");

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [warningMsg, setWarningMsg] = useState<string | null>(null);
  const [submittedLoan, setSubmittedLoan] = useState<Peminjaman | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const requestId = useRef(crypto.randomUUID());
  const submitting = useRef(false);
  const pendingRequest = useRef<(Peminjaman & { persetujuan_pembina: boolean }) | null>(null);

  const [suratNamaKegiatan, setSuratNamaKegiatan] = useState("");
  const [suratTanggal, setSuratTanggal] = useState(() => earliestLoanDate());
  const HARI_ID = ['Minggu','Senin','Selasa','Rabu','Kamis','Jumat','Sabtu'];
  const derivedHari = suratTanggal
    ? HARI_ID[new Date(suratTanggal + 'T12:00:00').getDay()]
    : 'Senin';
  const [suratWaktuMulai, setSuratWaktuMulai] = useState("07:00");
  const [suratWaktuSelesai, setSuratWaktuSelesai] = useState("15:30");
  const [clockNow, setClockNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setClockNow(new Date()), 15000);
    return () => window.clearInterval(timer);
  }, []);
  const clock = schoolClock(clockNow);
  const minimumDate = earliestLoanDate(clockNow);
  const minimumEndDate = tglMulai > minimumDate ? tglMulai : minimumDate;
  const startTimes = LOAN_TIME_OPTIONS.filter(time => time < '15:30' && tglMulai >= minimumDate && (tglMulai !== clock.date || time > clock.time));
  const endTimes = LOAN_TIME_OPTIONS.filter(time => time > suratWaktuMulai);
  const [suratTempat, setSuratTempat] = useState("SMAN 1 Sentolo");
  const [suratKetua, setSuratKetua] = useState("");
  const [suratNisKetua, setSuratNisKetua] = useState("");
  const [identityType, setIdentityType] = useState<'nis' | 'nip' | 'lainnya'>('nis');
  const [personId, setPersonId] = useState('');
  const people = getPenanggungJawab().filter(p => p.aktif && p.jenis === (kategoriKegiatan === 'kelas' ? 'guru' : 'pelatih'));
  useEffect(() => {
    setPersonId(''); setSuratKetua(''); setSuratNisKetua('');
    setIdentityType(kategoriKegiatan === 'kelas' ? 'nip' : kategoriKegiatan === 'ekskul' ? 'lainnya' : 'nis');
  }, [organisasiId]);
  const [hasPembinaApproval, setHasPembinaApproval] = useState(false);

  useEffect(() => {
    if (tglMulai && tglKembali) {
      const start = new Date(tglMulai);
      const end = new Date(tglKembali);
      const diffTime = Math.abs(end.getTime() - start.getTime());
      const diffDays = Math.floor(diffTime / (1000 * 60 * 60 * 24)) + 1;

      if (end < start) {
        setErrorMsg("Tanggal pengembalian rencana tidak boleh sebelum tanggal mulai.");
        setWarningMsg(null);
      } else {
        setErrorMsg(null);
        if (diffDays > 7) {
          setWarningMsg("Durasi peminjaman melebihi batas standar (7 hari). Cantumkan persetujuan wali kelas/pembina pada kolom catatan.");
        } else {
          setWarningMsg(null);
        }
      }
    }
  }, [tglMulai, tglKembali]);

  const needsSuratData = true;
  const inclusiveDurationDays = tglMulai && tglKembali
    ? Math.floor((new Date(tglKembali + 'T12:00:00').getTime() - new Date(tglMulai + 'T12:00:00').getTime()) / 86400000) + 1
    : 0;
  const personLabel = kategoriKegiatan === 'kelas' ? 'Nama Guru Penanggung Jawab' : kategoriKegiatan === 'ekskul' ? 'Nama Pembina / Pelatih' : 'Nama Penanggung Jawab Kegiatan';
  const identifierLabel = identityType === 'lainnya' ? 'Identitas (opsional)' : identityType.toUpperCase();
  const identifierPlaceholder = identityType === 'nip' ? 'NIP 18 digit' : identityType === 'nis' ? 'NIS siswa penanggung jawab' : 'Boleh dikosongkan jika tidak memiliki NIP';

  const validateRequiredFields = () => {
    if (!selectedOrganisasi) return 'Pilih organisasi aktif yang tersedia.';
    if (kategoriKegiatan !== 'osis' && !people.some(p => p.id === personId)) return kategoriKegiatan === 'kelas' ? 'Pilih guru penanggung jawab dari daftar.' : 'Pilih pelatih ekstrakurikuler dari daftar.';
    if (!tglMulai) return "Tanggal mulai wajib diisi.";
    if (!tglKembali) return "Tanggal pengembalian rencana wajib diisi.";
    const timeError = loanTimeError(tglMulai, suratWaktuMulai, suratWaktuSelesai);
    if (timeError) return timeError;
    if (!keperluan.trim()) return "Harap isi deskripsi keperluan kegiatan peminjaman.";
    if (kategoriKegiatan === 'ekskul' && !ekstrakurikuler.includes(ekstraNama)) return 'Pilih nama ekstrakurikuler.';
    if (kategoriKegiatan === 'kelas' && !pilihanKelas.some(o => o.id === kelasId)) return 'Pilih kelas yang tersedia. Jika daftar kosong, hubungi admin TU untuk menambahkan kelas.';
    if (needsSuratData) {
      if (!suratNamaKegiatan.trim()) return "Harap isi nama kegiatan untuk surat.";
      if (!suratTanggal) return "Harap pilih tanggal pelaksanaan.";
      if (suratTanggal < tglMulai || suratTanggal > tglKembali) return "Tanggal kegiatan harus berada dalam periode peminjaman.";
      if (!suratTempat.trim()) return "Harap isi tempat kegiatan untuk surat.";
      if (!suratKetua.trim()) return `Harap isi ${personLabel.toLowerCase()}.`;
      if (identityType === 'nis' && !/^\d+$/.test(suratNisKetua)) return 'NIS penanggung jawab wajib diisi dengan angka.';
      if (identityType === 'nip' && !/^\d{18}$/.test(suratNisKetua)) return 'NIP penanggung jawab harus terdiri dari 18 digit.';
    }
    return null;
  };

  const handleSuratNipKetuaChange = (value: string) => {
    if (identityType === 'lainnya' || /^\d*$/.test(value)) {
      setSuratNisKetua(value);
    }
  };

  const getAvailabilityError = () => {
    const currentBarang = getBarang();
    const currentLoans = getPeminjaman();
    for (const item of daftarPinjam) {
      const match = currentBarang.find((barang) => barang.id === item.barang_id);
      if (!match || match.status !== "aktif") {
        return "Terdapat barang yang tidak valid atau sedang tidak tersedia. Muat ulang katalog.";
      }
      const available = getAvailableQuantityForPeriod(match, tglMulai, tglKembali, currentLoans);
      if (item.jumlah > available) {
        return "Stok " + match.nama + " tidak mencukupi pada rentang tanggal tersebut. Tersedia: " + available + " unit.";
      }
    }
    return null;
  };
  const handleNextStep = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setWarningMsg(null);

    if (!tglMulai || !tglKembali) {
      setErrorMsg("Tanggal mulai dan tanggal selesai wajib diisi.");
      return;
    }
    if (tglMulai < todayStr) {
      setErrorMsg("Tanggal mulai tidak boleh sebelum hari ini.");
      return;
    }
    if (new Date(tglKembali) < new Date(tglMulai)) {
      setErrorMsg("Tanggal pengembalian rencana tidak boleh sebelum tanggal mulai.");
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
    if (submitting.current || daftarPinjam.length === 0) return;
    if (!pendingRequest.current) {
      const validationError = validateRequiredFields();
      if (validationError) { setErrorMsg(validationError); return; }
    }
    // Periksa lagi saat submit untuk menutup perubahan stok setelah halaman review dibuka.
    const availabilityError = getAvailabilityError();
    if (availabilityError && !pendingRequest.current) {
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
      surat_ketua_panitia: needsSuratData ? suratKetua.trim() : undefined,
      surat_nis_ketua: needsSuratData ? suratNisKetua.trim() : undefined,
      surat_identitas_jenis: identityType,
      penanggung_jawab_id: kategoriKegiatan !== 'osis' ? personId : undefined,
    };

    // Ketersediaan dihitung dari stok total dan semua jadwal yang bertabrakan.
    // Stok global tidak dikurangi hanya karena tanggal peminjaman berada di masa depan.
    try {
      submitting.current = true;
      pendingRequest.current ||= { ...newPeminjaman, persetujuan_pembina: hasPembinaApproval };
      const saved = await createLoan(pendingRequest.current);
      clearDaftarPinjam();
      setSubmittedLoan(saved.loan);
    } catch (error) {
      if (error instanceof ApiError && error.status >= 400 && error.status < 500) { pendingRequest.current = null; requestId.current = crypto.randomUUID(); }
      setErrorMsg(pendingRequest.current ? 'Hasil pengiriman belum dapat dipastikan. Tekan Kirim lagi untuk memeriksa pengajuan yang sama.' : error instanceof Error ? error.message : 'Pengajuan belum dapat dikirim. Coba lagi.');
    } finally {
      submitting.current = false;
      setIsSubmitting(false);
    }
  };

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
              <span className="font-medium text-gray-700">{submittedLoan.tgl_mulai}</span>
            </div>
            <div className="flex justify-between text-xs">
              <span className="text-gray-500 font-medium">Tahap Berikutnya:</span>
              <span className="font-medium text-gray-700">{requiresLetter ? 'Cetak dan serahkan surat fisik ke TU' : 'Verifikasi oleh petugas TU'}</span>
            </div>
          </div>

          <p className="text-xs text-gray-600 leading-relaxed bg-green-50 p-3 border border-green-100 rounded-lg text-left">
            Pantau status persetujuan melalui Peminjaman Saya. {requiresLetter ? 'Cetak dan serahkan surat pengajuan fisik kepada Tata Usaha.' : 'Pengajuan ini tidak memerlukan surat fisik dan langsung masuk antrean verifikasi.'}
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
            {warningMsg && (
              <div role="status" aria-live="polite" className="p-3 bg-amber-50 text-xs text-amber-800 border-l-2 border-amber-400 rounded-lg flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{warningMsg}</span>
              </div>
            )}

            {/* Barang Section */}
            <div className="space-y-2">
              <p className="text-xs font-medium text-gray-500 uppercase tracking-wide border-b border-gray-100 pb-2">
                Barang yang Akan Dipinjam
              </p>
              <div className="space-y-2">
                {daftarPinjam.map((item) => {
                  const matchedProp = allBarang.find((b) => b.id === item.barang_id);
                  return (
                    <div key={item.barang_id} className="flex flex-wrap justify-between items-center gap-2 bg-gray-50 p-2.5 rounded-lg border border-gray-200">
                      <div className="flex-1">
                        <p className="font-medium text-sm text-gray-800">{matchedProp ? matchedProp.nama : "Unknown"}</p>
                        <p className="text-xs text-gray-500">{matchedProp?.kode}</p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <label className="text-xs text-gray-600" htmlFor={`jumlah-${item.barang_id}`}>Jumlah</label>
                        <button type="button" aria-label={`Kurangi jumlah ${matchedProp?.nama || 'barang'}`} disabled={item.jumlah <= 1} onClick={() => onUpdateQty(item.barang_id, item.jumlah - 1)} className="min-w-11 min-h-11 rounded-lg border border-gray-300 text-lg disabled:opacity-40">−</button>
                        <input id={`jumlah-${item.barang_id}`} type="text" inputMode="numeric" pattern="[0-9]*" value={item.jumlah} onChange={(e) => { const qty = Number(e.target.value); if (Number.isSafeInteger(qty) && qty > 0 && qty <= (matchedProp?.stok_total || 0)) onUpdateQty(item.barang_id, qty); }} className="w-14 h-11 rounded border border-gray-300 px-2 text-sm text-center" />
                        <button type="button" aria-label={`Tambah jumlah ${matchedProp?.nama || 'barang'}`} disabled={item.jumlah >= (matchedProp?.stok_total || 0)} onClick={() => onUpdateQty(item.barang_id, item.jumlah + 1)} className="min-w-11 min-h-11 rounded-lg border border-gray-300 text-lg disabled:opacity-40">+</button>
                        <button type="button" onClick={() => onRemoveItem(item.barang_id)} className="min-h-10 rounded border border-red-200 px-3 text-xs text-red-700 hover:bg-red-50" aria-label={`Hapus ${matchedProp?.nama || 'barang'} dari daftar`}>Hapus</button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Dates */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="tgl_mulai" className={`${labelClass} flex items-center gap-1`}>
                  <Calendar className="w-3.5 h-3.5 text-gray-500" />
                  Rencana Tanggal Mulai
                </label>
                <input
                  id="tgl_mulai"
                  type="date"
                  min={minimumDate}
                  value={tglMulai}
                  onChange={(e) => setTglMulai(e.target.value)}
                  className={inputClass}
                  required
                />
              </div>
              <div>
                <label htmlFor="tgl_kembali" className={`${labelClass} flex items-center gap-1`}>
                  <Calendar className="w-3.5 h-3.5 text-gray-500" />
                  Selesai Peminjaman
                </label>
                <input
                  id="tgl_kembali"
                  type="date"
                  min={minimumEndDate}
                  value={tglKembali}
                  onChange={(e) => setTglKembali(e.target.value)}
                  className={inputClass}
                  required
                />
              </div>
            </div>

            {/* Category & Purpose */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <SchoolTimePicker id="surat_waktu_mulai" label="Waktu Mulai (WIB)" value={suratWaktuMulai} onChange={setSuratWaktuMulai} allowed={startTimes} />
              <SchoolTimePicker id="surat_waktu_selesai" label="Waktu Selesai (WIB)" value={suratWaktuSelesai} onChange={setSuratWaktuSelesai} allowed={endTimes} />
              <p className="sm:col-span-2 text-xs text-gray-600">Jam layanan 06.00–15.30 WIB. {tglMulai === clock.date && clock.time >= '15:30' ? 'Layanan hari ini sudah tutup. Pilih tanggal mulai berikutnya.' : 'Untuk hari ini, pilih waktu mulai yang belum lewat.'}</p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label htmlFor="kategori_kegiatan" className={labelClass}>Organisasi / Sifat</label>
                <select
                  id="kategori_kegiatan"
                  value={organisasiId}
                  onChange={(e) => { setOrganisasiId(e.target.value); setEkstraNama(''); setKelasId(''); }}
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
                  <label htmlFor="surat_tanggal" className={labelClass}>Hari & Tanggal Pelaksanaan</label>
                  <input id="surat_tanggal" min={minimumEndDate} max={tglKembali}
                    type="date"
                    value={suratTanggal}
                    onChange={(e) => setSuratTanggal(e.target.value)}
                    className={inputClass}
                  />
                  {suratTanggal && (
                    <p className="text-xs text-[#334155] font-medium mt-1"> 
                      {derivedHari}, {fmtTgl(suratTanggal)}
                    </p>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-gray-200">
                <div>
                  <label htmlFor="surat_ketua" className={labelClass}>{personLabel}</label>
                  {kategoriKegiatan === 'osis' ? <input id="surat_ketua" type="text" placeholder={personLabel} value={suratKetua} onChange={(e) => setSuratKetua(e.target.value)} className={inputClass} maxLength={100} required /> : <><select id="surat_ketua" value={personId} className={selectClass} required onChange={e => { const person = people.find(p => p.id === e.target.value); setPersonId(e.target.value); setSuratKetua(person?.nama || ''); setSuratNisKetua(person?.nip || ''); setIdentityType(kategoriKegiatan === 'kelas' ? 'nip' : 'lainnya'); }}><option value="">{kategoriKegiatan === 'kelas' ? 'Pilih guru' : 'Pilih pelatih'}</option>{people.map(p => <option key={p.id} value={p.id}>{p.nama}</option>)}</select>{people.length === 0 && <p className="mt-1 text-xs text-amber-800">Daftar belum tersedia. Hubungi admin TU untuk menambahkan data.</p>}</>}
                </div>
                {kategoriKegiatan === 'osis' && <div>
                  <label htmlFor="surat_jenis_identitas" className={labelClass}>Jenis Identitas Penanggung Jawab</label>
                  <select id="surat_jenis_identitas" value={identityType} onChange={e => { setIdentityType(e.target.value as typeof identityType); setSuratNisKetua(''); }} className={selectClass}><option value="nis">NIS — Siswa</option><option value="nip">NIP — Guru / Pembina</option><option value="lainnya">Tanpa NIP / Identitas lain (opsional)</option></select>
                  <label htmlFor="surat_identitas" className={labelClass}>{identifierLabel}</label>
                  <input id="surat_identitas"
                    type="text"
                    inputMode={identityType === 'lainnya' ? 'text' : 'numeric'}
                    pattern={identityType === 'lainnya' ? undefined : '[0-9]*'}
                    maxLength={identityType === 'nip' ? 18 : 50}
                    placeholder={identifierPlaceholder}
                    value={suratNisKetua}
                    onChange={(e) => handleSuratNipKetuaChange(e.target.value)}
                    className={inputClass}
                    required={identityType !== 'lainnya'}
                  />
                </div>}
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
                {daftarPinjam.map((item, index) => {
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
                <span className="text-xs font-semibold text-gray-800">{daftarPinjam.length} Jenis</span>
              </div>
              <div className="flex justify-between border-b border-gray-100 pb-2">
                <span className="text-xs text-gray-500 font-medium">Total Unit Barang</span>
                <span className="text-xs font-semibold text-gray-800">{daftarPinjam.reduce((acc, curr) => acc + curr.jumlah, 0)} Unit</span>
              </div>
              <div className="flex justify-between border-b border-gray-100 pb-2">
                <span className="text-xs text-gray-500 font-medium">Waktu Pelaksanaan</span>
                <span className="text-xs font-semibold text-gray-800">{needsSuratData ? suratTanggal : tglMulai}, {suratWaktuMulai}–{suratWaktuSelesai}</span>
              </div>
              <div className="flex justify-between gap-3 border-b border-gray-100 pb-2"><span className="text-xs text-gray-500 font-medium">Organisasi</span><span className="text-xs font-semibold text-gray-800">{selectedOrganisasi?.nama} ({selectedOrganisasi?.kode})</span></div>
              {kategoriKegiatan === 'ekskul' && <div className="flex justify-between border-b border-gray-100 pb-2"><span className="text-xs text-gray-500 font-medium">Ekstrakurikuler</span><span className="text-xs font-semibold text-gray-800">{ekstraNama}</span></div>}
              {kategoriKegiatan === 'kelas' && <div className="flex justify-between border-b border-gray-100 pb-2"><span className="text-xs text-gray-500 font-medium">Kelas</span><span className="text-xs font-semibold text-gray-800">{pilihanKelas.find(o => o.id === kelasId)?.nama}</span></div>}
              <div className="flex justify-between text-xs pt-1">
                <span className="text-gray-500 font-medium">Penanggung Jawab:</span>
                <span className="text-[#334155] font-semibold">{suratKetua}{kategoriKegiatan === 'osis' && suratNisKetua ? ` (${identifierLabel}: ${suratNisKetua})` : ''}</span>
              </div>
            </div>

            <div className="p-3 bg-amber-50 border-l-2 border-amber-400 rounded-lg text-xs text-amber-800">
              Pastikan semua data benar. Setelah mengajukan, pengajuan tidak dapat direvisi sendiri. Jika ada kesalahan, hubungi TU untuk pembatalan.
            </div>

            <div className="pt-4 border-t border-gray-100 flex justify-between items-center gap-3">
              <button
                type="button"
                disabled={isSubmitting || Boolean(pendingRequest.current)}
                onClick={() => setStep(1)}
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
