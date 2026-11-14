/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useRef, useState } from 'react';
import { User, Peminjaman, Barang } from '../types';
import { getPeminjaman, getBarang, actOnLoan, LoanAction, hydrateFromBackend } from '../data/db';
import { fmtTgl } from '../utils';
import { getLocalDateString } from '../dateAvailability';
import ConfirmDialog from './ConfirmDialog';
import PickupCorrectionDialog from './PickupCorrectionDialog';
import PickupCorrectionRecord from './PickupCorrectionRecord';
import { useAccessibleDialog } from '../useAccessibleDialog';
import { Clock, Boxes, AlertTriangle, Database, Check, X, Info, User as UserIcon, MessageSquare, RefreshCw, ClipboardList } from 'lucide-react';

interface AdminDashboardProps {
  key?: any;
  currentUser: User;
  onRefresh: () => void;
}

type BottomTab = 'menunggu' | 'disetujui' | 'dipinjam' | 'selesai' | 'semua';

export default function AdminDashboard({ currentUser, onRefresh }: AdminDashboardProps) {
  const [selectedLoan, setSelectedLoan] = useState<Peminjaman | null>(null);
  const [activeListTab, setActiveListTab] = useState<BottomTab>('menunggu');
  const [pendingRole, setPendingRole] = useState<'siswa' | 'guru'>('guru');
  const [adminNote, setAdminNote] = useState('');
  const [returnConditions, setReturnConditions] = useState<Record<string, 'baik' | 'rusak_ringan' | 'rusak_berat' | 'hilang'>>({});
  const [returnNotes, setReturnNotes] = useState<Record<string, string>>({});
  const [isRejecting, setIsRejecting] = useState(false);
  const [isReturning, setIsReturning] = useState(false);
  const [detailLoan, setDetailLoan] = useState<Peminjaman | null>(null);
  const [correctionLoan, setCorrectionLoan] = useState<Peminjaman | null>(null);
  const closeCorrection = useCallback(() => setCorrectionLoan(null), []);
  const [confirmation, setConfirmation] = useState<{ type: 'approve' | 'deliver'; loanId: string } | null>(null);
  const busyRef = useRef(false);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const closeReturnDialog = useCallback(() => { if (!busyRef.current) setIsReturning(false); }, []);
  const closeDetailDialog = useCallback(() => setDetailLoan(null), []);
  const returnDialogRef = useAccessibleDialog<HTMLDivElement>(isReturning, closeReturnDialog);
  const detailDialogRef = useAccessibleDialog<HTMLDivElement>(Boolean(detailLoan), closeDetailDialog);

  const allLoans = getPeminjaman();
  const allBarang = getBarang();

  const pendingCount = allLoans.filter((l) => l.status === 'menunggu_surat' || l.status === 'menunggu_verifikasi' || l.status === 'menunggu').length;
  const activeCount = allLoans.filter((l) => l.status === 'dipinjam').length;
  const overdueCount = allLoans.filter((l) => l.status === 'terlambat').length;
  const approvedCount = allLoans.filter((l) => l.status === 'disetujui').length;
  const doneCount = allLoans.filter((l) => ['selesai', 'ditolak', 'dibatalkan', 'tidak_diambil'].includes(l.status)).length;
  const missedPickups = allLoans.filter(l => l.status === 'disetujui' && l.tgl_kembali_rencana < getLocalDateString());
  const totalItemCount = allBarang.length;

  const getFilteredLoans = () => {
    switch (activeListTab) {
      case 'menunggu':
        return allLoans
          .filter((l) => l.status === 'menunggu_surat' || l.status === 'menunggu_verifikasi' || l.status === 'menunggu')
          .filter((l) => l.peminjam_role === pendingRole)
          .sort((a, b) => {
            const priorityDifference = Number(b.peminjam_role === 'guru') - Number(a.peminjam_role === 'guru');
            return priorityDifference || new Date(a.tgl_pengajuan).getTime() - new Date(b.tgl_pengajuan).getTime();
          });
      case 'dipinjam':
        return allLoans.filter((l) => l.status === 'dipinjam' || l.status === 'terlambat' || l.status === 'disetujui');
      case 'selesai':
        return allLoans.filter((l) => ['selesai', 'ditolak', 'dibatalkan', 'tidak_diambil'].includes(l.status));
      default:
        return allLoans;
    }
  };

  const filteredLoans = getFilteredLoans();

  const performAction = async (loanId: string, action: LoanAction) => {
    if (busyRef.current) return;
    const loan = selectedLoan?.id === loanId ? selectedLoan : getPeminjaman().find(l => l.id === loanId);
    if (!loan) return;
    busyRef.current = true; setBusy(true); setActionError('');
    try {
      const items = action === 'return' ? loan.items.map(i => ({ ...i, kondisi_kembali: returnConditions[i.barang_id] || 'baik', catatan_kondisi: returnNotes[i.barang_id]?.trim() })) : undefined;
      const result = await actOnLoan(loan, action, adminNote.trim(), items);
      setSelectedLoan(action === 'confirm_letter' ? result.loan : null);
      setAdminNote(''); setIsRejecting(false); setConfirmation(null);
      if (action === 'return') { setIsReturning(false); setReturnConditions({}); setReturnNotes({}); }
      onRefresh();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Tindakan belum tersimpan.');
      await hydrateFromBackend();
      const latest = getPeminjaman().find(l => l.id === loanId);
      if (latest) setSelectedLoan(latest);
    } finally { busyRef.current = false; setBusy(false); }
  };
  const handleApprove = (id: string) => performAction(id, 'approve');
  const handleConfirmPhysicalLetter = (id: string) => performAction(id, 'confirm_letter');
  const handleReject = (id: string) => performAction(id, 'reject');
  const handleDeliverToPeminjam = (id: string) => performAction(id, 'deliver');

  const openReturnForm = (loan: Peminjaman) => {
    const init: Record<string, 'baik' | 'rusak_ringan' | 'rusak_berat' | 'hilang'> = {};
    loan.items.forEach((it) => { init[it.barang_id] = 'baik'; });
    setReturnConditions(init);
    setReturnNotes({});
    setIsReturning(true);
  };

  const condLabel = (c: string) => {
    switch (c) {
      case 'baik': return 'Baik';
      case 'rusak_ringan': return 'Rusak Ringan';
      case 'rusak_berat': return 'Rusak Berat';
      case 'hilang': return 'Hilang';
      default: return c;
    }
  };

  const getStatusLabel = (status: Peminjaman['status']) => {
    switch (status) {
      case 'menunggu_surat': return 'Menunggu Surat';
      case 'menunggu_verifikasi': return 'Menunggu Verifikasi';
      case 'menunggu': return 'Menunggu Verifikasi';
      case 'disetujui': return 'Disetujui';
      case 'dipinjam': return 'Dipinjam';
      case 'selesai': return 'Selesai';
      case 'terlambat': return 'Terlambat';
      case 'ditolak': return 'Ditolak';
      case 'dibatalkan': return 'Dibatalkan Peminjam';
      case 'tidak_diambil': return 'Tidak Diambil';
      default: return status;
    }
  };

  const getStatusBadgeClass = (status: Peminjaman['status']) => {
    switch (status) {
      case 'menunggu_surat':
      case 'menunggu_verifikasi':
      case 'menunggu': return 'bg-amber-50 text-amber-700 border border-amber-100';
      case 'disetujui': return 'bg-green-50 text-green-700 border border-green-100';
      case 'dipinjam': return 'bg-blue-50 text-blue-700 border border-blue-100';
      case 'terlambat':
      case 'ditolak': return 'bg-red-50 text-red-700 border border-red-100';
      case 'dibatalkan': return 'bg-gray-100 text-gray-600 border border-gray-200';
      case 'selesai':
      default: return 'bg-gray-100 text-gray-600 border border-gray-200';
    }
  };

  const getKategoriLabel = (kategori: Peminjaman['kategori_kegiatan']) => {
    switch (kategori) {
      case 'osis': return 'OSIS';
      case 'ekskul': return 'Ekstrakurikuler';
      case 'kelas': return 'Kebutuhan Kelas';
      case 'pribadi': return 'Keluarga / Pribadi';
      default: return kategori;
    }
  };

  const getKondisiBadge = (kondisi?: string) => {
    switch (kondisi) {
      case 'baik': return { label: 'Baik & Bersih', cls: 'bg-green-50 text-green-700 border border-green-100' };
      case 'rusak_ringan': return { label: 'Rusak Ringan', cls: 'bg-amber-50 text-amber-700 border border-amber-100' };
      case 'rusak_berat': return { label: 'Rusak Berat', cls: 'bg-red-50 text-red-700 border border-red-100' };
      case 'hilang': return { label: 'Hilang', cls: 'bg-red-100 text-red-800 border border-red-200' };
      default: return null;
    }
  };

  const handleReturnConfirm = (id: string) => performAction(id, 'return');

  return (
    <div id="admin_dashboard" className="p-4 md:p-6 max-w-7xl mx-auto space-y-6 font-sans">
      {busy && <p role="status">Menyimpan perubahan…</p>}
      {actionError && <p role="alert" className="rounded-lg bg-red-50 p-3 text-red-700">{actionError}</p>}

      {/* Title */}
      <div>
        <h2 className="text-xl font-semibold text-gray-900">Aktivitas Tata Usaha Sarpras</h2>
        <p className="text-sm text-gray-500 mt-0.5">Panel kendali administrator · SMA Negeri 1 Sentolo</p>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl border border-gray-200 shadow-soft p-4" style={{ borderTop: '2px solid #F59E0B' }}>
          <p className="text-xs font-medium text-gray-500 uppercase tracking-wide">Menunggu Approval</p>
          <div className="flex items-center justify-between mt-3">
            <span className={`text-3xl font-bold leading-none ${pendingCount > 0 ? 'text-[#B45309]' : 'text-gray-500'}`}>{pendingCount}</span>
            <span className={`p-2 rounded-lg ${pendingCount > 0 ? 'bg-amber-50 text-[#B45309]' : 'bg-gray-50 text-gray-500'}`}>
              <Clock className="w-4 h-4" />
            </span>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-gray-200 shadow-soft p-4" style={{ borderTop: '2px solid #334155' }}>
          <p className="text-xs font-medium text-gray-500 uppercase tracking-wide">Aktif Dipinjam</p>
          <div className="flex items-center justify-between mt-3">
            <span className={`text-3xl font-bold leading-none ${activeCount > 0 ? 'text-[#334155]' : 'text-gray-500'}`}>{activeCount}</span>
            <span className={`p-2 rounded-lg ${activeCount > 0 ? 'bg-blue-50 text-[#334155]' : 'bg-gray-50 text-gray-500'}`}>
              <Boxes className="w-4 h-4" />
            </span>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-gray-200 shadow-soft p-4" style={{ borderTop: `2px solid ${overdueCount > 0 ? '#B91C1C' : '#E5E7EB'}` }}>
          <p className="text-xs font-medium text-gray-500 uppercase tracking-wide">Terlambat Kembali</p>
          <div className="flex items-center justify-between mt-3">
            <span className={`text-3xl font-bold leading-none ${overdueCount > 0 ? 'text-[#B91C1C]' : 'text-gray-500'}`}>{overdueCount}</span>
            <span className={`p-2 rounded-lg ${overdueCount > 0 ? 'bg-red-50 text-[#B91C1C]' : 'bg-gray-50 text-gray-500'}`}>
              <AlertTriangle className="w-4 h-4" />
            </span>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-gray-200 shadow-soft p-4" style={{ borderTop: '2px solid #16A34A' }}>
          <p className="text-xs font-medium text-gray-500 uppercase tracking-wide">Total Ragam Barang</p>
          <div className="flex items-center justify-between mt-3">
            <span className={`text-3xl font-bold leading-none ${totalItemCount > 0 ? 'text-[#16A34A]' : 'text-gray-500'}`}>{totalItemCount}</span>
            <span className={`p-2 rounded-lg ${totalItemCount > 0 ? 'bg-green-50 text-[#16A34A]' : 'bg-gray-50 text-gray-500'}`}>
              <Database className="w-4 h-4" />
            </span>
          </div>
        </div>
      </div>

      {/* Main Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">

        {/* Left: Loans List */}
        <div className="lg:col-span-2 space-y-4">
          {missedPickups.length > 0 && <div role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 space-y-2"><p>{missedPickups.length} pengajuan disetujui sudah melewati jadwal. Periksa apakah barang sudah diambil.</p><button type="button" onClick={() => { setActiveListTab('dipinjam'); setSelectedLoan(missedPickups[0]); }} className="min-h-11 px-3 rounded-lg border border-amber-400 font-medium">Periksa Pengambilan</button></div>}

          {/* Tab bar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-2 rounded-2xl border border-gray-200 shadow-soft">
            <span className="text-xs font-medium text-gray-500 px-2">Transaksi:</span>
            <div className="flex gap-1 overflow-x-auto">
              <button
                onClick={() => { setActiveListTab('menunggu'); setSelectedLoan(null); }}
                className={`text-xs font-medium py-1.5 px-3 rounded-lg cursor-pointer transition-colors ${
                  activeListTab === 'menunggu' ? 'bg-[#334155] text-white' : 'text-gray-600 hover:bg-gray-100'
                }`}
              >
                Menunggu ({pendingCount})
              </button>
              <button
                onClick={() => { setActiveListTab('dipinjam'); setSelectedLoan(null); }}
                className={`text-xs font-medium py-1.5 px-3 rounded-lg cursor-pointer transition-colors ${
                  activeListTab === 'dipinjam' ? 'bg-[#334155] text-white' : 'text-gray-600 hover:bg-gray-100'
                }`}
              >
                Siap Diambil/Dipinjam/Terlambat ({approvedCount + activeCount + overdueCount})
              </button>
              <button
                onClick={() => { setActiveListTab('selesai'); setSelectedLoan(null); }}
                className={`text-xs font-medium py-1.5 px-3 rounded-lg cursor-pointer transition-colors ${
                  activeListTab === 'selesai' ? 'bg-[#334155] text-white' : 'text-gray-600 hover:bg-gray-100'
                }`}
              >
                Riwayat Akhir ({doneCount})
              </button>
            </div>
          </div>

          {activeListTab === 'menunggu' && (
            <div role="group" aria-label="Antrean pengajuan berdasarkan peran" className="flex flex-wrap gap-2">
              {(['guru', 'siswa'] as const).map(role => {
                const count = allLoans.filter(l => l.peminjam_role === role && ['menunggu_surat', 'menunggu_verifikasi', 'menunggu'].includes(l.status)).length;
                return <button key={role} type="button" aria-pressed={pendingRole === role} onClick={() => { setPendingRole(role); setSelectedLoan(null); }} className={`min-h-11 rounded-lg border px-4 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-700 ${pendingRole === role ? 'bg-slate-700 text-white border-slate-700' : 'bg-white text-slate-700 border-gray-200 hover:bg-gray-50'}`}>{role === 'guru' ? 'Menunggu Guru' : 'Menunggu Siswa'} ({count})</button>;
              })}
            </div>
          )}
          {/* List */}
          {filteredLoans.length === 0 ? (
            <div className="bg-white border border-gray-200 rounded-xl p-12 text-center">
              <div className="w-10 h-10 bg-gray-100 rounded-full flex items-center justify-center mx-auto mb-3 text-gray-500">
                <ClipboardList className="w-5 h-5" />
              </div>
              <p className="font-semibold text-gray-900 text-sm">Tidak ada transaksi</p>
              <p className="text-xs text-gray-500 mt-1">Daftar kosong untuk filter saat ini.</p>
            </div>
          ) : (
            <div className="bg-white rounded-2xl border border-gray-200 shadow-soft overflow-hidden">
              {filteredLoans.map((loan) => (
                <div
                  key={loan.id}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      setSelectedLoan(loan);
                      setIsRejecting(false);
                      setIsReturning(false);
                    }
                  }}
                  onClick={() => { setSelectedLoan(loan); setIsRejecting(false); setIsReturning(false); }}
                  className={`p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 cursor-pointer border-b border-gray-100 last:border-b-0 transition-colors ${
                    selectedLoan?.id === loan.id ? 'bg-blue-50/40' : 'hover:bg-gray-50'
                  }`}
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-xs text-gray-900">{loan.kode}</span>
                      <span className="text-xs text-gray-500">{fmtTgl(loan.tgl_pengajuan)}</span>
                      {loan.peminjam_role === 'guru' && <span className="rounded-full border border-violet-200 bg-violet-50 px-2 py-0.5 text-[10px] font-semibold text-violet-700">Prioritas Guru</span>}
                    </div>
                    <div>
                      <p className="text-xs font-medium text-gray-700 line-clamp-1">{loan.keperluan}</p>
                      <p className="text-xs text-gray-500">
                        {loan.peminjam_nama} · {loan.peminjam_kelas}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {loan.items.map((it, idx) => {
                        const itemData = allBarang.find(b => b.id === it.barang_id);
                        return (
                          <span key={idx} className="bg-gray-100 text-gray-600 border border-gray-200 text-xs px-1.5 py-0.5 rounded">
                            {it.barang_nama || itemData?.nama || 'Barang'} (×{it.jumlah})
                          </span>
                        );
                      })}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 sm:justify-end shrink-0" onClick={(e) => e.stopPropagation()}>
                    {(loan.status === 'menunggu' || loan.status === 'menunggu_verifikasi') ? (
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => { setSelectedLoan(loan); setIsRejecting(false); setIsReturning(false); }}
                          className="bg-white border border-gray-200 text-gray-700 font-medium text-xs px-3 py-1.5 rounded-lg transition-all cursor-pointer hover:bg-gray-50"
                        >
                          Detail
                        </button>
                        <button
                          onClick={() => setConfirmation({ type: 'approve', loanId: loan.id })}
                          className="bg-[#16A34A] hover:bg-[#15803D] text-white font-medium text-xs px-3 py-1.5 rounded-lg transition-all cursor-pointer"
                        >
                          Setujui
                        </button>
                      </div>
                    ) : (
                      <>
                        {loan.status === 'menunggu_surat' && (
                          <span className="bg-amber-50 text-amber-800 text-xs font-medium px-2.5 py-0.5 rounded-full">Menunggu Surat Fisik</span>
                        )}
                        {loan.status === 'disetujui' && (
                          <div className="flex items-center gap-2">
                            <span className="bg-green-50 text-green-700 text-xs font-medium px-2.5 py-0.5 rounded-full">Belum Diambil</span>
                            <button
                              onClick={(event) => { event.stopPropagation(); if (loan.tgl_kembali_rencana < getLocalDateString()) setCorrectionLoan(loan); else setConfirmation({ type: 'deliver', loanId: loan.id }); }}
                              className="bg-[#334155] hover:bg-[#1E293B] text-white font-medium text-xs px-3 py-1.5 rounded-lg transition-all cursor-pointer"
                            >
                              {loan.tgl_kembali_rencana < getLocalDateString() ? 'Koreksi Pengambilan' : 'Sudah Diambil'}
                            </button>
                          </div>
                        )}
                        {(loan.status === 'dipinjam' || loan.status === 'terlambat') && (
                          <div className="flex items-center gap-2">
                            {loan.status === 'dipinjam' ? (
                              <span className="bg-blue-50 text-blue-700 text-xs font-medium px-2.5 py-0.5 rounded-full">Dipinjam</span>
                            ) : (
                              <span className="bg-red-50 text-red-700 text-xs font-medium px-2.5 py-0.5 rounded-full">Terlambat</span>
                            )}
                            <button
                              onClick={() => { setSelectedLoan(loan); setIsRejecting(false); openReturnForm(loan); }}
                              className="bg-[#16A34A] hover:bg-[#15803D] text-white font-medium text-xs px-3 py-1.5 rounded-lg transition-all cursor-pointer"
                            >
                              Sudah Dikembalikan
                            </button>
                          </div>
                        )}
                        {loan.status === 'selesai' && (
                          <span className="bg-gray-100 text-gray-500 text-xs font-medium px-2.5 py-0.5 rounded-full">Kembali</span>
                        )}
                        {loan.status === 'ditolak' && (
                          <span className="bg-red-50 text-red-600 text-xs font-medium px-2.5 py-0.5 rounded-full">Ditolak</span>
                        )}
                        {loan.status === 'tidak_diambil' && <span className="bg-gray-100 text-gray-700 text-xs font-medium px-2.5 py-0.5 rounded-full">Tidak Diambil</span>}
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Right: Side Panel */}
        <div className="lg:col-span-1">
          {selectedLoan ? (
            <div className="bg-white rounded-2xl border border-gray-200 shadow-soft p-4 space-y-4 sticky top-20 animate-fade-in">

              {/* Panel Header */}
              <div className="flex justify-between items-start pb-3 border-b border-gray-100">
                <div>
                  <span className="text-xs font-medium text-gray-500 block">Administrasi Pengajuan</span>
                  <span className="font-semibold text-sm text-[#334155]">{selectedLoan.kode}</span>
                </div>
                <button
                  onClick={() => { setSelectedLoan(null); setIsRejecting(false); setIsReturning(false); }}
                  className="p-1.5 hover:bg-gray-100 rounded-lg text-gray-500 hover:text-gray-700 transition"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Content */}
              <div className="space-y-3 text-xs">
                <button
                  onClick={() => setDetailLoan(selectedLoan)}
                  className="w-full py-2 bg-slate-50 hover:bg-slate-100 border border-gray-200 text-[#334155] font-medium rounded-lg text-xs cursor-pointer flex items-center justify-center gap-1.5 transition"
                >
                  <ClipboardList className="w-3.5 h-3.5" />
                  Lihat Detail Lengkap
                </button>

                {/* User */}
                <div className="p-3 bg-gray-50 rounded-lg border border-gray-100 space-y-1">
                  <div className="flex items-center gap-1.5">
                    <UserIcon className="w-4 h-4 text-gray-500" />
                    <span className="font-medium text-gray-800">{selectedLoan.peminjam_nama}</span>
                  </div>
                  <p className="text-xs text-gray-500">{selectedLoan.peminjam_kelas} · {selectedLoan.peminjam_role.toUpperCase()}</p>
                  <p className="text-xs text-gray-600 mt-1 leading-snug">"{selectedLoan.keperluan}"</p>
                </div>

                {/* Dates */}
                <div className="flex justify-between items-center bg-gray-50 p-2.5 rounded-lg border border-gray-100">
                  <div>
                    <span className="text-[10px] text-gray-500 block font-medium uppercase">Mulai Pinjam</span>
                    <span className="font-semibold text-gray-700">{fmtTgl(selectedLoan.tgl_mulai)}</span>
                  </div>
                  <div className="text-right">
                    <span className="text-[10px] text-gray-500 block font-medium uppercase">Rencana Kembali</span>
                    <span className="font-semibold text-gray-700">{fmtTgl(selectedLoan.tgl_kembali_rencana)}</span>
                  </div>
                </div>

                {/* Note */}
                {selectedLoan.catatan_peminjam && (
                  <div className="p-2 border border-gray-100 rounded text-xs text-gray-600 bg-amber-50/40">
                    <span className="font-medium block text-gray-500 mb-0.5">Catatan Pemohon:</span>
                    {selectedLoan.catatan_peminjam}
                  </div>
                )}

                {/* Items */}
                <div>
                  <span className="text-xs text-gray-500 font-medium block uppercase tracking-wide mb-1.5">Barang & Kuantitas:</span>
                  <div className="space-y-1.5">
                    {selectedLoan.items.map((it, idx) => {
                      const matchBarang = allBarang.find(b => b.id === it.barang_id);
                      return (
                        <div key={idx} className="flex justify-between items-center p-2 rounded-lg bg-gray-50 border border-gray-100">
                          <span className="font-medium text-gray-700">{it.barang_nama || matchBarang?.nama || 'Barang'}</span>
                          <span className="font-semibold text-[#334155]">×{it.jumlah} unit</span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Surat fisik harus diterima sebelum pengajuan dapat diverifikasi. */}
                {selectedLoan.status === 'menunggu_surat' && (
                  <div className="pt-3 border-t border-gray-100 space-y-2">
                    <p className="text-xs text-amber-800 bg-amber-50 border border-amber-100 rounded-lg p-3">
                      Menunggu surat fisik dari peminjam. Setelah diterima, lanjutkan ke tahap verifikasi.
                    </p>
                    <button
                      onClick={() => handleConfirmPhysicalLetter(selectedLoan.id)}
                      className="w-full py-2 bg-[#334155] text-white font-medium rounded-lg hover:bg-[#1E293B] transition cursor-pointer text-xs"
                    >
                      Konfirmasi Surat Fisik Diterima
                    </button>
                  </div>
                )}

                {/* PENDING APPROVAL */}
                {(selectedLoan.status === 'menunggu' || selectedLoan.status === 'menunggu_verifikasi') && (
                  <div className="pt-3 border-t border-gray-100 space-y-3">
                    {isRejecting ? (
                      <div className="space-y-3">
                        <label htmlFor="admin-rejection-reason" className="block text-xs font-medium text-red-600">Alasan Penolakan (Wajib):</label>
                        <textarea
                          rows={2}
                          placeholder="Masukkan alasan mengapa peminjaman ditolak..."
                          value={adminNote}
                          onChange={(e) => setAdminNote(e.target.value)}
                          className="w-full p-2 border border-red-200 focus:outline-none focus:ring-1 focus:ring-red-400 rounded-lg text-xs text-gray-800"
                        />
                        <div className="flex gap-2">
                          <button
                            onClick={() => setIsRejecting(false)}
                            className="flex-1 py-1.5 border border-gray-200 bg-white hover:bg-gray-50 text-gray-700 font-medium rounded-lg text-xs cursor-pointer"
                          >
                            Batal
                          </button>
                          <button
                            onClick={() => handleReject(selectedLoan.id)}
                            disabled={!adminNote.trim()}
                            className="flex-1 py-1.5 bg-red-600 hover:bg-red-700 disabled:bg-red-300 text-white font-medium rounded-lg text-xs cursor-pointer disabled:cursor-not-allowed"
                          >
                            Konfirmasi Tolak
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <div className="space-y-1">
                          <label htmlFor="admin_note" className="block text-xs font-medium text-gray-500 uppercase tracking-wide">Catatan (Opsional):</label>
                          <input
                            id="admin_note"
                            type="text"
                            placeholder="Contoh: Ambil di gudang pukul 08:00 WIB"
                            value={adminNote}
                            onChange={(e) => setAdminNote(e.target.value)}
                            className="w-full py-1.5 px-3 bg-gray-50 border border-gray-200 rounded-lg text-xs focus:outline-none focus:ring-1 focus:ring-blue-400"
                          />
                        </div>
                        <div className="flex gap-2">
                          <button
                            onClick={() => setIsRejecting(true)}
                            className="flex-1 py-2 bg-white border border-red-200 text-red-600 font-medium rounded-lg hover:bg-red-50 transition-all cursor-pointer flex items-center justify-center gap-1 text-xs"
                          >
                            <X className="w-3.5 h-3.5" />
                            Tolak
                          </button>
                          <button
                            onClick={() => setConfirmation({ type: 'approve', loanId: selectedLoan.id })}
                            className="flex-1 py-2 bg-[#16A34A] text-white font-medium rounded-lg hover:bg-[#15803D] transition-all cursor-pointer flex items-center justify-center gap-1 text-xs"
                          >
                            <Check className="w-3.5 h-3.5" />
                            Setujui
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                )}

                {/* APPROVED → CONFIRM PICKUP */}
                {selectedLoan.status === 'disetujui' && (
                  <div className="pt-3 border-t border-gray-100 bg-green-50 p-3 rounded-lg border border-green-100 space-y-2 text-center text-xs">
                    <p className="font-medium text-green-700 flex items-center justify-center gap-1">
                      <Check className="w-3.5 h-3.5" />
                      Telah Disetujui TU
                    </p>
                    <p className="text-gray-600">{selectedLoan.tgl_kembali_rencana < getLocalDateString() ? 'Jadwal sudah berlalu. Catat kondisi pengambilan sebenarnya melalui koreksi.' : 'Siswa/Guru bersangkutan siap mengambil inventaris fisik.'}</p>
                    <button
                      onClick={() => selectedLoan.tgl_kembali_rencana < getLocalDateString() ? setCorrectionLoan(selectedLoan) : setConfirmation({ type: 'deliver', loanId: selectedLoan.id })}
                      className="w-full py-2 bg-[#334155] text-white font-medium rounded-lg hover:bg-[#1E293B] transition cursor-pointer mt-1 text-xs"
                    >
                      {selectedLoan.tgl_kembali_rencana < getLocalDateString() ? 'Koreksi Pengambilan' : 'Konfirmasi Barang Sudah Diambil'}
                    </button>
                  </div>
                )}

                {/* BORROWED → RETURN */}
                <PickupCorrectionRecord loan={selectedLoan} />
                {selectedLoan.status === 'tidak_diambil' && <p className="rounded-lg bg-gray-50 p-3 text-sm text-gray-700">Pengajuan ditutup karena barang tidak pernah diambil.</p>}
                {(selectedLoan.status === 'dipinjam' || selectedLoan.status === 'terlambat') && (
                  <div className="pt-3 border-t border-gray-100">
                    <button
                      onClick={() => openReturnForm(selectedLoan)}
                      className="w-full py-2.5 bg-[#16A34A] hover:bg-[#15803D] text-white font-medium rounded-lg cursor-pointer transition-all flex items-center justify-center gap-1.5 text-xs"
                    >
                      <RefreshCw className="w-4 h-4" />
                      Catat Pengembalian Barang
                    </button>
                  </div>
                )}

                {/* COMPLETED */}
                {selectedLoan.status === 'selesai' && (
                  <div className="p-3 bg-gray-50 border border-gray-200 rounded-lg text-xs space-y-1">
                    <span className="font-medium text-gray-500 block uppercase tracking-wide text-[10px]">Rincian Pengembalian:</span>
                    <p className="font-medium text-gray-700">{selectedLoan.catatan_admin}</p>
                    <p className="text-xs text-gray-500 mt-1">Tanggal Dikembalikan: {fmtTgl(selectedLoan.tgl_kembali_aktual)}</p>
                  </div>
                )}

                {/* REJECTED */}
                {selectedLoan.status === 'ditolak' && (
                  <div className="p-3 bg-red-50 border border-red-100 text-red-700 rounded-lg text-xs space-y-1">
                    <span className="font-medium block text-[10px] uppercase tracking-wide">Alasan Penolakan:</span>
                    <p className="font-medium text-gray-700">"{selectedLoan.catatan_admin}"</p>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="bg-white rounded-xl border border-dashed border-gray-200 p-8 text-center space-y-3">
              <div className="w-10 h-10 bg-gray-100 text-gray-500 rounded-full flex items-center justify-center mx-auto">
                <Info className="w-5 h-5" />
              </div>
              <p className="font-semibold text-gray-900 text-xs">Pilih transaksi dari daftar</p>
              <p className="text-xs text-gray-500 leading-normal">Gunakan side panel untuk menyetujui, menolak, atau mencatat serah terima barang.</p>
            </div>
          )}
        </div>
      </div>

      {correctionLoan && <PickupCorrectionDialog key={correctionLoan.id} loan={correctionLoan} onClose={closeCorrection} onSaved={(loan) => { setCorrectionLoan(null); setSelectedLoan(loan); setActiveListTab(loan.status === 'terlambat' ? 'dipinjam' : 'selesai'); onRefresh(); }} />}
      <ConfirmDialog
        error={actionError}
        isOpen={confirmation !== null}
        title={confirmation?.type === 'approve' ? 'Setujui peminjaman?' : 'Konfirmasi barang diambil?'}
        description={confirmation?.type === 'approve'
          ? 'Pengajuan yang telah diverifikasi akan berstatus disetujui dan siap diambil peminjam.'
          : 'Status transaksi akan berubah menjadi dipinjam setelah barang benar-benar diterima peminjam.'}
        confirmLabel={confirmation?.type === 'approve' ? 'Setujui' : 'Konfirmasi Diambil'}
        onCancel={() => setConfirmation(null)}
        onConfirm={async () => {
          if (confirmation?.type === 'approve') await handleApprove(confirmation.loanId);
          if (confirmation?.type === 'deliver') await handleDeliverToPeminjam(confirmation.loanId);
        }}
      />

      {/* Return Form Modal (pop-up) */}
      {isReturning && selectedLoan && (
        <div
          className="fixed inset-0 bg-gray-900/50 flex items-center justify-center p-4 z-50"
          onClick={closeReturnDialog}
        >
          <div
            ref={returnDialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="return-dialog-title"
            tabIndex={-1}
            className="bg-white rounded-2xl border border-gray-200 w-full max-w-md overflow-hidden flex flex-col shadow-lg animate-scale-up max-h-[90vh]"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="px-5 py-4 border-b border-gray-100 flex justify-between items-center">
              <div className="flex items-center gap-2 text-[#334155]">
                <RefreshCw className="w-4 h-4" />
                <span id="return-dialog-title" className="font-semibold text-sm text-gray-900">Catat Pengembalian Barang</span>
              </div>
              <button type="button" aria-label="Tutup dialog pengembalian" onClick={closeReturnDialog} className="p-1.5 hover:bg-gray-100 rounded-lg text-gray-500 hover:text-gray-700 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Content */}
            <div className="p-5 space-y-4 overflow-y-auto">
              {actionError && <p role="alert" className="text-red-700">{actionError}</p>}
              <div className="flex justify-between items-center bg-gray-50 p-3 rounded-xl border border-gray-100">
                <div>
                  <span className="text-xs text-gray-500 font-medium block">Kode Transaksi</span>
                  <span className="font-semibold text-[#334155] text-sm">{selectedLoan.kode}</span>
                </div>
                <span className="text-xs text-gray-500">{selectedLoan.peminjam_nama}</span>
              </div>

              <div className="space-y-2">
                <p className="block text-xs font-medium text-gray-500 uppercase tracking-wide">Kondisi Fisik per Barang</p>
                {selectedLoan.items.map((it) => {
                  const nama = it.barang_nama || allBarang.find((b) => b.id === it.barang_id)?.nama || 'Barang';
                  return (
                    <div key={it.barang_id} className="bg-gray-50 border border-gray-200 rounded-lg p-2.5 space-y-1.5">
                      <span className="block text-xs font-medium text-gray-700">{nama} <span className="text-gray-500">(×{it.jumlah})</span></span>
                      <select aria-label={"Kondisi " + nama} value={returnConditions[it.barang_id] || 'baik'}
                        onChange={(e) => setReturnConditions((prev) => ({ ...prev, [it.barang_id]: e.target.value as any }))}
                        className="w-full bg-white border border-gray-200 py-2 px-2 rounded-lg font-medium text-xs text-gray-800"
                      >
                        <option value="baik">Kondisi Baik & Bersih</option>
                        <option value="rusak_ringan">Rusak Ringan (Kembali ke Stok)</option>
                        <option value="rusak_berat">Rusak Berat (Ditarik dari Stok)</option>
                        <option value="hilang">Hilang (Ditarik dari Stok)</option>
                      </select>
                      <textarea aria-label={"Catatan kondisi " + nama} rows={2} placeholder="Catatan untuk barang ini (opsional)"
                        value={returnNotes[it.barang_id] || ''}
                        onChange={(e) => setReturnNotes((prev) => ({ ...prev, [it.barang_id]: e.target.value }))}
                        className="w-full p-2 border border-gray-200 rounded-lg text-xs bg-white text-gray-800"
                      />
                    </div>
                  );
                })}
              </div>

            </div>

            {/* Footer */}
            <div className="p-4 bg-gray-50 border-t border-gray-100 flex gap-2">
              <button
                onClick={closeReturnDialog}
                className="flex-1 py-2 border border-gray-200 bg-white text-gray-700 font-medium rounded-lg text-sm cursor-pointer hover:bg-gray-100 transition"
              >
                Batal
              </button>
              <button
                onClick={() => handleReturnConfirm(selectedLoan.id)}
                disabled={busy}
                className="flex-1 py-2 bg-[#16A34A] hover:bg-[#15803D] text-white font-medium rounded-lg text-sm cursor-pointer transition"
              >
                Konfirmasi Pengembalian
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Full Detail Modal (pop-up) */}
      {detailLoan && (
        <div
          className="fixed inset-0 bg-gray-900/50 flex items-center justify-center p-4 z-50"
          onClick={closeDetailDialog}
        >
          <div
            ref={detailDialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="loan-detail-dialog-title"
            tabIndex={-1}
            className="bg-white rounded-2xl border border-gray-200 w-full max-w-lg overflow-hidden flex flex-col shadow-lg animate-scale-up max-h-[90vh]"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="px-5 py-4 border-b border-gray-100 flex justify-between items-center">
              <div className="flex items-center gap-2 text-[#334155]">
                <ClipboardList className="w-4 h-4" />
                <span id="loan-detail-dialog-title" className="font-semibold text-sm text-gray-900">Detail Lengkap Peminjaman</span>
              </div>
              <button type="button" aria-label="Tutup detail peminjaman" onClick={closeDetailDialog} className="p-1.5 hover:bg-gray-100 rounded-lg text-gray-500 hover:text-gray-700 transition cursor-pointer"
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
                  <span className="font-semibold text-[#334155] text-base">{detailLoan.kode}</span>
                </div>
                <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${getStatusBadgeClass(detailLoan.status)}`}>
                  {getStatusLabel(detailLoan.status)}
                </span>
              </div>

              {/* Peminjam */}
              <div className="border border-gray-100 rounded-xl p-3 space-y-1">
                <p className="font-medium text-gray-900 flex items-center gap-1.5">
                  <UserIcon className="w-4 h-4 text-gray-500" />
                  {detailLoan.peminjam_nama}
                </p>
                <p className="text-xs text-gray-500">{detailLoan.peminjam_kelas} · {detailLoan.peminjam_role.toUpperCase()}</p>
                <div className="flex flex-wrap gap-1.5 pt-1.5">
                  <span className="bg-gray-100 text-gray-600 border border-gray-200 text-[11px] font-medium px-2 py-0.5 rounded">
                    {detailLoan.organisasi_nama || getKategoriLabel(detailLoan.kategori_kegiatan)}
                  </span>
                </div>
                <p className="text-xs text-gray-600 mt-1.5 leading-snug">"{detailLoan.keperluan}"</p>
              </div>

              {/* Dates */}
              <div className="grid grid-cols-2 gap-3">
                <div className="p-2.5 border border-gray-100 rounded-lg bg-gray-50">
                  <span className="text-[11px] text-gray-500 block font-medium uppercase tracking-wide">Tanggal Pengajuan</span>
                  <span className="font-semibold text-gray-800 block mt-0.5 text-sm">{fmtTgl(detailLoan.tgl_pengajuan)}</span>
                </div>
                <div className="p-2.5 border border-gray-100 rounded-lg bg-gray-50">
                  <span className="text-[11px] text-gray-500 block font-medium uppercase tracking-wide">Mulai Pinjam</span>
                  <span className="font-semibold text-gray-800 block mt-0.5 text-sm">{fmtTgl(detailLoan.tgl_mulai)}</span>
                </div>
                <div className="p-2.5 border border-gray-100 rounded-lg bg-gray-50">
                  <span className="text-[11px] text-gray-500 block font-medium uppercase tracking-wide">Rencana Kembali</span>
                  <span className="font-semibold text-gray-800 block mt-0.5 text-sm">{fmtTgl(detailLoan.tgl_kembali_rencana)}</span>
                </div>
                <div className="p-2.5 border border-gray-100 rounded-lg bg-gray-50">
                  <span className="text-[11px] text-gray-500 block font-medium uppercase tracking-wide">Kembali Aktual</span>
                  <span className="font-semibold text-gray-800 block mt-0.5 text-sm">{fmtTgl(detailLoan.tgl_kembali_aktual)}</span>
                  <span className="block text-xs text-gray-600 mt-1">Diisi otomatis saat TU mengonfirmasi penerimaan barang.</span>
                </div>
              </div>

              {/* Items + per-item return condition */}
              <div className="space-y-1.5">
                <span className="text-xs text-gray-500 font-medium uppercase tracking-wide flex items-center gap-1.5">
                  <Boxes className="w-3.5 h-3.5" /> Barang & Kondisi Pengembalian
                </span>
                {detailLoan.items.map((it, idx) => {
                  const match = allBarang.find((b) => b.id === it.barang_id);
                  const kondisi = getKondisiBadge(it.kondisi_kembali);
                  return (
                    <div key={idx} className="p-2.5 rounded-lg bg-gray-50 border border-gray-100 space-y-1.5">
                      <div className="flex justify-between items-center gap-2">
                        <span className="font-medium text-gray-800">{it.barang_nama || match?.nama || 'Barang'}</span>
                        <span className="font-semibold text-[#334155] shrink-0">×{it.jumlah} unit</span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] text-gray-500">Kondisi saat kembali</span>
                        {kondisi ? (
                          <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${kondisi.cls}`}>{kondisi.label}</span>
                        ) : (
                          <span className="text-[11px] text-gray-500 italic">Belum dikembalikan</span>
                        )}
                      </div>
                      {it.catatan_kondisi && (
                        <p className="text-[11px] text-gray-500 leading-snug border-t border-gray-100 pt-1">
                          Catatan: {it.catatan_kondisi}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Catatan Pemohon */}
              {detailLoan.catatan_peminjam && (
                <div className="p-3 bg-amber-50/40 rounded-lg border border-amber-100">
                  <span className="font-medium text-gray-500 block text-xs uppercase tracking-wide mb-1">Catatan Pemohon</span>
                  <p className="text-gray-600 text-sm leading-snug">{detailLoan.catatan_peminjam}</p>
                </div>
              )}

              <PickupCorrectionRecord loan={detailLoan} />
              {/* Rincian Pengembalian (selesai) */}
              {detailLoan.status === 'selesai' && (
                <div className="p-3 bg-green-50/50 rounded-lg border border-green-100 space-y-1">
                  <span className="font-medium text-green-700 text-xs uppercase tracking-wide flex items-center gap-1.5">
                    <RefreshCw className="w-3.5 h-3.5" /> Rincian Pengembalian
                  </span>
                  <p className="text-gray-700 text-sm leading-snug">{detailLoan.catatan_admin}</p>
                  <p className="text-xs text-gray-500 mt-1">Tanggal dikembalikan: {fmtTgl(detailLoan.tgl_kembali_aktual)}</p>
                </div>
              )}

              {/* Catatan Admin (non-selesai) */}
              {detailLoan.status !== 'selesai' && detailLoan.catatan_admin && (
                <div className="p-3 bg-gray-50 rounded-lg border border-gray-200">
                  <span className="font-medium text-[#334155] block text-xs uppercase tracking-wide mb-1">Catatan Tata Usaha</span>
                  <p className="text-gray-600 text-sm leading-snug">"{detailLoan.catatan_admin}"</p>
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="p-4 bg-gray-50 border-t border-gray-100 flex justify-end">
              <button
                onClick={closeDetailDialog}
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
