/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useState } from 'react';
import { Barang, DetailPeminjaman } from '../types';
import { getBarang, getKategori, getPeminjaman } from '../data/db';
import { Search, MapPin, Package, CalendarCheck, ArrowLeft, Plus, Minus, ChevronLeft, ChevronRight } from 'lucide-react';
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

function CatalogPhoto({ source, name }: { source: string; name: string }) {
  const [failedSource, setFailedSource] = useState<string>();
  return source && failedSource !== source ? (
    <img src={source} alt={name} loading="lazy" decoding="async" referrerPolicy="no-referrer"
      onError={() => setFailedSource(source)} className="h-full w-full object-cover" />
  ) : (
    <div className="flex h-full flex-col items-center justify-center gap-2 text-[var(--sip-muted)]">
      <Package size={26} aria-hidden="true" />
      <span className="text-xs">Foto belum tersedia</span>
    </div>
  );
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
    toast.className = 'fixed bottom-[calc(5rem+env(safe-area-inset-bottom))] left-1/2 w-max max-w-[calc(100%-2rem)] -translate-x-1/2 rounded-[7px] bg-[var(--sip-navy)] px-4 py-3 text-sm font-medium text-white shadow-lg z-[71] md:bottom-6';
    toast.setAttribute('role', 'status');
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
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center bg-[var(--sip-paper)] border border-[var(--sip-border)] rounded-[7px]">
          <button type="button" aria-label={`Kurangi jumlah ${barang.nama}`} onClick={() => chooseQty(qty - 1)}
            disabled={qty <= 1} className="w-11 h-11 grid place-items-center rounded-[6px] text-[var(--sip-navy)] hover:bg-[var(--sip-tint)] disabled:opacity-50">
            <Minus className="h-3.5 w-3.5" />
          </button>
          <span className="text-sm w-6 text-center">{qty}</span>
          <button type="button" aria-label={`Tambah jumlah ${barang.nama}`} onClick={() => chooseQty(qty + 1)}
            disabled={qty >= max} className="w-11 h-11 grid place-items-center rounded-[6px] text-[var(--sip-navy)] hover:bg-[var(--sip-tint)] disabled:opacity-50">
            <Plus className="h-3.5 w-3.5" />
          </button>
        </div>
        <button type="button" onClick={() => handleAddSubmit(barang, qty)} disabled={!qty}
          className="sip-button" aria-label={`Tambah ${barang.nama} ke daftar pinjam`}>
          Tambah
        </button>
      </div>
    );
  };

  const renderScheduleStock = (barang: Barang) => {
    const available = stockForSchedule(barang);
    if (barang.status !== 'aktif') {
      return <p className="w-fit rounded bg-red-50 px-2 py-1 text-xs font-semibold text-red-800">{barang.status === 'perawatan' ? 'Dalam perawatan' : barang.status === 'nonaktif' ? 'Nonaktif' : 'Stok kosong'}</p>;
    }

    return (
      <p className={`w-fit rounded px-2 py-1 text-xs font-semibold ${available === null ? 'sip-muted bg-brand-50' : available > 0 ? 'bg-green-50 text-green-800' : 'bg-amber-50 text-amber-900'}`}>
        {available === null ? 'Pilih jadwal untuk cek stok' : available > 0 ? `${available} unit tersedia` : 'Stok habis untuk jadwal ini'}
      </p>
    );
  };

  const scheduleEditor = !isAdminPreview && (
    <section aria-labelledby="catalog-schedule" className="sip-panel space-y-3 p-4 sm:p-5">
      <div className="flex items-center gap-2 text-[var(--sip-navy)]">
        <CalendarCheck className="h-5 w-5 shrink-0" aria-hidden="true" />
        <h2 id="catalog-schedule" className="font-semibold">Jadwal pengambilan dan pengembalian</h2>
      </div>
      <LoanScheduleFields schedule={schedule} onChange={onScheduleChange} />
      <p role="status" className={scheduleIssue ? 'text-sm text-amber-900' : 'sip-muted text-sm'}>
        {scheduleIssue || 'Pilih tanggal dan jam layanan TU. Stok dihitung dari pengambilan sampai pengembalian.'}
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
      <div className="rounded-[10px] border border-[var(--sip-border)] bg-[var(--sip-paper)] p-3 sm:p-4">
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
    <div id="katalog_barang_view" className="sip-page space-y-5 sm:space-y-6">
      {selectedBarangDetail ? (
        <>
          <header>
            <button type="button" onClick={() => setSelectedBarangId(null)} className="sip-button-link mb-2">
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Kembali ke katalog
            </button>
            <h1 className="sip-title break-words">{selectedBarangDetail.nama}</h1>
            <p className="sip-muted mt-2 text-sm">
              {selectedBarangDetail.kode} · {kategoriList.find(k => k.id === selectedBarangDetail.kategori_id)?.nama || 'Lain-lain'}
            </p>
          </header>
          {scheduleEditor}
          <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            <section aria-labelledby="item-details" className="sip-panel min-w-0 space-y-4 p-4 sm:p-5">
              <h2 id="item-details" className="text-lg font-semibold text-[var(--sip-navy)]">Informasi barang</h2>
              {selectedBarangDetail.foto && (
                <div key={selectedBarangDetail.foto} className="aspect-video overflow-hidden rounded-[7px] border border-[var(--sip-border)] bg-[var(--sip-paper)]">
                  <img
                    src={selectedBarangDetail.foto}
                    alt={selectedBarangDetail.nama}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-contain"
                    onError={(event) => { event.currentTarget.parentElement?.setAttribute('hidden', ''); }}
                  />
                </div>
              )}
              {selectedBarangDetail.deskripsi && <p className="sip-muted break-words text-sm">{selectedBarangDetail.deskripsi}</p>}
              {selectedBarangDetail.lokasi && (
                <p className="flex items-start gap-2 text-sm">
                  <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[var(--sip-blue)]" aria-hidden="true" />
                  <span className="break-words"><strong>Lokasi penyimpanan</strong><br />{selectedBarangDetail.lokasi}</span>
                </p>
              )}
              {selectedBarangDetail.spesifikasi && Object.keys(selectedBarangDetail.spesifikasi).length > 0 && (
                <div>
                  <h3 className="mb-2 text-sm font-semibold text-[var(--sip-navy)]">Spesifikasi</h3>
                  <dl className="divide-y divide-[var(--sip-border)] overflow-hidden rounded-[7px] border border-[var(--sip-border)] text-sm">
                    {Object.entries(selectedBarangDetail.spesifikasi).map(([key, value]) => (
                      <div key={key} className="grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
                        <dt className="sip-muted break-words bg-[var(--sip-paper)] p-2">{key}</dt>
                        <dd className="break-words p-2">{value}</dd>
                      </div>
                    ))}
                  </dl>
                </div>
              )}
            </section>
            <section aria-labelledby="item-stock" className="sip-panel min-w-0 space-y-4 p-4 sm:p-5">
              <h2 id="item-stock" className="text-lg font-semibold text-[var(--sip-navy)]">Stok dan jadwal</h2>
              {isAdminPreview
                ? <p className="text-sm font-semibold">Stok fisik tersedia {selectedBarangDetail.stok_tersedia} unit</p>
                : renderScheduleStock(selectedBarangDetail)}
              <p className="sip-muted text-sm">Total inventaris {selectedBarangDetail.stok_total} unit. Kalender menunjukkan stok terendah tiap hari.</p>
              {!isAdminPreview && renderQuantityControls(selectedBarangDetail)}
              {renderBookingCalendar(selectedBarangDetail.id)}
            </section>
          </div>
        </>
      ) : (
        <>
          <header>
            <h1 className="sip-title">Katalog barang</h1>
            <p className="sip-muted mt-2 text-sm sm:text-base">Pilih jadwal untuk melihat stok, lalu tambahkan barang yang kamu perlukan.</p>
          </header>

          {scheduleEditor}

          <div className="grid gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <div>
              <label htmlFor="catalog-search" className="mb-1.5 block text-sm font-semibold">Cari barang</label>
              <div className="relative">
                <Search className="pointer-events-none absolute top-3.5 left-3 h-4 w-4 text-[var(--sip-muted)]" aria-hidden="true" />
                <input
                  id="catalog-search"
                  type="search"
                  placeholder="Cari nama atau kode barang"
                  value={searchQuery}
                  onChange={event => setSearchQuery(event.target.value)}
                  className="min-h-11 w-full rounded-[7px] border border-[var(--sip-border)] bg-white py-2 pr-3 pl-9 text-sm"
                />
              </div>
            </div>
            <div>
              <label htmlFor="catalog-category" className="mb-1.5 block text-sm font-semibold">Kategori</label>
              <select id="catalog-category" value={selectedKategori} onChange={event => setSelectedKategori(event.target.value)} className="min-h-11 w-full rounded-[7px] border border-[var(--sip-border)] bg-white px-3 text-sm">
                <option value="semua">Semua kategori</option>
                {kategoriList.map(kategori => <option key={kategori.id} value={kategori.id}>{kategori.nama}</option>)}
              </select>
            </div>
          </div>

          <section aria-labelledby="catalog-items">
            <h2 id="catalog-items" className="mb-3 text-lg font-semibold text-[var(--sip-navy)]">Daftar barang</h2>
            {filteredBarangList.length === 0 ? (
              <div className="sip-panel space-y-2 p-6 text-center">
                <Search className="mx-auto h-6 w-6 text-[var(--sip-muted)]" aria-hidden="true" />
                <p className="font-semibold">Tidak ada barang yang cocok</p>
                <p className="sip-muted text-sm">Coba kata pencarian atau kategori lain.</p>
                <button type="button" onClick={() => { setSearchQuery(''); setSelectedKategori('semua'); }} className="sip-button-secondary mt-2">Atur ulang filter</button>
              </div>
            ) : (
              <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {filteredBarangList.map(barang => (
                  <li key={barang.id} className="sip-panel flex min-w-0 flex-col">
                    <div className="relative aspect-video overflow-hidden rounded-t-[9px] bg-brand-50 sm:aspect-[4/3]">
                      <CatalogPhoto source={barang.foto} name={barang.nama} />
                      <span className="absolute top-2.5 left-2.5 max-w-[calc(100%-1.25rem)] break-words rounded bg-brand-700 px-2 py-1 text-xs font-semibold text-white">{barang.kode}</span>
                    </div>
                    <div className="flex flex-1 flex-col gap-1.5 p-3.5">
                      <p className="text-xs font-semibold text-brand-600">{kategoriList.find(k => k.id === barang.kategori_id)?.nama || 'Lain-lain'}</p>
                      <h3 className="break-words font-semibold leading-snug">{barang.nama}</h3>
                      {barang.deskripsi && <p className="sip-muted line-clamp-2 break-words text-sm">{barang.deskripsi}</p>}
                      <div className="mt-auto space-y-1 pt-2">
                        {isAdminPreview && barang.status === 'aktif'
                          ? <p className="text-sm font-medium text-green-800">Stok fisik {barang.stok_tersedia} / {barang.stok_total} unit</p>
                          : renderScheduleStock(barang)}
                        {!isAdminPreview && <p className="sip-muted text-xs">Total inventaris {barang.stok_total} unit</p>}
                      </div>
                    </div>
                    <div className="border-t border-[var(--sip-border)] px-3.5 pt-1 pb-3">
                      <button type="button" className="sip-button-link !px-0" aria-label={`Info & jadwal ${barang.nama}`} onClick={() => setSelectedBarangId(barang.id)}>Info &amp; Jadwal <span aria-hidden="true">→</span></button>
                      {!isAdminPreview && renderQuantityControls(barang)}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}

      {/* Conflict Dialog */}
      {conflictDialog && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-[var(--sip-ink)]/55">
          <div ref={conflictDialogRef} role="dialog" aria-modal="true" aria-labelledby="cart-conflict-title" tabIndex={-1} className="sip-panel w-full max-w-sm p-5 shadow-lg">
            <h3 id="cart-conflict-title" className="mb-2 text-lg font-semibold text-[var(--sip-navy)]">Barang Sudah Ada di Daftar</h3>
            <p className="text-sm text-gray-600 mb-5 leading-relaxed">
              Anda sudah menambahkan <span className="font-semibold text-gray-900">{conflictDialog.barang.nama} (×{conflictDialog.existingQty})</span>. Ingin menambahkan lagi atau mengubah jumlahnya?
            </p>
            <p className="mb-3 text-sm text-slate-700" role="status">{conflictLimit} unit tersedia pada jadwal ini.</p>
            <div className="flex flex-col gap-2">
              <button
                onClick={() => handleResolveConflict('add')}
                disabled={conflictDialog.existingQty + conflictDialog.qty > conflictLimit}
                className="sip-button w-full"
              >
                + Tambah Lagi (Total ×{conflictDialog.existingQty + conflictDialog.qty})
              </button>
              <button
                onClick={() => handleResolveConflict('replace')}
                disabled={conflictDialog.qty > conflictLimit}
                className="sip-button-secondary w-full"
              >
                Ubah Jumlah menjadi ×{conflictDialog.qty}
              </button>
              <button
                onClick={closeConflictDialog}
                className="sip-button-link w-full"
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
