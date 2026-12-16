import PickupProof from "./PickupProof";
import LoanNextStep, { pickupLabel } from './LoanNextStep';
import StockAdjustmentForm from './StockAdjustmentForm';
import { canUploadPickupProof, hasVerifiedPickupProof, loanDays, loanDeadlines, schoolClock, serviceHours, serviceIssue } from '../../shared/loan-time.js';
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { User, Peminjaman } from '../types';
import { getPeminjaman, getBarang, getServiceCalendar, actOnLoan, extendLoan, LoanAction, hydrateFromBackend } from '../data/db';
import { fmtTgl } from '../utils';
import ConfirmDialog from './ConfirmDialog';
import PickupCorrectionDialog from './PickupCorrectionDialog';
import PickupCorrectionRecord from './PickupCorrectionRecord';
import ReturnConditionFields from './ReturnConditionFields';
import { jumlahPengembalian, labelKondisiKembali, type JumlahKerusakan } from '../returnConditions';
import { useAccessibleDialog } from '../useAccessibleDialog';
import { Boxes, AlertTriangle, Check, X, Info, Search, User as UserIcon, RefreshCw, ClipboardList, ChevronRight } from 'lucide-react';

interface AdminDashboardProps {
  key?: any;
  currentUser: User;
  onRefresh: () => void;
}

type BottomTab = 'aktif' | 'menunggu' | 'surat' | 'dipinjam' | 'selesai';
const pendingRoleLabels = { semua: 'Semua Pengajuan Menunggu', guru: 'Menunggu Guru', siswa: 'Menunggu Siswa' };
type PendingRoleFilter = keyof typeof pendingRoleLabels;

export default function AdminDashboard({ currentUser, onRefresh }: AdminDashboardProps) {
  const [selection, setSelectedLoan] = useState<Peminjaman | null>(null);
  const allLoans = getPeminjaman();
  const selectedLoan = selection ? allLoans.find(loan => loan.id === selection.id) ?? null : null;
  const selectionChanged = Boolean(selection && (!selectedLoan || selectedLoan.version !== selection.version));
  const [updatedLoanId, setUpdatedLoanId] = useState<string | null>(null);
  const [activeListTab, setActiveListTab] = useState<BottomTab>('aktif');
  const [search, setSearch] = useState('');
  const transactionHeading = useRef<HTMLHeadingElement>(null);
  const proofSection = useRef<HTMLDivElement>(null);
  const proofRequestSequence = useRef(0);
  const [proofRequest, setProofRequest] = useState<{ id: string; version: Peminjaman['version']; sequence: number } | null>(null);
  const transactionTrigger = useRef<HTMLElement | null>(null);
  const [pendingRole, setPendingRole] = useState<PendingRoleFilter>('semua');
  const [note, setNote] = useState({ id: '', version: undefined as number | undefined, value: '' });
  const adminNote = selectedLoan?.id === note.id && selectedLoan.version === note.version ? note.value : '';
  const setAdminNote = (value: string) => setNote({ id: selectedLoan?.id || '', version: selectedLoan?.version, value });
  const [proof, setProof] = useState({ id: '', version: undefined as number | undefined, value: '' });
  const approvalProof = selectedLoan && selectedLoan.id === proof.id && selectedLoan.version === proof.version ? proof.value : '';
  const extension = selectedLoan?.alur_harian?.perpanjangan?.at(-1);
  const extensionQueue = getPeminjaman().filter(l => l.status === 'dipinjam' && l.alur_harian?.perpanjangan?.at(-1)?.status === 'menunggu');
  const [returnConditions, setReturnConditions] = useState<Record<string, JumlahKerusakan>>({});
  const [returnNotes, setReturnNotes] = useState<Record<string, string>>({});
  const [returnInspected, setReturnInspected] = useState(false);
  const returnCountsValid = selectedLoan?.items.every(item => jumlahPengembalian(item.jumlah, returnConditions[item.barang_id]) !== null) ?? false;
  const [isRejecting, setIsRejecting] = useState(false);
  const [isReturning, setIsReturning] = useState(false);
  const [detailLoanId, setDetailLoanId] = useState<string | null>(null);
  const detailLoan = detailLoanId ? allLoans.find(loan => loan.id === detailLoanId) : undefined;
  const [correctionLoan, setCorrectionLoan] = useState<Peminjaman | null>(null);
  const closeCorrection = useCallback(() => setCorrectionLoan(null), []);
  const [confirmation, setConfirmation] = useState<{ type: 'approve' | 'deliver'; loanId: string } | null>(null);
  const busyRef = useRef(false);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const closeReturnDialog = useCallback(() => { if (!busyRef.current) setIsReturning(false); }, []);
  const closeDetailDialog = useCallback(() => setDetailLoanId(null), []);
  const showReturnDialog = isReturning && !selectionChanged && Boolean(selectedLoan);
  const returnDialogRef = useAccessibleDialog<HTMLDivElement>(showReturnDialog, closeReturnDialog);
  const detailDialogRef = useAccessibleDialog<HTMLDivElement>(Boolean(detailLoan), closeDetailDialog);

  useEffect(() => {
    if (!selectionChanged || busy) return;
    setSelectedLoan(selectedLoan);
    setConfirmation(null);
    setCorrectionLoan(null);
    setIsReturning(false);
    setIsRejecting(false);
    setReturnConditions({});
    setReturnNotes({});
    setReturnInspected(false);
    setUpdatedLoanId(selectedLoan?.id ?? null);
  }, [busy, selectedLoan, selectionChanged]);

  const allBarang = getBarang();
  const clock = schoolClock();
  const calendar = getServiceCalendar();
  const selectedPickup = selectedLoan ? loanDeadlines(selectedLoan, clock, calendar) : null;
  const selectedProofVerified = selectedLoan ? hasVerifiedPickupProof(selectedLoan) : false;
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
  const hasMissedPickups = missedPickups.length > 0;
  const hasPendingExtensions = extensionQueue.length > 0;
  const totalItemCount = allBarang.length;

  const sortedPendingLoans = pendingLoans.sort((a, b) => {
    const priorityDifference = Number(b.peminjam_role === 'guru') - Number(a.peminjam_role === 'guru');
    return priorityDifference || new Date(a.tgl_pengajuan).getTime() - new Date(b.tgl_pengajuan).getTime();
  });
  const inServiceLoans = allLoans.filter(loan => ['disetujui', 'dipinjam', 'terlambat'].includes(loan.status));
  const needsProofReview = (loan: Peminjaman) => Boolean(loan.bukti_pengambilan) &&
    (!loan.verifikasi_bukti || loan.verifikasi_bukti.status === 'menunggu_verifikasi') && canUploadPickupProof(loan, clock);
  const proofQueue = allLoans.filter(needsProofReview);
  const filteredByStatus = {
    aktif: [...sortedPendingLoans, ...inServiceLoans],
    menunggu: sortedPendingLoans.filter(loan => pendingRole === 'semua' || loan.peminjam_role === pendingRole),
    surat: proofQueue,
    dipinjam: inServiceLoans,
    selesai: allLoans.filter(loan => ['selesai', 'ditolak', 'dibatalkan', 'tidak_diambil', 'kedaluwarsa'].includes(loan.status)),
  }[activeListTab];
  const terms = search.trim().toLocaleLowerCase('id-ID').split(/\s+/);
  const filteredLoans = filteredByStatus.filter(loan => {
    const searchable = [loan.peminjam_nama, loan.keperluan, loan.surat_nama_kegiatan, loan.kode].join(' ').toLocaleLowerCase('id-ID');
    return terms.every(term => searchable.includes(term));
  });

  function openTransaction(loan: Peminjaman, focusProof = false) {
    transactionTrigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setSelectedLoan(loan);
    setIsRejecting(false);
    setIsReturning(false);
    setUpdatedLoanId(null);
    setActionError('');
    setProofRequest(focusProof ? { id: loan.id, version: loan.version, sequence: ++proofRequestSequence.current } : null);
    requestAnimationFrame(() => {
      if (focusProof && proofSection.current) {
        proofSection.current.focus({ preventScroll: true });
        proofSection.current.scrollIntoView({ block: 'start' });
      } else transactionHeading.current?.focus();
    });
  }

  function closeTransaction() {
    setSelectedLoan(null);
    setIsRejecting(false);
    setIsReturning(false);
    setUpdatedLoanId(null);
    setProofRequest(null);
    if (transactionTrigger.current?.isConnected) transactionTrigger.current.focus();
    transactionTrigger.current = null;
  }

  const performAction = async (loanId: string, action: LoanAction) => {
    if (busyRef.current || selectionChanged) return;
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
    } finally { busyRef.current = false; setBusy(false); }
  };
  async function decideExtension(action: 'approve' | 'reject') {
    if (!selectedLoan || busyRef.current || selectionChanged) return;
    busyRef.current = true; setBusy(true); setActionError('');
    try {
      const result = await extendLoan(selectedLoan, action, { note: adminNote.trim(), verifikasi_pembina: approvalProof });
      setSelectedLoan(result.loan); setAdminNote(''); onRefresh();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Keputusan belum tersimpan.');
      await hydrateFromBackend();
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
    setReturnInspected(false);
    setIsReturning(true);
  };

  const getStatusLabel = (loan: Peminjaman) => {
    const status = loan.status;
    switch (status) {
      case 'menunggu_surat': return 'Menunggu Surat Fisik';
      case 'menunggu_verifikasi': return 'Menunggu Verifikasi';
      case 'menunggu': return 'Menunggu Verifikasi';
      case 'disetujui': return pickupLabel(loan, clock);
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

  const getStatusBadgeClass = (loan: Peminjaman) => {
    const status = loan.status;
    switch (status) {
      case 'menunggu_surat':
      return 'bg-amber-50 text-amber-900 border border-amber-100';
      case 'menunggu_verifikasi':
      case 'menunggu': return 'bg-[#F0F3F8] text-[#526179] border border-[#D9DFE7]';
      case 'disetujui': return pickupLabel(loan, clock) === 'Siap Diambil'
        ? 'border border-green-100 bg-green-50 text-green-800'
        : 'border border-amber-100 bg-amber-50 text-amber-900';
      case 'dipinjam': return 'bg-[#F0F3F8] text-[#526179] border border-[#D9DFE7]';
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

  const handleReturnConfirm = (id: string) => {
    if (returnInspected && returnCountsValid) void performAction(id, 'return');
  };

  return (
    <div id="admin_dashboard" className="sip-page space-y-5 sm:space-y-6">
      <header>
        <h1 className="sip-title">Dashboard TU</h1>
        <p className="sip-muted mt-1">Periksa antrean dan catat serah terima barang sekolah.</p>
      </header>

      {busy && <p role="status" className="sip-muted">Menyimpan perubahan…</p>}
      {actionError && <p role="alert" className="rounded-lg bg-red-50 p-3 text-red-700">{actionError}</p>}

      {(hasMissedPickups || hasPendingExtensions) && (
        <div className={`grid gap-3 ${hasMissedPickups && hasPendingExtensions ? 'sm:grid-cols-2' : ''}`}>
          {hasMissedPickups && (
            <section className="flex items-start gap-3 rounded-[10px] border border-amber-200 bg-amber-50 p-4 text-amber-950">
              <AlertTriangle aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-amber-700" />
              <div>
                <h2 className="text-sm font-semibold">Pengambilan lewat jadwal</h2>
                <p className="mt-1 text-sm">{missedPickups.length} transaksi perlu diperiksa sebelum menandai barang tidak diambil.</p>
                <button type="button" onClick={() => {
                  setActiveListTab('dipinjam');
                  openTransaction(missedPickups[0]);
                }} className="sip-button-link mt-1">Periksa pengambilan</button>
              </div>
            </section>
          )}
          {hasPendingExtensions && (
            <section className="flex items-start gap-3 rounded-[10px] border border-[#D9DFE7] bg-[#E8EFFD] p-4 text-[#172841]">
              <Info aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-[#214CB0]" />
              <div>
                <h2 className="text-sm font-semibold">Permintaan perpanjangan</h2>
                <p className="mt-1 text-sm">{extensionQueue.length} permintaan menunggu keputusan. Buka transaksi untuk memeriksa jadwal baru.</p>
                <button type="button" onClick={() => {
                  setActiveListTab('dipinjam');
                  setAdminNote('');
                  openTransaction(extensionQueue[0]);
                }} className="sip-button-link mt-1">Periksa perpanjangan</button>
              </div>
            </section>
          )}
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="grid min-w-0 gap-1.5 text-sm font-semibold">
          Cari transaksi
          <span className="relative block">
            <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[#526179]" />
            <input type="search" value={search} onChange={event => setSearch(event.target.value)}
              placeholder="Nama, kegiatan, atau kode" className="min-h-11 w-full rounded-lg border border-[#D9DFE7] bg-white py-2 pl-9 pr-3 font-normal" />
          </span>
        </label>
        <label className="grid min-w-0 gap-1.5 text-sm font-semibold">
          Filter status
          <select value={activeListTab} onChange={event => {
            setActiveListTab(event.target.value as BottomTab);
            setSelectedLoan(null);
          }} className="min-h-11 w-full rounded-lg border border-[#D9DFE7] bg-white px-3 py-2 font-normal">
            <option value="aktif">Semua status aktif</option>
            <option value="menunggu">Menunggu ({pendingCount})</option>
            <option value="surat">Verifikasi surat bertanda tangan ({proofQueue.length})</option>
            <option value="dipinjam">Disetujui, dipinjam, atau terlambat ({approvedCount + activeCount + overdueCount})</option>
            <option value="selesai">Riwayat akhir ({doneCount})</option>
          </select>
        </label>
      </div>

      {activeListTab === 'menunggu' && (
        <div role="group" aria-label="Antrean pengajuan berdasarkan peran" className="flex flex-wrap gap-2">
          {(Object.keys(pendingRoleLabels) as PendingRoleFilter[]).map(role => {
            const count = role === 'semua' ? pendingCount : pendingLoans.filter(loan => loan.peminjam_role === role).length;
            return <button key={role} type="button" aria-pressed={pendingRole === role} onClick={() => {
              setPendingRole(role);
              setSelectedLoan(null);
            }} className={pendingRole === role ? 'sip-button' : 'sip-button-secondary'}>{pendingRoleLabels[role]} ({count})</button>;
          })}
        </div>
      )}

      {selectedLoan && (
        <section aria-labelledby="admin-transaction-title" className="sip-panel sip-proof-host max-w-3xl space-y-4 p-4 sm:p-6">
        {/* Panel Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[#D9DFE7] pb-4">
          <div>
            <h2 id="admin-transaction-title" ref={transactionHeading} tabIndex={-1} className="scroll-mt-24 text-xl font-semibold text-[#172841]">Administrasi pengajuan</h2>
            <p className="sip-muted mt-1 text-sm">{selectedLoan.kode} · {selectedLoan.surat_nama_kegiatan || selectedLoan.keperluan}</p>
          </div>
          <button
            type="button"
            aria-label="Tutup administrasi pengajuan"
            onClick={closeTransaction}
            className="sip-button-secondary !px-3"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content */}
        <div className="space-y-3 text-sm">
          <button
            onClick={() => setDetailLoanId(selectedLoan.id)}
            className="sip-button-secondary"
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
          <div className="grid gap-3 rounded-lg border border-[#D9DFE7] bg-[#F0F3F8] p-3 sm:grid-cols-2">
            <div>
              <span className="text-[10px] text-gray-500 block font-medium uppercase">Rencana Pengambilan</span>
              <span className="font-semibold text-gray-700">{fmtTgl(selectedLoan.tgl_mulai)}{selectedLoan.jam_ambil && ` · ${selectedLoan.jam_ambil} WIB`}</span>
            </div>
            <div className="sm:text-right">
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

          {updatedLoanId === selectedLoan.id && <p role="status" className="rounded-lg border border-[var(--sip-border)] bg-[var(--sip-tint)] p-3 text-sm text-[var(--sip-navy)]">
            Data transaksi diperbarui. Periksa detail terbaru sebelum melanjutkan.
          </p>}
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
                className="sip-button"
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
                    id="admin-rejection-reason"
                    rows={2}
                    placeholder="Masukkan alasan mengapa peminjaman ditolak..."
                    value={adminNote}
                    onChange={(e) => setAdminNote(e.target.value)}
                    className="w-full p-2 border border-red-200 focus:outline-none focus:ring-1 focus:ring-red-400 rounded-lg text-xs text-gray-800"
                  />
                  <div className="flex flex-wrap gap-2">
                    <button
                      onClick={() => setIsRejecting(false)}
                      className="sip-button-secondary"
                    >
                      Batal
                    </button>
                    <button
                      onClick={() => handleReject(selectedLoan.id)}
                      disabled={!adminNote.trim()}
                      className="sip-button !bg-red-700 hover:!bg-red-800"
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
                      className="min-h-11 w-full rounded-lg border border-[#D9DFE7] bg-white px-3 py-2 text-sm"
                    />
                  </div>
                  {loanDays(selectedLoan.tgl_mulai, selectedLoan.tgl_kembali_rencana) > 7 && <label className="block text-sm">
                    Bukti persetujuan wali kelas atau pembina (wajib)
                    <textarea value={approvalProof} maxLength={1000} onChange={e => setProof({ id: selectedLoan.id, version: selectedLoan.version, value: e.target.value })} className="mt-1 w-full rounded-lg border p-2" placeholder="Nama pemberi persetujuan dan rujukan surat atau tanggal konfirmasi" />
                  </label>}
                  <div className="flex flex-wrap gap-2">
                    <button
                      onClick={() => setIsRejecting(true)}
                      className="sip-button-secondary !border-red-200 !text-red-700"
                    >
                      <X className="w-3.5 h-3.5" />
                      Tolak
                    </button>
                    <button
                      disabled={busy || (loanDays(selectedLoan.tgl_mulai, selectedLoan.tgl_kembali_rencana) > 7 && !approvalProof.trim())}
                      onClick={() => setConfirmation({ type: 'approve', loanId: selectedLoan.id })}
                      className="sip-button"
                    >
                      <Check className="w-3.5 h-3.5" />
                      Setujui
                    </button>
                  </div>
                </>
              )}
            </div>
          )}

          {(selectedLoan.bukti_pengambilan || canUploadPickupProof(selectedLoan, clock)) && (
            <div ref={proofSection} tabIndex={-1} className="scroll-mt-4" aria-label="Surat bukti pengambilan">
              <PickupProof key={`${selectedLoan.id}:${selectedLoan.version}`} loan={selectedLoan} reviewable
                openReviewRequest={proofRequest?.id === selectedLoan.id && proofRequest.version === selectedLoan.version ? proofRequest.sequence : undefined} />
            </div>
          )}
          {selectedLoan.status === 'disetujui' && (
            <div className="pt-3 border-t border-gray-100 bg-green-50 p-3 rounded-lg border border-green-100 space-y-2 text-center text-xs">
              <p className="font-medium text-green-700 flex items-center justify-center gap-1">
                <Check className="w-3.5 h-3.5" />
                Telah Disetujui TU
              </p>
              {!stockBlocked && !selectedLoan.pengambilan_perlu_diperiksa && !selectedProofVerified && !selectedPickup?.pickupClosed ? (
                <p className="rounded-md bg-amber-50 p-2.5 text-sm text-amber-900">Pengambilan dapat dicatat setelah surat bertanda tangan terverifikasi.</p>
              ) : !stockBlocked && (selectedLoan.pengambilan_perlu_diperiksa || selectedPickup?.pickupOpen ? (
                <button
                  type="button"
                  onClick={() => {
                    setActionError('');
                    if (selectedLoan.pengambilan_perlu_diperiksa) setCorrectionLoan(selectedLoan);
                    else setConfirmation({ type: 'deliver', loanId: selectedLoan.id });
                  }}
                  className="sip-button"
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
              <button type="button" disabled={busy || !adminNote.trim()} onClick={() => void decideExtension('reject')} className="sip-button-secondary !border-red-200 !text-red-700">Tolak perpanjangan</button>
              <button type="button" disabled={busy || Boolean(extensionIssue) || (loanDays(selectedLoan.tgl_mulai, extension.tanggal_baru) > 7 && !approvalProof.trim())} onClick={() => void decideExtension('approve')} className="sip-button">Setujui perpanjangan</button>
            </div>
          </section>}

          {/* BORROWED → RETURN */}
          <PickupCorrectionRecord loan={selectedLoan} />
          {selectedLoan.status === 'tidak_diambil' && <p className="rounded-lg bg-gray-50 p-3 text-sm text-gray-700">Pengajuan ditutup karena barang tidak pernah diambil.</p>}
          {(selectedLoan.status === 'dipinjam' || selectedLoan.status === 'terlambat') && (
            <div className="pt-3 border-t border-gray-100">
              {selectedLoan.status === 'dipinjam' && selectedLoan.tgl_ambil_aktual && <p className="mb-2 text-sm text-green-800" role="status">Pengambilan tercatat pada {fmtTgl(selectedLoan.tgl_ambil_aktual)}{selectedLoan.jam_ambil_aktual && ` pukul ${selectedLoan.jam_ambil_aktual} WIB`}. Status sekarang Dipinjam.</p>}
              <button
                  onClick={openReturnForm}
                className="sip-button"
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
        </section>
      )}

      <section className="sip-panel p-3.5 sm:p-5" aria-labelledby="admin-queue-title">
        <h2 id="admin-queue-title" className="mb-3 px-1 text-xl font-semibold sm:text-2xl">Antrean transaksi</h2>
        {filteredLoans.length === 0 ? (
          <div className="py-10 text-center">
            <ClipboardList aria-hidden="true" className="mx-auto mb-3 size-6 text-[#526179]" />
            <p className="font-semibold">Tidak ada transaksi</p>
            <p className="sip-muted mt-1 text-sm">Daftar kosong untuk filter saat ini.</p>
          </div>
        ) : (
          <div role="table" aria-labelledby="admin-queue-title">
            <div role="row" className="hidden rounded-md bg-[#F0F3F8] px-3 py-2.5 text-xs font-semibold text-[#526179] md:grid md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.25fr)] md:gap-3">
              <div role="columnheader">Kegiatan dan peminjam</div>
              <div role="columnheader">Jadwal layanan</div>
              <div role="columnheader">Status</div>
              <div role="columnheader">Tindakan</div>
            </div>
            {filteredLoans.map(loan => {
              const pendingVerification = loan.status === 'menunggu' || loan.status === 'menunggu_verifikasi';
              const returning = loan.status === 'dipinjam' || loan.status === 'terlambat';
              const approved = loan.status === 'disetujui';
              const needsAdjustment = approved && loan.penyesuaian_stok?.status === 'perlu_penyesuaian' && !loan.pengambilan_perlu_diperiksa;
              const pickupOpen = approved && hasVerifiedPickupProof(loan) && loanDeadlines(loan, clock, calendar).pickupOpen;
              const reviewExtension = loan.status === 'dipinjam' && loan.alur_harian?.perpanjangan?.at(-1)?.status === 'menunggu';
              const showPickupSchedule = !returning && loan.status !== 'selesai';
              const scheduleDate = showPickupSchedule ? loan.tgl_mulai : loan.tgl_kembali_rencana;
              const scheduleTime = showPickupSchedule ? loan.jam_ambil : loan.jam_kembali;
              let action = 'Lihat detail';
              let openAction = () => openTransaction(loan);

              if (loan.status === 'menunggu_surat') action = 'Periksa surat';
              else if (pendingVerification) action = 'Periksa pengajuan';
              else if (needsProofReview(loan)) {
                action = 'Periksa surat bertanda tangan';
                openAction = () => openTransaction(loan, true);
              }
              else if (needsAdjustment) action = 'Periksa penyesuaian stok';
              else if (approved && loan.pengambilan_perlu_diperiksa) {
                action = 'Koreksi pengambilan';
                openAction = () => {
                  setActionError('');
                  setSelectedLoan(loan);
                  setCorrectionLoan(loan);
                };
              } else if (pickupOpen) {
                action = 'Catat pengambilan';
                openAction = () => {
                  setActionError('');
                  setSelectedLoan(loan);
                  setConfirmation({ type: 'deliver', loanId: loan.id });
                };
              } else if (returning) {
                action = 'Catat pengembalian';
                openAction = () => {
                  setSelectedLoan(loan);
                  setIsRejecting(false);
                  openReturnForm();
                };
              }

              return (
                <div key={loan.id} role="row" className={`grid min-w-0 items-center gap-1 border-b border-[#D9DFE7] px-1 py-3 last:border-b-0 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.25fr)] md:gap-3 md:px-3 ${selectedLoan?.id === loan.id ? 'bg-[#F0F5FF]' : ''}`}>
                  <div role="cell" className="min-w-0">
                    <button type="button" onClick={() => openTransaction(loan)} className="block min-h-11 w-full min-w-0 cursor-pointer text-left hover:text-[#214CB0] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2">
                      <span className="block break-words font-semibold leading-snug">{loan.surat_nama_kegiatan || loan.keperluan}</span>
                      <span className="sip-muted mt-0.5 block break-words text-[13px]">{loan.peminjam_nama} · {loan.kode}</span>
                    </button>
                    {loan.peminjam_role === 'guru' && ['menunggu_surat', 'menunggu_verifikasi', 'menunggu'].includes(loan.status) && (
                      <span className="mt-1 inline-block rounded-full bg-[#E8EFFD] px-2 py-0.5 text-xs font-medium text-[#193568]">Prioritas guru</span>
                    )}
                  </div>
                  <div role="cell" className="min-w-0 text-sm">
                    <span className="block">{fmtTgl(scheduleDate)}{scheduleTime && <span className="whitespace-nowrap"> · {scheduleTime} WIB</span>}</span>
                  </div>
                  <div role="cell" className="min-w-0">
                    <span className={`inline-block rounded-full px-2.5 py-1 text-xs font-medium leading-tight ${getStatusBadgeClass(loan)}`}>{getStatusLabel(loan)}</span>
                  </div>
                  <div role="cell" className="flex min-w-0 flex-col items-start gap-x-3 xl:flex-row xl:flex-wrap">
                    <button type="button" onClick={openAction} className="sip-button-link !px-0 text-left leading-tight">
                      {action}<ChevronRight aria-hidden="true" className="size-4 shrink-0" />
                    </button>
                    {pendingVerification && loanDays(loan.tgl_mulai, loan.tgl_kembali_rencana) <= 7 && (
                      <button type="button" onClick={() => {
                        setSelectedLoan(loan);
                        setConfirmation({ type: 'approve', loanId: loan.id });
                      }} className="sip-button-link !px-0 text-left">Setujui</button>
                    )}
                    {reviewExtension && <button type="button" onClick={() => openTransaction(loan)} className="sip-button-link !px-0 text-left">Periksa perpanjangan</button>}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <p className="sip-muted text-sm">{activeCount} dipinjam · {overdueCount} terlambat kembali · {totalItemCount} jenis barang</p>

      {correctionLoan && !selectionChanged && <PickupCorrectionDialog key={correctionLoan.id} loan={correctionLoan} onClose={closeCorrection} onSaved={(loan) => { setCorrectionLoan(null); setSelectedLoan(loan); setActiveListTab(loan.status === 'terlambat' ? 'dipinjam' : 'selesai'); onRefresh(); }} />}
      <ConfirmDialog
        error={actionError}
        isOpen={confirmation !== null && !selectionChanged}
        title={confirmation?.type === 'approve' ? 'Setujui peminjaman?' : 'Konfirmasi barang diambil?'}
        description={confirmation?.type === 'approve'
          ? 'Peminjam dapat mengunggah surat bertanda tangan setelah pengajuan disetujui. Periksa surat sebelum menyerahkan barang.'
          : 'Status transaksi akan berubah menjadi dipinjam setelah barang benar-benar diterima peminjam.'}
        confirmLabel={confirmation?.type === 'approve' ? 'Setujui' : 'Konfirmasi Diambil'}
        onCancel={() => setConfirmation(null)}
        onConfirm={async () => {
          if (confirmation?.type === 'approve') await handleApprove(confirmation.loanId);
          if (confirmation?.type === 'deliver') await handleDeliverToPeminjam(confirmation.loanId);
        }}
      />

      {showReturnDialog && selectedLoan && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#172841]/50 p-3 sm:p-5" onClick={closeReturnDialog}>
          <div
            ref={returnDialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="return-dialog-title"
            tabIndex={-1}
            className="sip-panel flex max-h-[calc(100dvh-1.5rem)] w-full max-w-[800px] flex-col overflow-hidden shadow-lg sm:max-h-[90dvh]"
            onClick={event => event.stopPropagation()}
          >
            <header className="flex items-start justify-between gap-3 border-b border-[#D9DFE7] p-4 sm:p-5">
              <div className="min-w-0">
                <h2 id="return-dialog-title" className="text-xl font-semibold sm:text-2xl">Catat pengembalian</h2>
                <p className="sip-muted mt-1 break-words text-sm">{selectedLoan.kode} · {selectedLoan.surat_nama_kegiatan || selectedLoan.keperluan}</p>
                <p className="sip-muted text-sm">{selectedLoan.peminjam_nama}</p>
              </div>
              <button type="button" aria-label="Tutup dialog pengembalian" onClick={closeReturnDialog} className="sip-button-secondary shrink-0 !px-3">
                <X aria-hidden="true" className="size-4" />
              </button>
            </header>

            <div className="overflow-y-auto p-4 sm:p-5">
              {actionError && <p role="alert" className="mb-3 text-sm text-red-700">{actionError}</p>}
              <h3 className="text-base font-semibold sm:text-lg">Periksa kondisi tiap barang</h3>
              <p className="sip-muted mb-4 mt-1 text-sm">Isi jumlah barang yang rusak atau hilang. Sisanya dihitung otomatis sebagai barang dalam kondisi baik.</p>
              <div className="space-y-3">
                {selectedLoan.items.map(it => {
                  const nama = it.barang_nama || allBarang.find(b => b.id === it.barang_id)?.nama || 'Barang';
                  return (
                    <div key={it.barang_id} className="space-y-3 rounded-lg border border-[#D9DFE7] bg-[#F0F3F8] p-3">
                      <ReturnConditionFields nama={nama} jumlah={it.jumlah} kerusakan={returnConditions[it.barang_id]}
                        onChange={value => {
                          setReturnConditions(prev => ({ ...prev, [it.barang_id]: value }));
                          setReturnInspected(false);
                        }} />
                      <label className="grid gap-1 text-sm font-medium">
                        Catatan kondisi (opsional)
                        <textarea aria-label={"Catatan kondisi " + nama} rows={2} maxLength={1000}
                          value={returnNotes[it.barang_id] || ''}
                          onChange={event => setReturnNotes(prev => ({ ...prev, [it.barang_id]: event.target.value }))}
                          className="w-full rounded-lg border border-[#D9DFE7] bg-white p-2 font-normal"
                        />
                      </label>
                    </div>
                  );
                })}
              </div>
              <p className="sip-muted mt-4 text-sm">Barang rusak berat atau hilang akan mengurangi stok.</p>
              <label className="mt-3 flex min-h-11 items-center gap-2 text-sm font-medium">
                <input type="checkbox" checked={returnInspected} disabled={busy || !returnCountsValid}
                  className="size-4 shrink-0 accent-[var(--sip-blue)]" onChange={event => setReturnInspected(event.target.checked)} />
                Saya sudah memeriksa kondisi dan jumlah semua barang.
              </label>
            </div>

            <footer className="flex flex-wrap gap-2 border-t border-[#D9DFE7] bg-white p-3 sm:p-4">
              <button type="button" onClick={() => handleReturnConfirm(selectedLoan.id)} disabled={busy || !returnInspected || !returnCountsValid}
                className="sip-button grow sm:grow-0">
                <Check aria-hidden="true" className="size-4 shrink-0" /> Konfirmasi pengembalian
              </button>
              <button type="button" onClick={closeReturnDialog} className="sip-button-secondary grow sm:grow-0">Batal</button>
            </footer>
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
            className="sip-panel sip-proof-host flex max-h-[90dvh] w-full max-w-3xl flex-col overflow-hidden shadow-lg"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="px-5 py-4 border-b border-gray-100 flex justify-between items-center">
              <div className="flex items-center gap-2 text-[#334155]">
                <ClipboardList className="w-4 h-4" />
                <span id="loan-detail-dialog-title" className="text-lg font-semibold text-[#172841]">Detail Lengkap Peminjaman</span>
              </div>
              <button type="button" aria-label="Tutup detail peminjaman" onClick={closeDetailDialog} className="sip-button-secondary !px-3"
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
                <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${getStatusBadgeClass(detailLoan)}`}>
                  {getStatusLabel(detailLoan)}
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
                className="sip-button-secondary"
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
