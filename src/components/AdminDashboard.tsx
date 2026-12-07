import PickupProof from "./PickupProof";
import LoanNextStep, { pickupLabel } from './LoanNextStep';
import StockAdjustmentForm from './StockAdjustmentForm';
import { loanDays, loanDeadlines, schoolClock, serviceHours, serviceIssue } from '../../shared/loan-time.js';
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useRef, useState } from 'react';
import { User, Peminjaman, Barang } from '../types';
import { getPeminjaman, getBarang, getServiceCalendar, actOnLoan, extendLoan, LoanAction, hydrateFromBackend } from '../data/db';
import { fmtTgl } from '../utils';
import ConfirmDialog from './ConfirmDialog';
import PickupCorrectionDialog from './PickupCorrectionDialog';
import PickupCorrectionRecord from './PickupCorrectionRecord';
import ReturnConditionFields from './ReturnConditionFields';
import { jumlahPengembalian, labelKondisiKembali, type JumlahKerusakan } from '../returnConditions';
import { useAccessibleDialog } from '../useAccessibleDialog';
import { Clock, Boxes, AlertTriangle, Database, Check, X, Info, User as UserIcon, MessageSquare, RefreshCw, ClipboardList } from 'lucide-react';

interface AdminDashboardProps {
  key?: any;
  currentUser: User;
  onRefresh: () => void;
}

type BottomTab = 'menunggu' | 'disetujui' | 'dipinjam' | 'selesai' | 'semua';
const pendingRoleLabels = { semua: 'Semua Pengajuan Menunggu', guru: 'Menunggu Guru', siswa: 'Menunggu Siswa' };
type PendingRoleFilter = keyof typeof pendingRoleLabels;

export default function AdminDashboard({ currentUser, onRefresh }: AdminDashboardProps) {
  const [selection, setSelectedLoan] = useState<Peminjaman | null>(null);
  const selectedLoan = selection && (getPeminjaman().find(loan => loan.id === selection.id && loan.version === selection.version) || selection);
  const [activeListTab, setActiveListTab] = useState<BottomTab>('menunggu');
  const [pendingRole, setPendingRole] = useState<PendingRoleFilter>('semua');
  const [note, setNote] = useState({ id: '', value: '' });
  const adminNote = selectedLoan?.id === note.id ? note.value : '';
  const setAdminNote = (value: string) => setNote({ id: selectedLoan?.id || '', value });
  const [proof, setProof] = useState({ id: '', version: undefined as number | undefined, value: '' });
  const approvalProof = selectedLoan && selectedLoan.id === proof.id && selectedLoan.version === proof.version ? proof.value : '';
  const extension = selectedLoan?.alur_harian?.perpanjangan?.at(-1);
  const extensionQueue = getPeminjaman().filter(l => l.status === 'dipinjam' && l.alur_harian?.perpanjangan?.at(-1)?.status === 'menunggu');
  const [returnConditions, setReturnConditions] = useState<Record<string, JumlahKerusakan>>({});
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
  const clock = schoolClock();
  const calendar = getServiceCalendar();
  const selectedPickup = selectedLoan ? loanDeadlines(selectedLoan, clock, calendar) : null;
  const stockBlocked = selectedLoan?.penyesuaian_stok?.status === 'perlu_penyesuaian' && !selectedPickup?.pickupClosed;
  const selectedServiceDate = selectedLoan && clock.date < selectedLoan.tgl_mulai ? selectedLoan.tgl_mulai : clock.date;
  const selectedService = serviceHours(calendar, selectedServiceDate);
  const extensionIssue = extension && selectedLoan
    ? serviceIssue(calendar, extension.tanggal_baru, extension.jam_baru || selectedLoan.jam_kembali || selectedLoan.surat_waktu_selesai || '15:30', 'return')
    : null;

  const pendingLoans = allLoans.filter(l => ['menunggu_surat', 'menunggu_verifikasi', 'menunggu'].includes(l.status));
  const pendingCount = pendingLoans.length;
  const activeCount = allLoans.filter((l) => l.status === 'dipinjam').length;
  const overdueCount = allLoans.filter((l) => l.status === 'terlambat').length;
  const approvedCount = allLoans.filter((l) => l.status === 'disetujui').length;
  const doneCount = allLoans.filter((l) => ['selesai', 'ditolak', 'dibatalkan', 'tidak_diambil', 'kedaluwarsa'].includes(l.status)).length;
  const missedPickups = allLoans.filter(l => l.pengambilan_perlu_diperiksa);
  const totalItemCount = allBarang.length;

  const getFilteredLoans = () => {
    switch (activeListTab) {
      case 'menunggu':
        return pendingLoans
          .filter(l => pendingRole === 'semua' || l.peminjam_role === pendingRole)
          .sort((a, b) => {
            const priorityDifference = Number(b.peminjam_role === 'guru') - Number(a.peminjam_role === 'guru');
            return priorityDifference || new Date(a.tgl_pengajuan).getTime() - new Date(b.tgl_pengajuan).getTime();
          });
      case 'dipinjam':
        return allLoans.filter((l) => l.status === 'dipinjam' || l.status === 'terlambat' || l.status === 'disetujui');
      case 'selesai':
        return allLoans.filter((l) => ['selesai', 'ditolak', 'dibatalkan', 'tidak_diambil', 'kedaluwarsa'].includes(l.status));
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
      const items = action === 'return' ? loan.items.map(item => ({
        barang_id: item.barang_id,
        jumlah: item.jumlah,
        jumlah_kondisi_kembali: jumlahPengembalian(item.jumlah, returnConditions[item.barang_id]),
        catatan_kondisi: returnNotes[item.barang_id]?.trim(),
      })) : undefined;
      if (items?.some(item => !item.jumlah_kondisi_kembali)) {
        setActionError('Periksa kembali jumlah barang untuk setiap kondisi.');
        return;
      }
      const result = await actOnLoan(loan, action, adminNote.trim(), items, action === 'approve' ? approvalProof : undefined);
      setSelectedLoan(action === 'confirm_letter' || action === 'deliver' ? result.loan : null);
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
  async function decideExtension(action: 'approve' | 'reject') {
    if (!selectedLoan || busyRef.current) return;
    busyRef.current = true; setBusy(true); setActionError('');
    try {
      const result = await extendLoan(selectedLoan, action, { note: adminNote.trim(), verifikasi_pembina: approvalProof });
      setSelectedLoan(result.loan); setAdminNote(''); onRefresh();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Keputusan belum tersimpan.');
      await hydrateFromBackend();
      setSelectedLoan(getPeminjaman().find(l => l.id === selectedLoan.id) || selectedLoan);
    } finally { busyRef.current = false; setBusy(false); }
  }

  const handleApprove = (id: string) => performAction(id, 'approve');
  const handleConfirmPhysicalLetter = (id: string) => performAction(id, 'confirm_letter');
  const handleReject = (id: string) => performAction(id, 'reject');
  const handleDeliverToPeminjam = (id: string) => performAction(id, 'deliver');

  const openReturnForm = () => {
    setActionError('');
    setReturnConditions({});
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
      case 'kedaluwarsa': return 'Kedaluwarsa';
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
          {extensionQueue.length > 0 && <div className="rounded-xl border border-slate-200 bg-white p-4 text-sm space-y-2">
            <p>{extensionQueue.length} permintaan perpanjangan menunggu keputusan.</p>
            <button type="button" onClick={() => { setActiveListTab('dipinjam'); setAdminNote(''); setSelectedLoan(extensionQueue[0]); }} className="min-h-11 rounded-lg border px-3">Periksa Perpanjangan</button>
          </div>}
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
              {(Object.keys(pendingRoleLabels) as PendingRoleFilter[]).map(role => {
                const count = role === 'semua' ? pendingCount : pendingLoans.filter(l => l.peminjam_role === role).length;
                return <button key={role} type="button" aria-pressed={pendingRole === role} onClick={() => { setPendingRole(role); setSelectedLoan(null); }} className={`min-h-11 rounded-lg border px-4 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-700 ${pendingRole === role ? 'bg-slate-700 text-white border-slate-700' : 'bg-white text-slate-700 border-gray-200 hover:bg-gray-50'}`}>{pendingRoleLabels[role]} ({count})</button>;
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
                            {loan.penyesuaian_stok?.status === 'perlu_penyesuaian' && !loan.pengambilan_perlu_diperiksa ? (
                              <button type="button" className="min-h-11 rounded-lg bg-amber-50 px-3 text-xs font-medium text-amber-950 hover:bg-amber-100"
                                onClick={event => { event.stopPropagation(); setActionError(''); setSelectedLoan(loan); }}>
                                Perlu penyesuaian stok
                              </button>
                            ) : loan.pengambilan_perlu_diperiksa || loanDeadlines(loan, clock, calendar).pickupOpen ? (
                              <button
                                type="button"
                                onClick={(event) => { event.stopPropagation(); setActionError(''); setSelectedLoan(loan); if (loan.pengambilan_perlu_diperiksa) setCorrectionLoan(loan); else setConfirmation({ type: 'deliver', loanId: loan.id }); }}
                                className="min-h-11 rounded-lg bg-slate-700 px-3 text-xs font-medium text-white hover:bg-slate-800"
                              >
                                {loan.pengambilan_perlu_diperiksa ? 'Koreksi Pengambilan' : 'Sudah Diambil'}
                              </button>
                            ) : <span className="text-xs text-slate-600">{pickupLabel(loan, clock)}</span>}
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
                              onClick={() => { setSelectedLoan(loan); setIsRejecting(false); openReturnForm(); }}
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
                        {loan.status === 'kedaluwarsa' && <span className="rounded-full bg-gray-100 px-2.5 py-0.5 text-xs text-gray-700">Kedaluwarsa</span>}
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
                    <span className="text-[10px] text-gray-500 block font-medium uppercase">Rencana Pengambilan</span>
                    <span className="font-semibold text-gray-700">{fmtTgl(selectedLoan.tgl_mulai)}{selectedLoan.jam_ambil && ` · ${selectedLoan.jam_ambil} WIB`}</span>
                  </div>
                  <div className="text-right">
                    <span className="text-[10px] text-gray-500 block font-medium uppercase">Rencana Kembali</span>
                    <span className="font-semibold text-gray-700">{fmtTgl(selectedLoan.tgl_kembali_rencana)}{selectedLoan.jam_kembali && ` · ${selectedLoan.jam_kembali} WIB`}</span>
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

                <LoanNextStep loan={selectedLoan} admin />
                {stockBlocked && <StockAdjustmentForm key={`${selectedLoan.id}:${selectedLoan.version}`} loan={selectedLoan} goods={allBarang} onSaved={setSelectedLoan} />}
                {selectedLoan.alur_harian?.verifikasi_pembina && <p className="rounded-lg bg-slate-50 p-3 text-sm">Persetujuan pembina diperiksa oleh {selectedLoan.alur_harian.verifikasi_pembina.petugas_nama}. Bukti {selectedLoan.alur_harian.verifikasi_pembina.bukti}.</p>}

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
                        {loanDays(selectedLoan.tgl_mulai, selectedLoan.tgl_kembali_rencana) > 7 && <label className="block text-sm">
                          Bukti persetujuan wali kelas atau pembina (wajib)
                          <textarea value={approvalProof} maxLength={1000} onChange={e => setProof({ id: selectedLoan.id, version: selectedLoan.version, value: e.target.value })} className="mt-1 w-full rounded-lg border p-2" placeholder="Nama pemberi persetujuan dan rujukan surat atau tanggal konfirmasi" />
                        </label>}
                        <div className="flex gap-2">
                          <button
                            onClick={() => setIsRejecting(true)}
                            className="flex-1 py-2 bg-white border border-red-200 text-red-600 font-medium rounded-lg hover:bg-red-50 transition-all cursor-pointer flex items-center justify-center gap-1 text-xs"
                          >
                            <X className="w-3.5 h-3.5" />
                            Tolak
                          </button>
                          <button
                            disabled={busy || (loanDays(selectedLoan.tgl_mulai, selectedLoan.tgl_kembali_rencana) > 7 && !approvalProof.trim())}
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
                    {!stockBlocked && (selectedLoan.pengambilan_perlu_diperiksa || selectedPickup?.pickupOpen ? (
                      <button
                        type="button"
                        onClick={() => {
                          setActionError('');
                          if (selectedLoan.pengambilan_perlu_diperiksa) setCorrectionLoan(selectedLoan);
                          else setConfirmation({ type: 'deliver', loanId: selectedLoan.id });
                        }}
                        className="min-h-11 w-full rounded-lg bg-slate-700 px-3 text-xs font-medium text-white hover:bg-slate-800"
                      >
                        {selectedLoan.pengambilan_perlu_diperiksa ? 'Koreksi Pengambilan' : 'Konfirmasi Barang Sudah Diambil'}
                      </button>
                    ) : (
                      <p className="rounded-md bg-amber-50 p-2.5 text-sm text-amber-900">
                        {selectedPickup?.pickupClosed
                          ? 'Batas pengambilan sudah lewat. Muat ulang data untuk memeriksa pengambilan.'
                          : selectedService
                            ? `Jam layanan pengambilan pada ${fmtTgl(selectedServiceDate)} pukul ${selectedService.open}–${selectedService.close} WIB.`
                            : `TU tutup pada ${fmtTgl(selectedServiceDate)}. Periksa tanggal layanan berikutnya.`}
                      </p>
                    ))}
                  </div>
                )}

                {extension?.status === 'menunggu' && selectedLoan.status === 'dipinjam' && <section className="rounded-lg border bg-slate-50 p-3 text-sm space-y-3">
                  <h3 className="font-semibold">Permintaan perpanjangan</h3>
                  <p>Kembali {fmtTgl(extension.tanggal_lama)} → {fmtTgl(extension.tanggal_baru)}{extension.jam_baru && ` pukul ${extension.jam_baru} WIB`}</p>
                  <p>{extension.alasan}</p>
                  {extensionIssue && <p className="rounded-md bg-amber-50 p-2 text-amber-900">{extensionIssue}</p>}
                  <label className="block">Catatan keputusan (wajib untuk penolakan)<textarea maxLength={1000} value={adminNote} onChange={e => setAdminNote(e.target.value)} className="mt-1 w-full rounded-lg border bg-white p-2" /></label>
                  {loanDays(selectedLoan.tgl_mulai, extension.tanggal_baru) > 7 && <label className="block">Bukti persetujuan wali kelas atau pembina (wajib untuk persetujuan)<textarea maxLength={1000} value={approvalProof} onChange={e => setProof({ id: selectedLoan.id, version: selectedLoan.version, value: e.target.value })} className="mt-1 w-full rounded-lg border bg-white p-2" /></label>}
                  <div className="flex flex-wrap gap-2">
                    <button type="button" disabled={busy || !adminNote.trim()} onClick={() => void decideExtension('reject')} className="min-h-11 rounded-lg border px-3 disabled:opacity-40">Tolak perpanjangan</button>
                    <button type="button" disabled={busy || Boolean(extensionIssue) || (loanDays(selectedLoan.tgl_mulai, extension.tanggal_baru) > 7 && !approvalProof.trim())} onClick={() => void decideExtension('approve')} className="min-h-11 rounded-lg bg-slate-700 px-3 text-white disabled:opacity-40">Setujui perpanjangan</button>
                  </div>
                </section>}

                {/* BORROWED → RETURN */}
                <PickupProof key={selectedLoan.id} loan={selectedLoan} reviewable />
                <PickupCorrectionRecord loan={selectedLoan} />
                {selectedLoan.status === 'tidak_diambil' && <p className="rounded-lg bg-gray-50 p-3 text-sm text-gray-700">Pengajuan ditutup karena barang tidak pernah diambil.</p>}
                {(selectedLoan.status === 'dipinjam' || selectedLoan.status === 'terlambat') && (
                  <div className="pt-3 border-t border-gray-100">
                    {selectedLoan.status === 'dipinjam' && selectedLoan.tgl_ambil_aktual && <p className="mb-2 text-sm text-green-800" role="status">Pengambilan tercatat pada {fmtTgl(selectedLoan.tgl_ambil_aktual)}{selectedLoan.jam_ambil_aktual && ` pukul ${selectedLoan.jam_ambil_aktual} WIB`}. Status sekarang Dipinjam.</p>}
                    <button
                        onClick={openReturnForm}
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
                       <ReturnConditionFields nama={nama} jumlah={it.jumlah} kerusakan={returnConditions[it.barang_id]}
                         onChange={value => setReturnConditions(prev => ({ ...prev, [it.barang_id]: value }))} />
                       <textarea aria-label={"Catatan kondisi " + nama} rows={2} maxLength={1000} placeholder="Catatan untuk barang ini (opsional)"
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
                  <span className="text-[11px] text-gray-500 block font-medium uppercase tracking-wide">Rencana Pengambilan</span>
                  <span className="font-semibold text-gray-800 block mt-0.5 text-sm">{fmtTgl(detailLoan.tgl_mulai)}{detailLoan.jam_ambil && ` · ${detailLoan.jam_ambil} WIB`}</span>
                </div>
                <div className="p-2.5 border border-gray-100 rounded-lg bg-gray-50">
                  <span className="text-[11px] text-gray-500 block font-medium uppercase tracking-wide">Rencana Kembali</span>
                  <span className="font-semibold text-gray-800 block mt-0.5 text-sm">{fmtTgl(detailLoan.tgl_kembali_rencana)}{detailLoan.jam_kembali && ` · ${detailLoan.jam_kembali} WIB`}</span>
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
                   const kondisi = labelKondisiKembali(it);
                  return (
                    <div key={idx} className="p-2.5 rounded-lg bg-gray-50 border border-gray-100 space-y-1.5">
                      <div className="flex justify-between items-center gap-2">
                        <span className="font-medium text-gray-800">{it.barang_nama || match?.nama || 'Barang'}</span>
                        <span className="font-semibold text-[#334155] shrink-0">×{it.jumlah} unit</span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] text-gray-500">Kondisi saat kembali</span>
                        {kondisi ? (
                           <span className="text-right text-xs font-medium text-gray-700">{kondisi}</span>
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

              <PickupProof loan={detailLoan} reviewable />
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
