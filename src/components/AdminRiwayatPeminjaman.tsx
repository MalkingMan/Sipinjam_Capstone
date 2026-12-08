import PickupProof from "./PickupProof";
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useMemo, useState } from 'react';
import { History, Search, FileSpreadsheet, X, User, CalendarDays, Boxes, ChevronRight } from 'lucide-react';
import { getBarang, getPeminjaman } from '../data/db';
import { Peminjaman } from '../types';
import { spreadsheetText } from '../csvSafety';
import { fmtTgl } from '../utils';
import { getLocalDateString } from '../dateAvailability';
import { useAccessibleDialog } from '../useAccessibleDialog';
import PickupCorrectionRecord from './PickupCorrectionRecord';
import { labelKondisiKembali } from '../returnConditions';
import { canUploadPickupProof } from '../../shared/loan-time.js';

const historyStatuses = ['menunggu_surat', 'menunggu_verifikasi', 'disetujui', 'dipinjam', 'selesai', 'terlambat', 'ditolak', 'dibatalkan', 'kedaluwarsa', 'tidak_diambil'] as const;
const proofStatuses = {
  '': '—',
  belum_diunggah: 'Belum diunggah',
  menunggu_konfirmasi: 'Menunggu konfirmasi pengambilan',
  menunggu_verifikasi: 'Menunggu pemeriksaan TU',
  perlu_perbaikan: 'Perlu perbaikan',
  terverifikasi: 'Terverifikasi dan diarsipkan',
};

function proofStatus(loan: Peminjaman): keyof typeof proofStatuses {
  const proofEligible = canUploadPickupProof(loan);
  if (!loan.bukti_pengambilan) return proofEligible ? 'belum_diunggah' : '';
  const status = loan.verifikasi_bukti?.status ?? 'menunggu_verifikasi';
  return proofEligible || status !== 'menunggu_verifikasi' ? status : 'menunggu_konfirmasi';
}

export default function AdminRiwayatPeminjaman() {
  const allLoans = getPeminjaman();
  const allBarang = getBarang();
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [proofFilter, setProofFilter] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const invalidRange = Boolean(fromDate && toDate && fromDate > toDate);
  const [selectedLoan, setSelectedLoan] = useState<Peminjaman | null>(null);
  const closeHistoryDialog = useCallback(() => setSelectedLoan(null), []);
  const historyDialogRef = useAccessibleDialog<HTMLDivElement>(Boolean(selectedLoan), closeHistoryDialog);

  const historyLoans = useMemo(() => {
    const normalizedSearch = searchTerm.trim().toLowerCase();

    return [...allLoans]
      .filter((loan) => {
        const status = loan.status === 'menunggu' ? 'menunggu_verifikasi' : loan.status;
        const date = loan.tgl_pengajuan.slice(0, 10);
        if (invalidRange || (statusFilter && status !== statusFilter) || (fromDate && date < fromDate) || (toDate && date > toDate)) return false;
        if (proofFilter && proofStatus(loan) !== proofFilter) return false;
        if (!normalizedSearch) return true;

        const itemSummary = loan.items
          .map((item) => {
            const barang = allBarang.find((b) => b.id === item.barang_id);
            return `${item.barang_nama || barang?.nama || 'Barang'} ${item.jumlah}`;
          })
          .join(' ')
          .toLowerCase();

        return [loan.kode, loan.peminjam_nama, loan.keperluan, loan.surat_nama_kegiatan, itemSummary]
          .some(value => value?.toLowerCase().includes(normalizedSearch));
      })
      .sort((a, b) => new Date(b.tgl_pengajuan).getTime() - new Date(a.tgl_pengajuan).getTime());
  }, [allLoans, allBarang, searchTerm, statusFilter, proofFilter, fromDate, toDate, invalidRange]);

  const getStatusLabel = (status: Peminjaman['status']) => {
    switch (status) {
      case 'menunggu_surat':
        return 'Menunggu Surat';
      case 'menunggu_verifikasi':
        return 'Menunggu Verifikasi';
      case 'menunggu':
        return 'Menunggu Verifikasi';
      case 'disetujui':
        return 'Disetujui';
      case 'dipinjam':
        return 'Dipinjam';
      case 'selesai':
        return 'Selesai';
      case 'terlambat':
        return 'Terlambat';
      case 'ditolak':
        return 'Ditolak';
      case 'dibatalkan':
        return 'Dibatalkan Peminjam';
      case 'kedaluwarsa':
        return 'Kedaluwarsa';
      case 'tidak_diambil':
        return 'Tidak Diambil';
      default:
        return status;
    }
  };

  const getStatusBadgeClass = (status: Peminjaman['status']) => {
    switch (status) {
      case 'menunggu_surat':
      case 'menunggu_verifikasi':
      case 'menunggu':
        return 'bg-amber-50 text-amber-700 border border-amber-100';
      case 'disetujui':
        return 'bg-green-50 text-green-700 border border-green-100';
      case 'dipinjam':
        return 'bg-blue-50 text-blue-700 border border-blue-100';
      case 'terlambat':
      case 'ditolak':
        return 'bg-red-50 text-red-700 border border-red-100';
      case 'dibatalkan':
        return 'bg-gray-100 text-gray-600 border border-gray-200';
      case 'selesai':
      default:
        return 'bg-gray-100 text-gray-600 border border-gray-200';
    }
  };

  const getKategoriLabel = (kategori: Peminjaman['kategori_kegiatan']) => {
    switch (kategori) {
      case 'osis':
        return 'OSIS';
      case 'ekskul':
        return 'Ekstrakurikuler';
      case 'kelas':
        return 'Kebutuhan Kelas';
      case 'pribadi':
        return 'Keluarga / Pribadi';
      default:
        return kategori;
    }
  };

  const getItemSummary = (loan: Peminjaman) =>
    loan.items
      .map((item) => {
        const barang = allBarang.find((b) => b.id === item.barang_id);
        return `${item.barang_nama || barang?.nama || 'Barang'} ×${item.jumlah}`;
      })
      .join(', ');

  const handleExportExcel = () => {
    const rows: (string | number)[][] = [
      [
        'No',
        'Kode Peminjaman',
        'Tanggal Pengajuan',
        'Nama Peminjam',
        'Kelas / Jabatan',
        'Barang & Alat yang Dipinjam',
        'Tanggal Mulai Pinjam',
        'Tanggal Kembali (Rencana)',
        'Tanggal Kembali (Aktual)',
        'Status',
      ],
      ...historyLoans.map((loan, index) => [
        index + 1,
        loan.kode,
        fmtTgl(loan.tgl_pengajuan),
        loan.peminjam_nama,
        loan.peminjam_kelas,
        getItemSummary(loan),
        fmtTgl(loan.tgl_mulai),
        fmtTgl(loan.tgl_kembali_rencana),
        fmtTgl(loan.tgl_kembali_aktual),
        getStatusLabel(loan.status),
      ]),
    ];

    const escapeCsvValue = (value: string | number) => {
      const stringValue = spreadsheetText(value);
      if (stringValue.includes(',') || stringValue.includes('"') || stringValue.includes('\n')) {
        return `"${stringValue.replace(/"/g, '""')}"`;
      }
      return stringValue;
    };

    const csvContent = rows.map((row) => row.map(escapeCsvValue).join(',')).join('\r\n');
    // BOM (﻿) agar Excel membaca UTF-8 dengan benar (teks Indonesia & simbol rapi)
    const blob = new Blob(['﻿' + csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `riwayat-peminjaman-${getLocalDateString()}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="sip-page space-y-5">
      <header>
        <h1 className="sip-title">Riwayat pinjam</h1>
        <p className="sip-muted mt-1">Cari transaksi peminjaman dan buka kembali detailnya.</p>
      </header>

      <div className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,1fr)_auto]">
        <label className="grid min-w-0 gap-1.5 text-sm font-semibold">
          Cari transaksi
          <span className="relative">
            <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[#526179]" />
            <input type="search" value={searchTerm} onChange={event => setSearchTerm(event.target.value)}
              placeholder="Cari peminjam, kode, atau kegiatan" className="min-h-11 w-full rounded-lg border border-[#D9DFE7] bg-white py-2 pl-9 pr-3 font-normal" />
          </span>
        </label>
          <div className="text-sm font-medium text-slate-700">
            <label htmlFor="history-status">Status</label>
            <select id="history-status" value={statusFilter} onChange={event => setStatusFilter(event.target.value)} className="mt-1 block min-h-11 w-full min-w-0 rounded-lg border border-[#D9DFE7] bg-white font-normal px-3">
              <option value="">Semua status</option>
              {historyStatuses.map(status => <option key={status} value={status}>{getStatusLabel(status)}</option>)}
            </select>
          </div>
          <label className="text-sm font-medium text-slate-700">Status bukti pengambilan
            <select value={proofFilter} onChange={event => setProofFilter(event.target.value)}
              className="mt-1 block min-h-11 w-full min-w-0 rounded-lg border border-[#D9DFE7] bg-white font-normal px-3">
              <option value="">Semua bukti</option>
              {Object.entries(proofStatuses).filter(([value]) => value).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
        <button type="button" onClick={handleExportExcel} disabled={!historyLoans.length} className="sip-button-secondary justify-self-start">
          <FileSpreadsheet aria-hidden="true" className="size-4 shrink-0" /> Ekspor CSV
        </button>
      </div>

      <div className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
          <label className="min-w-0 text-sm font-medium">Tanggal pengajuan dari
            <input type="date" value={fromDate} max={toDate || undefined} onChange={event => setFromDate(event.target.value)} className="mt-1 block min-h-11 w-full min-w-0 rounded-lg border border-[#D9DFE7] bg-white font-normal px-3" />
          </label>
          <label className="min-w-0 text-sm font-medium">Tanggal pengajuan sampai
            <input type="date" value={toDate} min={fromDate || undefined} onChange={event => setToDate(event.target.value)} className="mt-1 block min-h-11 w-full min-w-0 rounded-lg border border-[#D9DFE7] bg-white font-normal px-3" />
          </label>
          <button type="button" onClick={() => { setSearchTerm(''); setStatusFilter(''); setProofFilter(''); setFromDate(''); setToDate(''); }}
            className="sip-button-secondary justify-self-start">
            Reset filter
          </button>
        </div>
        {invalidRange && <p role="alert" className="mt-3 text-sm text-red-700">Tanggal akhir harus sama dengan atau setelah tanggal awal.</p>}

      <section className="sip-panel min-w-0 p-3.5 sm:p-5" aria-labelledby="history-list-title">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 px-1">
          <h2 id="history-list-title" className="text-xl font-semibold sm:text-2xl">Riwayat transaksi</h2>
          <p role="status" className="sip-muted text-sm">{historyLoans.length} dari {allLoans.length} pengajuan</p>
        </div>
        <div className="overflow-x-auto" role="region" aria-label="Tabel riwayat transaksi" tabIndex={0}>
          <table className="w-full min-w-[720px] text-sm">
            <thead className="bg-[#F0F3F8] text-xs text-[#526179]">
              <tr>
                <th scope="col" className="rounded-l-md px-3 py-2.5 text-left">Kegiatan dan peminjam</th>
                <th scope="col" className="px-3 py-2.5 text-left">Kode</th>
                <th scope="col" className="px-3 py-2.5 text-left">Tanggal kembali</th>
                <th scope="col" className="px-3 py-2.5 text-left">Status</th>
                <th scope="col" className="px-3 py-2.5 text-left">Bukti pengambilan</th>
                <th scope="col" className="rounded-r-md px-3 py-2.5 text-left">Tindakan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 bg-white">
              {historyLoans.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-3 py-8 text-center text-sm text-gray-500">
                    Tidak ada riwayat peminjaman yang cocok dengan pencarian.
                  </td>
                </tr>
              ) : (
                historyLoans.map((loan) => (
                  <tr key={loan.id}>
                    <th scope="row" className="px-3 py-3 text-left font-normal">
                      <p className="font-semibold">{loan.surat_nama_kegiatan || loan.keperluan}</p>
                      <p className="sip-muted text-xs">{loan.peminjam_nama} · {loan.peminjam_kelas}</p>
                      <p className="sip-muted text-xs">{getItemSummary(loan)}</p>
                    </th>
                    <td className="px-3 py-3">
                      <p className="font-medium">{loan.kode}</p>
                      <p className="sip-muted text-xs">Diajukan {fmtTgl(loan.tgl_pengajuan)}</p>
                    </td>
                    <td className="px-3 py-3">{fmtTgl(loan.tgl_kembali_aktual)}</td>
                    <td className="px-3 py-3">
                      <span className={`inline-block rounded-full px-2.5 py-1 text-xs font-medium ${getStatusBadgeClass(loan.status)}`}>
                        {getStatusLabel(loan.status)}
                      </span>
                    </td>
                    <td className="px-3 py-3 text-xs">{proofStatuses[proofStatus(loan)]}</td>
                    <td className="px-3 py-2">
                      <button type="button" onClick={() => setSelectedLoan(loan)} className="sip-button-link whitespace-nowrap !px-0">
                        Lihat detail <ChevronRight aria-hidden="true" className="size-4 shrink-0" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Detail Modal */}
      {selectedLoan && (
        <div
          className="fixed inset-0 bg-gray-900/50 flex items-center justify-center p-4 z-50"
          onClick={closeHistoryDialog}
        >
          <div
            ref={historyDialogRef} role="dialog" aria-modal="true" aria-labelledby="history-dialog-title" tabIndex={-1} className="sip-panel sip-proof-host flex max-h-[88dvh] w-full max-w-3xl flex-col overflow-hidden shadow-lg"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="px-5 py-4 border-b border-gray-100 flex justify-between items-center">
              <div className="flex items-center gap-2 text-[#334155]">
                <History className="w-4 h-4" />
                <span id="history-dialog-title" className="font-semibold text-sm text-gray-900">Detail Riwayat Peminjaman</span>
              </div>
              <button type="button" aria-label="Tutup detail riwayat" onClick={closeHistoryDialog} className="sip-button-secondary !px-3"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Content */}
            <div className="p-5 text-sm text-gray-700 space-y-4 overflow-y-auto">
              {/* Kode + Status */}
              <div className="flex justify-between items-center bg-gray-50 p-3 rounded-xl border border-gray-100">
                <div>
                  <span className="text-xs text-gray-500 font-medium block">Kode Transaksi</span>
                  <span className="font-semibold text-[#334155] text-base">{selectedLoan.kode}</span>
                </div>
                <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${getStatusBadgeClass(selectedLoan.status)}`}>
                  {getStatusLabel(selectedLoan.status)}
                </span>
              </div>

              {/* Peminjam */}
              <div className="border border-gray-100 rounded-xl p-3 space-y-1">
                <p className="font-medium text-gray-900 flex items-center gap-1.5">
                  <User className="w-4 h-4 text-gray-500" />
                  {selectedLoan.peminjam_nama}
                </p>
                <p className="text-xs text-gray-500">
                  {selectedLoan.peminjam_kelas} · {selectedLoan.peminjam_role.toUpperCase()}
                </p>
                <div className="flex flex-wrap gap-1.5 pt-1.5">
                  <span className="bg-gray-100 text-gray-600 border border-gray-200 text-[11px] font-medium px-2 py-0.5 rounded">
                    {selectedLoan.organisasi_nama || getKategoriLabel(selectedLoan.kategori_kegiatan)}
                  </span>
                </div>
                <p className="text-xs text-gray-600 mt-1.5 leading-snug">"{selectedLoan.keperluan}"</p>
              </div>

              {/* Items */}
              <div className="space-y-1.5">
                <span className="text-xs text-gray-500 font-medium uppercase tracking-wide flex items-center gap-1.5">
                  <Boxes className="w-3.5 h-3.5" /> Barang yang Dipinjam
                </span>
                {selectedLoan.items.map((it, idx) => {
                  const match = allBarang.find((b) => b.id === it.barang_id);
                  const kondisi = labelKondisiKembali(it);
                  return (
                    <div key={idx} className="flex justify-between items-center p-2.5 rounded-lg bg-gray-50 border border-gray-100">
                      <div>
                        <span className="font-medium text-gray-800 block">{it.barang_nama || match?.nama || 'Barang'}</span>
                        {kondisi && (
                          <span className="text-[11px] text-gray-500">Kondisi kembali: {kondisi}</span>
                        )}
                      </div>
                      <span className="font-semibold text-[#334155] shrink-0">×{it.jumlah} Unit</span>
                    </div>
                  );
                })}
              </div>

              {/* Dates */}
              <div className="grid grid-cols-2 gap-3">
                <div className="p-2.5 border border-gray-100 rounded-lg bg-gray-50">
                  <span className="text-[11px] text-gray-500 font-medium uppercase tracking-wide flex items-center gap-1">
                    <CalendarDays className="w-3 h-3" /> Pengajuan
                  </span>
                  <span className="font-semibold text-gray-800 block mt-0.5 text-sm">{fmtTgl(selectedLoan.tgl_pengajuan)}</span>
                </div>
                <div className="p-2.5 border border-gray-100 rounded-lg bg-gray-50">
                  <span className="text-[11px] text-gray-500 block font-medium uppercase tracking-wide">Mulai Pinjam</span>
                  <span className="font-semibold text-gray-800 block mt-0.5 text-sm">{fmtTgl(selectedLoan.tgl_mulai)}</span>
                </div>
                <div className="p-2.5 border border-gray-100 rounded-lg bg-gray-50">
                  <span className="text-[11px] text-gray-500 block font-medium uppercase tracking-wide">Rencana Kembali</span>
                  <span className="font-semibold text-gray-800 block mt-0.5 text-sm">{fmtTgl(selectedLoan.tgl_kembali_rencana)}</span>
                </div>
                <div className="p-2.5 border border-gray-100 rounded-lg bg-gray-50">
                  <span className="text-[11px] text-gray-500 block font-medium uppercase tracking-wide">Kembali Aktual</span>
                  <span className="font-semibold text-gray-800 block mt-0.5 text-sm">{fmtTgl(selectedLoan.tgl_kembali_aktual)}</span>
                  <span className="block text-xs text-gray-600 mt-1">Dicatat saat TU menerima barang, atau melalui koreksi kejadian sebenarnya.</span>
                </div>
              </div>

              <PickupProof loan={selectedLoan} reviewable />
              <PickupCorrectionRecord loan={selectedLoan} />
              {/* Notes */}
              {selectedLoan.catatan_peminjam && (
                <div className="p-3 bg-amber-50/40 rounded-lg border border-amber-100">
                  <span className="font-medium text-gray-500 block text-xs uppercase tracking-wide mb-1">Catatan Pemohon</span>
                  <p className="text-gray-600 text-sm leading-snug">{selectedLoan.catatan_peminjam}</p>
                </div>
              )}

              {selectedLoan.catatan_admin && (
                <div className="p-3 bg-gray-50 rounded-lg border border-gray-200">
                  <span className="font-medium text-[#334155] block text-xs uppercase tracking-wide mb-1">Catatan Tata Usaha</span>
                  <p className="text-gray-600 text-sm leading-snug">"{selectedLoan.catatan_admin}"</p>
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="p-4 bg-gray-50 border-t border-gray-100 flex justify-end gap-2">
              <button
                onClick={closeHistoryDialog}
                className="px-4 py-2 bg-white hover:bg-gray-100 border border-gray-200 text-gray-700 text-sm font-medium rounded-lg transition cursor-pointer"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
