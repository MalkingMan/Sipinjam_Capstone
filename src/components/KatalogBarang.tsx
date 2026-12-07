/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useState } from 'react';
import { Barang, Kategori, DetailPeminjaman } from '../types';
import { getBarang, getKategori, getPeminjaman } from '../data/db';
import { Search, Info, MapPin, CheckCircle, XCircle, Grid, CalendarCheck, ArrowLeft, Plus, Minus, ChevronLeft, ChevronRight } from 'lucide-react';
import { getLocalDateString, getAvailableQuantityForPeriod, RESERVING_LOAN_STATUSES } from '../dateAvailability';
import { useAccessibleDialog } from '../useAccessibleDialog';
import type { LoanSchedule, ScheduleAvailability } from '../dateAvailability';
import LoanScheduleFields from './LoanScheduleFields';

interface KatalogBarangProps {
  daftarPinjam?: DetailPeminjaman[];
  onAddDaftarPinjam?: (barangId: string, jumlah: number) => void;
  isAdminPreview?: boolean;
  schedule: LoanSchedule;
  onScheduleChange: (schedule: LoanSchedule) => void;
  scheduleIssue: string | null;
  stockForSchedule: ScheduleAvailability;
}

interface CalendarBookingInfo {
  kode: string;
  peminjamNama: string;
  kegiatan: string;
  jumlah: number;
}

export default function KatalogBarang({ daftarPinjam = [], onAddDaftarPinjam, isAdminPreview = false, schedule, onScheduleChange, scheduleIssue, stockForSchedule }: KatalogBarangProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedKategori, setSelectedKategori] = useState('semua');
  const [selectedBarangId, setSelectedBarangId] = useState<string | null>(null);
  const [qtySelection, setQtySelection] = useState<Record<string, number>>({});
  const [conflictDialog, setConflictDialog] = useState<{ barang: Barang, qty: number, existingQty: number } | null>(null);
  const closeConflictDialog = useCallback(() => setConflictDialog(null), []);
  const conflictDialogRef = useAccessibleDialog<HTMLDivElement>(Boolean(conflictDialog), closeConflictDialog);
  const [calendarMonth, setCalendarMonth] = useState(() => {
    const today = new Date();
    return new Date(today.getFullYear(), today.getMonth(), 1);
  });
  const [calendarTooltip, setCalendarTooltip] = useState<{
    x: number;
    y: number;
    bookings: CalendarBookingInfo[];
    remaining: number;
  } | null>(null);

  const barangList = getBarang();
  const selectedBarangDetail = barangList.find(barang => barang.id === selectedBarangId);
  const kategoriList = getKategori();
  const allLoans = getPeminjaman();

  const showToast = (message: string) => {
    const toast = document.createElement('div');
    toast.className = 'fixed bottom-4 left-1/2 transform -translate-x-1/2 bg-gray-900 text-white px-4 py-2 rounded-lg shadow-xl text-xs font-medium z-50 animate-fade-in';
    toast.textContent = message;
    document.body.appendChild(toast);
    setTimeout(() => { toast.remove(); }, 2000);
  };

  const handleAddSubmit = (barang: Barang, qty: number) => {
    if (qty < 1 || qty > (stockForSchedule(barang) ?? 0)) return;
    const existing = daftarPinjam.find(p => p.barang_id === barang.id);
    if (existing) {
      setConflictDialog({ barang, qty, existingQty: existing.jumlah });
      return;
    }
    if (onAddDaftarPinjam) {
      onAddDaftarPinjam(barang.id, qty);
      showToast(`${barang.nama} ×${qty} ditambahkan ke Daftar`);
      setQtySelection(prev => ({ ...prev, [barang.id]: 1 }));
    }
  };

  const handleResolveConflict = (mode: 'replace' | 'add') => {
    if (!conflictDialog || !onAddDaftarPinjam) return;
    const { barang, qty, existingQty } = conflictDialog;
    const latest = barangList.find(item => item.id === barang.id);
    const finalQty = mode === 'add' ? existingQty + qty : qty;
    if (!latest || finalQty > (stockForSchedule(latest) ?? 0)) return;
    onAddDaftarPinjam(barang.id, finalQty);
    showToast(`${barang.nama} diubah jumlahnya menjadi ×${finalQty}`);
    setQtySelection(prev => ({ ...prev, [barang.id]: 1 }));
    setConflictDialog(null);
  };

  const conflictItem = barangList.find(barang => barang.id === conflictDialog?.barang.id);
  const conflictLimit = conflictItem ? stockForSchedule(conflictItem) ?? 0 : 0;

  const renderQuantityControls = (barang: Barang) => {
    const max = stockForSchedule(barang) ?? 0;
    const qty = Math.min(max, qtySelection[barang.id] ?? 1);
    const chooseQty = (jumlah: number) => setQtySelection(previous => ({ ...previous, [barang.id]: jumlah }));
    return (
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center bg-gray-50 border border-gray-200 rounded-lg">
          <button type="button" aria-label={`Kurangi jumlah ${barang.nama}`} onClick={() => chooseQty(qty - 1)}
            disabled={qty <= 1} className="w-11 h-11 grid place-items-center rounded-md hover:bg-gray-200 disabled:opacity-50">
            <Minus className="h-3.5 w-3.5" />
          </button>
          <span className="text-sm w-6 text-center">{qty}</span>
          <button type="button" aria-label={`Tambah jumlah ${barang.nama}`} onClick={() => chooseQty(qty + 1)}
            disabled={qty >= max} className="w-11 h-11 grid place-items-center rounded-md hover:bg-gray-200 disabled:opacity-50">
            <Plus className="h-3.5 w-3.5" />
          </button>
        </div>
        <button type="button" onClick={() => handleAddSubmit(barang, qty)} disabled={!qty}
          className="flex-1 min-h-11 bg-slate-700 hover:bg-slate-800 text-white text-xs font-medium px-3 rounded-lg disabled:bg-gray-200 disabled:text-gray-600 disabled:cursor-not-allowed">
          Tambah ke Daftar
        </button>
      </div>
    );
  };

  const renderScheduleStock = (barang: Barang) => {
    const available = stockForSchedule(barang);
    return (
      <p className={`text-sm font-semibold ${available === null ? 'text-slate-600' : available > 0 ? 'text-green-800' : 'text-red-700'}`}>
        {barang.status !== 'aktif' ? 'Barang tidak dapat dipinjam' : available === null ? 'Pilih jadwal untuk cek stok' : `${available} unit tersedia pada jadwal ini`}
      </p>
    );
  };

  const scheduleEditor = !isAdminPreview && (
    <section aria-labelledby="catalog-schedule" className="space-y-3 rounded-xl border border-gray-200 bg-white p-4">
      <h3 id="catalog-schedule" className="font-semibold text-slate-900">Jadwal pengambilan dan pengembalian</h3>
      <LoanScheduleFields schedule={schedule} onChange={onScheduleChange} />
      <p role="status" className="text-sm text-slate-700">
        {scheduleIssue || 'Stok dihitung untuk seluruh waktu dari pengambilan sampai pengembalian.'}
      </p>
    </section>
  );

  const filteredBarangList = barangList.filter((b) => {
    const matchesSearch = b.nama.toLowerCase().includes(searchQuery.toLowerCase()) ||
      b.kode.toLowerCase().includes(searchQuery.toLowerCase()) ||
      b.deskripsi.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesKategori = selectedKategori === 'semua' || b.kategori_id === selectedKategori;
    return matchesSearch && matchesKategori;
  });

  const getBookedDatesInfo = (barangId: string) => {
    const bookedDays: Record<string, CalendarBookingInfo[]> = {};
    allLoans
      .filter((l) => RESERVING_LOAN_STATUSES.includes(l.status))
      .forEach((loan) => {
        const bookedItem = loan.items.find((item) => item.barang_id === barangId);
        if (bookedItem) {
          const monthStart = getLocalDateString(calendarMonth);
          const monthEnd = getLocalDateString(new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() + 1, 0));
          const overdue = loan.tahan_stok || (['dipinjam', 'terlambat'].includes(loan.status) && loan.tgl_kembali_rencana < getLocalDateString());
          const date = new Date(`${loan.tgl_mulai > monthStart ? loan.tgl_mulai : monthStart}T12:00:00`);
          const end = new Date(`${overdue || loan.tgl_kembali_rencana > monthEnd ? monthEnd : loan.tgl_kembali_rencana}T12:00:00`);
          while (date <= end) {
            const dateKey = getLocalDateString(date);
            const existingBookings = bookedDays[dateKey] || [];
            if (!existingBookings.some((booking) => booking.kode === (loan.kode || loan.id))) {
              bookedDays[dateKey] = [
                ...existingBookings,
                {
                  kode: loan.kode || loan.id,
                  peminjamNama: loan.peminjam_nama,
                  kegiatan: loan.surat_nama_kegiatan || loan.keperluan,
                  jumlah: bookedItem.jumlah,
                },
              ];
            }
            date.setDate(date.getDate() + 1);
          }
        }
      });
    return bookedDays;
  };

  const renderBookingCalendar = (barangId: string) => {
    const bookedDays = getBookedDatesInfo(barangId);
    const selectedBarang = barangList.find((barang) => barang.id === barangId);
    const year = calendarMonth.getFullYear();
    const month = calendarMonth.getMonth();
    const totalDays = new Date(year, month + 1, 0).getDate();
    const daysArr = Array.from({ length: totalDays }, (_, i) => i + 1);
    const leadingEmptyDays = (new Date(year, month, 1).getDay() + 6) % 7;
    const dayNames = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];
    const today = new Date();
    const isCurrentMonth = year === today.getFullYear() && month === today.getMonth();

    const moveMonth = (offset: number) => {
      setCalendarTooltip(null);
      setCalendarMonth((current) => new Date(current.getFullYear(), current.getMonth() + offset, 1));
    };

    const showBookingTooltip = (event: React.MouseEvent<HTMLElement> | React.FocusEvent<HTMLElement>, bookings: CalendarBookingInfo[], remaining: number) => {
      if (bookings.length === 0) return;
      const rect = event.currentTarget.getBoundingClientRect();
      const pointerX = 'clientX' in event ? event.clientX : rect.left + rect.width / 2;
      const pointerY = 'clientY' in event ? event.clientY : rect.top;
      const safeX = Math.max(140, Math.min(window.innerWidth - 140, pointerX));
      setCalendarTooltip({ x: safeX, y: pointerY, bookings, remaining });
    };

    return (
      <div className="bg-gray-50 p-4 rounded-xl border border-gray-200 mt-4">
        <div className="flex flex-wrap justify-between items-center gap-3 mb-3">
          <span className="text-xs font-medium text-gray-700 flex items-center gap-1">
            <CalendarCheck className="w-4 h-4 text-[#334155]" />
            Kalender Booking
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => moveMonth(-1)}
              aria-label="Lihat bulan sebelumnya"
              className="p-1.5 rounded-md border border-gray-200 bg-white text-gray-600 hover:bg-gray-100 transition"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <span className="min-w-28 text-center text-xs font-semibold text-gray-800 capitalize">
              {calendarMonth.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' })}
            </span>
            <button
              type="button"
              onClick={() => moveMonth(1)}
              aria-label="Lihat bulan berikutnya"
              className="p-1.5 rounded-md border border-gray-200 bg-white text-gray-600 hover:bg-gray-100 transition"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
            {!isCurrentMonth && (
              <button
                type="button"
                onClick={() => {
                  setCalendarTooltip(null);
                  setCalendarMonth(new Date(today.getFullYear(), today.getMonth(), 1));
                }}
                className="ml-1 px-2 py-1.5 rounded-md border border-gray-200 bg-white text-[10px] font-medium text-gray-600 hover:bg-gray-100 transition"
              >
                Bulan Ini
              </button>
            )}
          </div>
          <div className="w-full flex justify-end gap-2 text-[10px] font-medium">
            <span className="flex items-center gap-1 text-gray-500">
              <span className="w-2.5 h-2.5 bg-white border border-gray-200 rounded-full inline-block"></span>Tersedia
            </span>
            <span className="flex items-center gap-1 text-amber-600">
              <span className="w-2.5 h-2.5 bg-amber-50 border border-amber-300 rounded-full inline-block"></span>Dipesan
            </span>
          </div>
        </div>
        <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-medium text-gray-500 pb-1 mb-1 border-b border-gray-200">
          {dayNames.map((name, i) => <div key={i}>{name}</div>)}
        </div>
        <div className="grid grid-cols-7 gap-1 text-center">
          {Array.from({ length: leadingEmptyDays }, (_, index) => <div key={`empty-${index}`} />)}
          {daysArr.map((day) => {
            const dateKey = getLocalDateString(new Date(year, month, day));
            const bookings = bookedDays[dateKey] || [];
            const remaining = selectedBarang ? getAvailableQuantityForPeriod(selectedBarang, dateKey, dateKey, allLoans) : 0;
            const isBooked = bookings.length > 0;
            const isFull = remaining === 0;
            return (
              <button
                type="button"
                key={day}
                onMouseEnter={(event) => showBookingTooltip(event, bookings, remaining)}
                onMouseMove={(event) => showBookingTooltip(event, bookings, remaining)}
                onMouseLeave={() => setCalendarTooltip(null)}
                onFocus={(event) => showBookingTooltip(event, bookings, remaining)}
                onBlur={() => setCalendarTooltip(null)}
                onClick={(event) => isBooked && showBookingTooltip(event, bookings, remaining)}
                aria-label={day + ': ' + remaining + ' dari ' + (selectedBarang?.stok_total || 0) + ' unit tersedia'}
                className={'min-h-9 rounded-md border px-0.5 py-1 text-[10px] font-medium transition-all ' + (isFull
                  ? 'border-red-200 bg-red-50 text-red-700'
                  : isBooked
                    ? 'border-amber-200 bg-amber-50 text-amber-800'
                    : 'border-gray-100 bg-white text-gray-700 hover:bg-gray-100')}
              >
                <span className="block text-xs">{day}</span>
                <span className="block">{remaining} unit</span>
              </button>
            );
          })}
        </div>
        {calendarTooltip && (
          <div
            className="fixed z-[100] pointer-events-none w-64 -translate-x-1/2 -translate-y-full -mt-3 rounded-xl bg-slate-900 px-3 py-2.5 text-left text-white shadow-xl"
            style={{ left: calendarTooltip.x, top: calendarTooltip.y }}
            role="tooltip"
          >
            <div className="space-y-2">
              {calendarTooltip.bookings.map((booking, index) => (
                <div key={booking.kode} className={index > 0 ? 'border-t border-white/15 pt-2' : ''}>
                  <p className="text-[10px] font-medium uppercase tracking-wide text-slate-300">{booking.kode}</p>
                  {isAdminPreview ? (
                    <>
                      <p className="mt-0.5 text-xs font-semibold">{booking.peminjamNama}</p>
                      <p className="mt-0.5 text-[11px] leading-snug text-slate-200">{booking.kegiatan} · {booking.jumlah} unit</p>
                    </>
                  ) : (
                    <p className="mt-0.5 text-[11px] leading-snug text-slate-200">Jadwal teralokasi · {booking.jumlah} unit</p>
                  )}
                </div>
              ))}
            </div>
            <span className="absolute left-1/2 top-full h-0 w-0 -translate-x-1/2 border-x-[6px] border-t-[6px] border-x-transparent border-t-slate-900" />
          </div>
        )}
      </div>
    );
  };

  return (
    <div id="katalog_barang_view" className="p-4 md:p-6 max-w-7xl mx-auto space-y-6 font-sans">

      {selectedBarangDetail ? (
        <div className="space-y-4">
          <button
            onClick={() => setSelectedBarangId(null)}
            className="flex items-center gap-1 text-xs font-medium text-[#334155] hover:underline cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            Kembali ke Semua Barang
          </button>

          {scheduleEditor}
          <div className="bg-white rounded-2xl border border-gray-200 shadow-soft overflow-hidden grid grid-cols-1 md:grid-cols-2 gap-6 p-6">
            {/* Left: Photo */}
            <div className="space-y-4">
              <div className="aspect-video md:aspect-[4/3] rounded-xl overflow-hidden bg-gray-100 relative border border-gray-200">
                <img
                  src={selectedBarangDetail.foto}
                  alt={selectedBarangDetail.nama}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                  onError={(e) => { e.currentTarget.src = 'https://placehold.co/600x400/f9fafb/6b7280?text=Tidak+Ada+Gambar'; }}
                />
                {isAdminPreview && (
                  <span className="absolute top-3 left-3 bg-[#334155] text-white text-xs font-medium px-2.5 py-1 rounded-full">
                    {selectedBarangDetail.kode}
                  </span>
                )}
                {isAdminPreview && (selectedBarangDetail.stok_tersedia > 0 ? (
                  <span className="absolute bottom-3 right-3 bg-green-50 text-green-700 text-xs font-medium px-3 py-1 rounded-full border border-green-200 flex items-center gap-1">
                    <CheckCircle className="w-3.5 h-3.5" />
                    Stok fisik tersedia {selectedBarangDetail.stok_tersedia} unit
                  </span>
                ) : (
                  <span className="absolute bottom-3 right-3 bg-red-50 text-red-600 text-xs font-medium px-3 py-1 rounded-full border border-red-200 flex items-center gap-1">
                    <XCircle className="w-3.5 h-3.5" />
                    Stok fisik tersedia 0 unit
                  </span>
                ))}
              </div>
              <div className="p-3 bg-gray-50 border border-gray-200 rounded-xl flex items-center gap-2.5">
                <MapPin className="text-gray-500 w-4 h-4 shrink-0" />
                <div>
                  <span className="text-[10px] font-medium text-gray-500 uppercase tracking-wide block">Lokasi Penyimpanan</span>
                  <span className="text-xs font-medium text-gray-700">{selectedBarangDetail.lokasi}</span>
                </div>
              </div>
            </div>

            {/* Right: Info */}
            <div className="flex flex-col justify-between space-y-4">
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-xs font-medium text-blue-600 capitalize">
                    {kategoriList.find(k => k.id === selectedBarangDetail.kategori_id)?.nama || 'Lain-lain'}
                  </span>
                </div>
                <h3 className="text-xl font-semibold text-gray-900 mt-2 leading-tight">
                  {selectedBarangDetail.nama}
                </h3>
                <p className="text-sm text-gray-500 mt-3 leading-relaxed">
                  {selectedBarangDetail.deskripsi}
                </p>
                {selectedBarangDetail.spesifikasi && (
                  <div className="mt-4">
                    <p className="text-xs font-medium text-gray-500 uppercase tracking-wide mb-1.5">Spesifikasi Detail:</p>
                    <div className="border border-gray-100 rounded-lg overflow-hidden text-xs">
                      {Object.entries(selectedBarangDetail.spesifikasi).map(([key, val], sIdx) => (
                        <div key={sIdx} className="flex border-b border-gray-100 last:border-b-0">
                          <span className="w-1/3 bg-gray-50 p-2 text-gray-500 font-medium border-r border-gray-100 text-[10px] uppercase tracking-wide">{key}</span>
                          <span className="w-2/3 p-2 font-medium text-gray-700">{val}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                {!isAdminPreview && renderScheduleStock(selectedBarangDetail)}
                <p className="text-sm text-gray-600">Total inventaris {selectedBarangDetail.stok_total} unit. Kalender menunjukkan stok terendah tiap hari.</p>
                {renderBookingCalendar(selectedBarangDetail.id)}
              </div>

              <div className="pt-4 border-t border-gray-100 flex gap-3">
                <button
                  onClick={() => setSelectedBarangId(null)}
                  className="px-5 border border-gray-200 bg-white hover:bg-gray-50 text-gray-700 text-sm font-medium py-2.5 rounded-lg cursor-pointer"
                >
                  Kembali
                </button>
                {!isAdminPreview && renderQuantityControls(selectedBarangDetail)}
              </div>
            </div>
          </div>
        </div>
      ) : (
        <>
          {/* Header + Search */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <h2 className="text-xl font-semibold text-gray-900 flex items-center gap-2">
                <Grid className="w-5 h-5 text-gray-500" />
                Katalog Inventaris
              </h2>
              <p className="text-sm text-gray-500 mt-0.5">
                SMA Negeri 1 Sentolo · Pilih Sarana dan Inventaris Siap Pakai
              </p>
            </div>
            <div className="relative w-full md:w-72">
              <span className="absolute inset-y-0 left-0 pl-3 flex items-center text-gray-500">
                <Search className="w-4 h-4" />
              </span>
              <input
                type="text"
                placeholder="Cari SKU atau nama barang..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-9 pr-3 py-2 bg-white text-sm text-gray-800 placeholder-gray-500 rounded-lg border border-gray-300 focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500"
              />
            </div>
          </div>

          {scheduleEditor}

          {/* Category Chips */}
          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            <button
              onClick={() => setSelectedKategori('semua')}
              className={`px-3.5 py-1.5 rounded-full text-xs font-medium shrink-0 transition-all border cursor-pointer ${selectedKategori === 'semua'
                ? 'bg-[#334155] text-white border-[#334155]'
                : 'bg-white border-gray-200 text-gray-600 hover:bg-gray-50'
                }`}
            >
              Semua Barang
            </button>
            {kategoriList.map((kat) => (
              <button
                key={kat.id}
                onClick={() => setSelectedKategori(kat.id)}
                className={`px-3.5 py-1.5 rounded-full text-xs font-medium shrink-0 transition-all border cursor-pointer ${selectedKategori === kat.id
                  ? 'bg-[#334155] text-white border-[#334155]'
                  : 'bg-white border-gray-200 text-gray-600 hover:bg-gray-50'
                  }`}
              >
                {kat.nama}
              </button>
            ))}
          </div>

          {/* Grid */}
          {filteredBarangList.length === 0 ? (
            <div className="bg-white border border-gray-200 rounded-xl p-10 text-center">
              <div className="w-10 h-10 bg-gray-100 rounded-full flex items-center justify-center mx-auto mb-3 text-gray-500">
                <Search className="w-5 h-5" />
              </div>
              <p className="font-semibold text-gray-900 text-sm">Tidak ada barang cocok</p>
              <p className="text-xs text-gray-500 mt-1">Coba sesuaikan kata pencarian atau pilih kategori lainnya.</p>
              <button
                onClick={() => { setSearchQuery(''); setSelectedKategori('semua'); }}
                className="mt-3 bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-medium py-1.5 px-3 rounded-lg border border-gray-200 transition cursor-pointer"
              >
                Atur Ulang Filter
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
              {filteredBarangList.map((barang) => {
                const isActive = barang.status === 'aktif';
                return (
                  <div
                    key={barang.id}
                    className="bg-white rounded-2xl border border-gray-200 shadow-soft hover:shadow-card hover:border-gray-300 transition-all flex flex-col justify-between overflow-hidden"
                  >
                    <div>
                      <div className="aspect-[4/3] bg-gray-100 relative group overflow-hidden border-b border-gray-100">
                        <img
                          src={barang.foto}
                          alt={barang.nama}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                          onError={(e) => { e.currentTarget.src = 'https://placehold.co/400x300/f9fafb/6b7280?text=Tidak+Ada+Gambar'; }}
                        />
                        {isAdminPreview && (
                          <span className="absolute top-2 left-2 bg-[#334155] text-white text-xs font-medium px-2 py-0.5 rounded-full">
                            {barang.kode}
                          </span>
                        )}
                        {isActive && isAdminPreview && (
                          <span className="absolute top-2 right-2 bg-green-50 text-green-700 text-xs font-medium px-2 py-0.5 rounded-full border border-green-200">
                            Stok fisik tersedia {barang.stok_tersedia} / {barang.stok_total} total
                          </span>
                        )}
                        {!isActive && (
                          <span className="absolute top-2 right-2 bg-red-50 text-red-600 text-xs font-medium px-2 py-0.5 rounded-full border border-red-200">
                            {barang.status === 'perawatan' ? 'Dalam perawatan' : barang.status === 'nonaktif' ? 'Nonaktif' : 'Stok kosong'}
                          </span>
                        )}
                      </div>
                      <div className="p-3.5 space-y-1.5">
                        <p className="text-xs text-blue-600 font-medium">
                          {kategoriList.find((k) => k.id === barang.kategori_id)?.nama || 'Lain-lain'}
                        </p>
                        <h4 className="text-sm font-semibold text-gray-900 line-clamp-1 leading-snug">
                          {barang.nama}
                        </h4>
                        <p className="text-xs text-gray-500 line-clamp-2 leading-relaxed">
                          {barang.deskripsi}
                        </p>
                        {!isAdminPreview && isActive && renderScheduleStock(barang)}
                        {!isAdminPreview && <p className="text-xs text-slate-600">Total inventaris {barang.stok_total} unit</p>}
                      </div>
                    </div>

                    <div className="px-3.5 pb-3.5 pt-2 flex flex-col gap-2 border-t border-gray-100">
                      <div className="flex justify-between items-center">
                        <button
                          onClick={() => setSelectedBarangId(barang.id)}
                          className="text-xs font-medium text-[#334155] hover:underline cursor-pointer"
                        >
                          Info & Jadwal →
                        </button>
                      </div>
                      {!isAdminPreview && renderQuantityControls(barang)}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* Conflict Dialog */}
      {conflictDialog && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-gray-900/50 animate-fade-in">
          <div ref={conflictDialogRef} role="dialog" aria-modal="true" aria-labelledby="cart-conflict-title" tabIndex={-1} className="bg-white rounded-xl p-6 w-full max-w-sm border border-gray-200 shadow-lg">
            <h3 id="cart-conflict-title" className="text-base font-semibold text-gray-900 mb-2">Barang Sudah Ada di Daftar</h3>
            <p className="text-sm text-gray-600 mb-5 leading-relaxed">
              Anda sudah menambahkan <span className="font-semibold text-gray-900">{conflictDialog.barang.nama} (×{conflictDialog.existingQty})</span>. Ingin menambahkan lagi atau mengubah jumlahnya?
            </p>
            <p className="mb-3 text-sm text-slate-700" role="status">{conflictLimit} unit tersedia pada jadwal ini.</p>
            <div className="flex flex-col gap-2">
              <button
                onClick={() => handleResolveConflict('add')}
                disabled={conflictDialog.existingQty + conflictDialog.qty > conflictLimit}
                className="w-full bg-[#334155] hover:bg-[#1E293B] text-white py-2.5 rounded-lg text-sm font-medium cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                + Tambah Lagi (Total ×{conflictDialog.existingQty + conflictDialog.qty})
              </button>
              <button
                onClick={() => handleResolveConflict('replace')}
                disabled={conflictDialog.qty > conflictLimit}
                className="w-full border border-gray-200 text-gray-700 py-2.5 rounded-lg text-sm font-medium hover:bg-gray-50 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Ubah Jumlah menjadi ×{conflictDialog.qty}
              </button>
              <button
                onClick={closeConflictDialog}
                className="w-full text-gray-500 py-2 rounded-lg text-xs font-medium hover:text-gray-700 cursor-pointer"
              >
                Batalkan
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
