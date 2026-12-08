import PickupProof from "./components/PickupProof";
import RegisterView from './components/RegisterView';
import AdminAccounts from './components/AdminAccounts';
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useEffect, useCallback, useRef } from "react";
import { User, Peminjaman, DetailPeminjaman } from "./types";
import { getCurrentUser, setCurrentUser, getPeminjaman, getDaftarPinjam, saveDaftarPinjam, clearDaftarPinjam, hydrateFromBackend, reportSyncError } from "./data/db";
import { apiLogout } from './data/api';
import { normalizeTab } from './navigation';
import LoginView from "./components/LoginView";
import Navbar from "./components/Navbar";
import PeminjamDashboard from "./components/PeminjamDashboard";
import KatalogBarang from "./components/KatalogBarang";
import FormPeminjaman from "./components/FormPeminjaman";
import PeminjamanSaya from "./components/PeminjamanSaya";
import AdminDashboard from "./components/AdminDashboard";
import AdminInventaris from "./components/AdminInventaris";
import AdminPengaturanSurat from "./components/AdminPengaturanSurat";
import AdminKalenderLayanan from "./components/AdminKalenderLayanan";
import AdminRiwayatPeminjaman from "./components/AdminRiwayatPeminjaman";
import EditAkunView from "./components/EditAkunView";
import CetakTemplateKosongView from "./components/CetakTemplateKosongView";
import CetakSuratView from "./components/CetakSuratView";
import DaftarPinjamSheet from "./components/DaftarPinjamSheet";
import { getBarang, getServiceCalendar } from "./data/db";
import { X, ClipboardList, CloudOff } from "lucide-react";
import { useAccessibleDialog } from "./useAccessibleDialog";
import { getAvailableQuantityForPeriod, getLoanScheduleError, suggestPickupTime } from './dateAvailability';
import type { LoanSchedule, ScheduleAvailability } from './dateAvailability';
import { readLoanSchedule, writeLoanSchedule } from './loanDraft';
import { fmtTgl } from './utils';
import LoanNextStep, { pickupLabel } from './components/LoanNextStep';

function loadLoanSchedule(userId?: string) {
  const schedule = readLoanSchedule(userId);
  return { ...schedule, jamAmbil: schedule.jamAmbil || suggestPickupTime(schedule.tglMulai, new Date(), getServiceCalendar()) };
}

export default function App() {
  const validTab = (value: string) => normalizeTab(value, getCurrentUser()?.role);
  const [currentUser, setUser] = useState<User | null>(getCurrentUser());
  const [activeTab, setActiveTabState] = useState<string>(() => validTab(window.location.hash.slice(1)));
  const navigate = useCallback((tab: string, replace = false) => {
    tab = validTab(tab);
    setActiveTabState(tab);
    const nextHash = '#' + tab;
    if (window.location.hash !== nextHash) {
      if (replace) history.replaceState(null, '', nextHash);
      else history.pushState(null, '', nextHash);
    }
  }, []);

  useEffect(() => {
    const syncTabFromUrl = () => {
      const tab = validTab(window.location.hash.slice(1));
      setActiveTabState(tab);
      if (window.location.hash !== '#' + tab) history.replaceState(null, '', '#' + tab);
    };
    window.addEventListener('hashchange', syncTabFromUrl);
    window.addEventListener('popstate', syncTabFromUrl);
    return () => {
      window.removeEventListener('hashchange', syncTabFromUrl);
      window.removeEventListener('popstate', syncTabFromUrl);
    };
  }, []);
  const [selectedPJMDetail, setSelectedPJMDetail] = useState<Peminjaman | null>(null);
  const [proofShortcutLoanId, setProofShortcutLoanId] = useState<string | null>(null);
  const proofShortcutTarget = useRef<HTMLDivElement>(null);
  const [, setRefreshKey] = useState<number>(0);
  const [syncError, setSyncError] = useState<string | null>(null);
  useEffect(() => {
    const onError = (event: Event) => setSyncError((event as CustomEvent).detail.message);
    const onSuccess = () => setSyncError(null);
    const onData = () => {
      setRefreshKey(n => n + 1);
      setSelectedPJMDetail(previous => previous ? getPeminjaman().find(l => l.id === previous.id) || null : null);
    };
    const onExpired = () => {
      setCurrentUser(null); setUser(null); setDaftarPinjam([]); setSelectedPJMDetail(null); setProofShortcutLoanId(null); setIsDaftarPinjamOpen(false);
      setSyncError('Sesi berakhir. Silakan masuk kembali.');
    };
    window.addEventListener('sipinjam-sync-error', onError);
    window.addEventListener('sipinjam-sync-success', onSuccess);
    window.addEventListener('sipinjam-data-updated', onData);
    window.addEventListener('sipinjam-session-expired', onExpired);
    return () => {
      window.removeEventListener('sipinjam-sync-error', onError);
      window.removeEventListener('sipinjam-sync-success', onSuccess);
      window.removeEventListener('sipinjam-data-updated', onData);
      window.removeEventListener('sipinjam-session-expired', onExpired);
    };
  }, []);
  useEffect(() => {
    if (!currentUser) return;
    const refresh = () => { if (document.visibilityState === 'visible') void hydrateFromBackend(); };
    const timer = window.setInterval(refresh, 15000);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => { clearInterval(timer); window.removeEventListener('focus', refresh); document.removeEventListener('visibilitychange', refresh); };
  }, [currentUser?.id]);
  const closeLoanDetail = useCallback(() => {
    setSelectedPJMDetail(null);
    setProofShortcutLoanId(null);
  }, []);
  const loanDialogRef = useAccessibleDialog<HTMLDivElement>(selectedPJMDetail !== null, closeLoanDetail);
  const selectedLoanId = selectedPJMDetail?.id;
  useEffect(() => {
    if (proofShortcutLoanId !== selectedLoanId) return;
    proofShortcutTarget.current?.focus({ preventScroll: true });
    proofShortcutTarget.current?.scrollIntoView({ block: 'start' });
  }, [proofShortcutLoanId, selectedLoanId]);

  function openLoanDetail(loan: Peminjaman, section?: 'proof') {
    setProofShortcutLoanId(section === 'proof' ? loan.id : null);
    setSelectedPJMDetail(loan);
  }

  const [daftarPinjam, setDaftarPinjam] = useState<DetailPeminjaman[]>(() => getDaftarPinjam(currentUser?.id));
  const [isDaftarPinjamOpen, setIsDaftarPinjamOpen] = useState(false);
  const [loanSchedule, setLoanSchedule] = useState(() => loadLoanSchedule(currentUser?.id));
  const scheduleIssue = getLoanScheduleError(loanSchedule, new Date(), getServiceCalendar());
  const stockForSchedule: ScheduleAvailability = (barang) => scheduleIssue ? null : getAvailableQuantityForPeriod(
    barang, loanSchedule.tglMulai, loanSchedule.tglKembali, getPeminjaman(), undefined, loanSchedule.jamAmbil, loanSchedule.jamKembali
  );

  const handleLoanScheduleChange = (schedule: LoanSchedule) => {
    if (!currentUser) return;
    setLoanSchedule(schedule);
    writeLoanSchedule(currentUser.id, schedule);
  };

  useEffect(() => {
    if (currentUser) saveDaftarPinjam(daftarPinjam, currentUser.id);
  }, [daftarPinjam, currentUser]);

  const handleUpdateDaftarPinjam = (barangId: string, jumlah: number) => {
    setDaftarPinjam((prev) => {
      const exist = prev.find((p) => p.barang_id === barangId);
      if (exist) {
        if (jumlah <= 0) return prev.filter((p) => p.barang_id !== barangId);
        return prev.map((p) => p.barang_id === barangId ? { ...p, jumlah } : p);
      }
      if (jumlah <= 0) return prev;
      return [...prev, { barang_id: barangId, jumlah }];
    });
  };

  const handleRemoveFromDaftar = (barangId: string) => {
    setDaftarPinjam((prev) => prev.filter((p) => p.barang_id !== barangId));
  };

  const handleLogin = async (user: User) => {
    setCurrentUser(user);
    if (!await hydrateFromBackend()) { setCurrentUser(null); throw new Error('Data dashboard belum dapat dimuat. Periksa koneksi lalu coba lagi.'); }
    setDaftarPinjam(getDaftarPinjam(user.id));
    setLoanSchedule(loadLoanSchedule(user.id));
    setIsDaftarPinjamOpen(false);
    setUser(user);
    setSyncError(null);
    if (window.location.pathname === '/pengaturan-akun') history.replaceState(null, '', '/');
    navigate('dashboard', true);
  };

  const handleLogout = async () => {
    try { await apiLogout(); } catch (error) { reportSyncError(error); return; }
    setCurrentUser(null);
    setUser(null);
    setDaftarPinjam([]);
    setIsDaftarPinjamOpen(false);
    closeLoanDetail();
    navigate("dashboard", true);
  };

  const handleUserUpdate = (updated: User) => {
    setCurrentUser(updated);
    setUser(updated);
  };

  const triggerForceRefresh = () => {
    setRefreshKey((prev) => prev + 1);
    void hydrateFromBackend();
  };

  if (!currentUser) {
    if (window.location.pathname === '/pengaturan-akun') return <RegisterView onBack={() => window.location.assign('/')} onSuccess={handleLogin} />;
    return <LoginView onLoginSuccess={handleLogin} />;
  }

  const allBarang = getBarang();

  if (activeTab.startsWith("cetak_surat_")) {
    const loanId = activeTab.replace("cetak_surat_", "");
    return (
      <CetakSuratView
        loanId={loanId}
        onBack={() => navigate("peminjaman_saya")}
      />
    );
  }

  if (activeTab === 'cetak_template') {
    return <CetakTemplateKosongView onBack={() => navigate(currentUser.role === 'admin' ? 'admin_pengaturan' : 'peminjaman_saya')} />;
  }

  const totalDaftarPinjamCount = daftarPinjam.reduce((acc, curr) => acc + curr.jumlah, 0);

  const getStatusLabel = (status: string) => {
    switch (status) {
      case 'menunggu': return 'Menunggu Verifikasi';
      case 'menunggu_verifikasi': return 'Menunggu Verifikasi';
      case 'menunggu_surat': return 'Menunggu Surat Fisik';
      case 'kedaluwarsa': return 'Kedaluwarsa';
      case 'tidak_diambil': return 'Tidak Diambil';
      case 'disetujui': return 'Disetujui';
      case 'dipinjam': return 'Dipinjam';
      case 'selesai': return 'Selesai';
      case 'terlambat': return 'Terlambat';
      case 'ditolak': return 'Ditolak';
      case 'dibatalkan': return 'Dibatalkan Peminjam';
      default: return status;
    }
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'menunggu':
      case 'menunggu_verifikasi':
      case 'menunggu_surat':
        return 'text-amber-700';
      case 'disetujui':
        return 'text-green-700';
      case 'dipinjam':
        return 'text-blue-700';
      case 'terlambat':
      case 'ditolak':
      case 'dibatalkan':
        return 'text-red-600';
      default:
        return 'text-gray-500';
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-[var(--sip-paper)] font-sans">
      <a href="#main-content" onClick={(event) => { event.preventDefault(); document.getElementById('main-content')?.focus(); }} className="sr-only fixed left-3 top-3 z-[100] rounded-lg bg-white px-4 py-2 text-slate-900 shadow focus:not-sr-only">Lewati ke konten utama</a>
      <Navbar
        currentUser={currentUser}
        activeTab={activeTab}
        setActiveTab={navigate}
        onLogout={handleLogout}
        daftarPinjamCount={totalDaftarPinjamCount}
        onOpenDaftarPinjam={() => setIsDaftarPinjamOpen(true)}
      />

      {syncError && (
        <div role="alert" className="mx-auto mt-3 flex max-w-7xl items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950">
          <span className="flex items-center gap-2"><CloudOff className="h-4 w-4 shrink-0" />{syncError}</span>
          <button type="button" onClick={() => void hydrateFromBackend()} className="min-h-9 px-2 font-semibold underline">Muat ulang data</button>
          <button type="button" onClick={() => setSyncError(null)} className="min-h-9 px-2 font-semibold underline">Tutup</button>
        </div>
      )}
      <main id="main-content" tabIndex={-1} className={`flex-1 ${currentUser.role !== 'admin' ? 'sip-main-with-bottom-nav' : ''}`}>
        {activeTab === "admin_accounts" && currentUser.role === "admin" && <AdminAccounts currentUserId={currentUser.id} />}
        {activeTab === "dashboard" && currentUser.role !== "admin" && (
          <PeminjamDashboard
            key={currentUser.id}
            currentUser={currentUser}
            onNavigate={navigate}
            onSelectPeminjaman={openLoanDetail}
          />
        )}

        {activeTab === "dashboard" && currentUser.role === "admin" && (
          <AdminDashboard
            key={currentUser.id}
            currentUser={currentUser}
            onRefresh={triggerForceRefresh}
          />
        )}

        {(activeTab === "katalog" || activeTab.startsWith("barang_")) && (
          <KatalogBarang
            daftarPinjam={daftarPinjam}
            onAddDaftarPinjam={handleUpdateDaftarPinjam}
            schedule={loanSchedule}
            onScheduleChange={handleLoanScheduleChange}
            scheduleIssue={scheduleIssue}
            stockForSchedule={stockForSchedule}
            isAdminPreview={currentUser.role === "admin"}
          />
        )}

        {activeTab === "form_peminjaman" && (
          <FormPeminjaman
            currentUser={currentUser}
            daftarPinjam={daftarPinjam}
            schedule={loanSchedule}
            onScheduleChange={handleLoanScheduleChange}
            scheduleIssue={scheduleIssue}
            stockForSchedule={stockForSchedule}
            onUpdateQty={handleUpdateDaftarPinjam}
            onRemoveItem={handleRemoveFromDaftar}
            clearDaftarPinjam={() => { clearDaftarPinjam(currentUser.id); setDaftarPinjam([]); }}
            onPrintSurat={(loanId) => navigate(`cetak_surat_${loanId}`)}
            onSuccess={() => {
              navigate("peminjaman_saya");
              triggerForceRefresh();
            }}
            onCancel={() => {
              navigate("katalog");
            }}
          />
        )}

        {activeTab === "peminjaman_saya" && (
          <PeminjamanSaya
            key={currentUser.id}
            currentUser={currentUser}
            onSelectPeminjaman={openLoanDetail}
            onNavigate={navigate}
          />
        )}

        {activeTab === "admin_inventaris" && currentUser.role === "admin" && (
          <AdminInventaris
            key={currentUser.id}
            currentUser={currentUser}
            onRefresh={triggerForceRefresh}
          />
        )}

        {activeTab === "admin_pengaturan" && currentUser.role === "admin" && (
          <AdminPengaturanSurat />
        )}
        {activeTab === "admin_kalender_layanan" && currentUser.role === "admin" && <AdminKalenderLayanan />}

        {activeTab === "admin_riwayat" && currentUser.role === "admin" && (
          <AdminRiwayatPeminjaman />
        )}

        {activeTab === "profil_saya" && (
          <EditAkunView
            currentUser={currentUser}
            onBack={() => navigate("dashboard")}
            onUserUpdate={handleUserUpdate}
          />
        )}
      </main>
      <footer className={`${currentUser.role === 'admin' ? '' : 'hidden md:block'} sip-muted mx-auto w-full max-w-[1320px] px-[var(--sip-gutter)] py-4 text-xs`}>SiPinjam · SMAN 1 Sentolo</footer>

      {/* Daftar Pinjam Sheet */}
      <DaftarPinjamSheet
        isOpen={isDaftarPinjamOpen}
        onClose={() => setIsDaftarPinjamOpen(false)}
        items={daftarPinjam}
        schedule={loanSchedule}
        stockForSchedule={stockForSchedule}
        onUpdateQty={handleUpdateDaftarPinjam}
        onProceed={() => navigate("form_peminjaman")}
      />

      {/* Loan Detail Modal */}
      {selectedPJMDetail && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-brand-800/55 p-3 sm:p-5" onMouseDown={(event) => event.target === event.currentTarget && closeLoanDetail()}>
          <div ref={loanDialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="loan-detail-title" className="sip-panel flex max-h-[calc(100dvh-24px)] w-full max-w-2xl flex-col overflow-hidden shadow-lg animate-scale-up">

            {/* Header */}
            <div className="flex items-start justify-between gap-3 border-b border-[var(--sip-border)] bg-brand-100 px-4 py-3 sm:px-5">
              <div className="min-w-0">
                <p className="sip-muted flex items-center gap-2 text-xs"><ClipboardList className="h-4 w-4" aria-hidden="true" /> {selectedPJMDetail.kode}</p>
                <h2 id="loan-detail-title" className="mt-1 break-words text-xl font-bold">{selectedPJMDetail.keperluan || 'Rincian peminjaman'}</h2>
              </div>
              <button
                onClick={closeLoanDetail}
                aria-label="Tutup rincian peminjaman"
                className="min-h-11 min-w-11 p-2 hover:bg-gray-100 rounded-lg text-gray-500 hover:text-gray-700 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Content */}
            <div className="min-h-0 space-y-4 overflow-y-auto p-4 text-sm sm:p-5">

              {/* Code + Status */}
              <div className="flex flex-wrap items-start justify-between gap-2 rounded-lg border border-[var(--sip-border)] bg-brand-50 p-3">
                <div>
                  <span className="text-xs text-gray-500 font-medium block">Kode Transaksi</span>
                  <span className="font-semibold text-[#334155] text-base">{selectedPJMDetail.kode}</span>
                </div>
                <div className="sm:text-right">
                  <span className="text-xs text-gray-500 font-medium block">Status</span>
                  <span className={`text-xs font-semibold block mt-0.5 ${getStatusColor(selectedPJMDetail.status)}`}>
                    {selectedPJMDetail.status === 'disetujui' ? pickupLabel(selectedPJMDetail) : getStatusLabel(selectedPJMDetail.status)}
                  </span>
                </div>
              </div>
              <LoanNextStep loan={selectedPJMDetail} />

              {/* Peminjam */}
              <div ref={proofShortcutTarget} data-proof-shortcut-target tabIndex={-1} role="region" aria-label="Surat bukti pengambilan" className="empty:hidden scroll-mt-3">
                <PickupProof key={selectedPJMDetail.id} loan={selectedPJMDetail} editable={currentUser.role !== "admin" && selectedPJMDetail.peminjam_id === currentUser.id} />
              </div>

              <div className="border border-gray-100 rounded-lg p-3 space-y-1 bg-white">
                <p className="font-medium text-gray-900">
                  Pemohon: {selectedPJMDetail.peminjam_nama}
                </p>
                <p className="text-xs text-gray-500">
                  {selectedPJMDetail.peminjam_kelas} · {selectedPJMDetail.peminjam_role.toUpperCase()}
                </p>
                <p className="text-xs text-gray-600 mt-1.5 leading-snug">
                  "{selectedPJMDetail.keperluan}"
                </p>
              </div>

              {/* Items */}
              <div className="space-y-1.5">
                <span className="text-xs text-gray-500 font-medium block uppercase tracking-wide">Inventaris yang Dipinjam:</span>
                {selectedPJMDetail.items.map((it, idx) => {
                  const match = allBarang.find((b) => b.id === it.barang_id);
                  return (
                    <div key={idx} className="flex justify-between items-center p-2.5 rounded-lg bg-gray-50 border border-gray-100">
                      <span className="font-medium text-gray-800">{it.barang_nama || match?.nama || 'Barang'}</span>
                      <span className="font-semibold text-[#334155]">×{it.jumlah} Unit</span>
                    </div>
                  );
                })}
              </div>


              {/* Dates */}
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="p-2.5 border border-gray-100 rounded-lg bg-gray-50">
                  <span className="text-xs text-gray-500 block font-medium uppercase tracking-wide">Ambil Barang</span>
                  <span className="mt-0.5 block font-semibold">{fmtTgl(selectedPJMDetail.tgl_mulai)}{selectedPJMDetail.jam_ambil && ` · ${selectedPJMDetail.jam_ambil} WIB`}</span>
                </div>
                <div className="p-2.5 border border-gray-100 rounded-lg bg-gray-50">
                  <span className="text-xs text-gray-500 block font-medium uppercase tracking-wide">Harus Kembali</span>
                  <span className="mt-0.5 block font-semibold">{fmtTgl(selectedPJMDetail.tgl_kembali_rencana)}{selectedPJMDetail.jam_kembali && ` · ${selectedPJMDetail.jam_kembali} WIB`}</span>
                </div>
              </div>

              {/* Notes */}
              {selectedPJMDetail.catatan_peminjam && (
                <div className="p-3 bg-white rounded-lg border border-gray-100">
                  <span className="font-medium text-gray-500 block text-xs uppercase tracking-wide mb-1">Catatan Tambahan Siswa:</span>
                  <p className="text-gray-600 text-sm leading-snug">{selectedPJMDetail.catatan_peminjam}</p>
                </div>
              )}

              {selectedPJMDetail.catatan_admin && (
                <div className="p-3 bg-blue-50/40 text-gray-800 rounded-lg border border-blue-100 space-y-1">
                  <span className="font-medium text-[#334155] block text-xs uppercase tracking-wide">Review & Catatan Admin TU:</span>
                  <p className="text-gray-600 text-sm leading-snug">"{selectedPJMDetail.catatan_admin}"</p>
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="flex justify-end border-t border-[var(--sip-border)] bg-white p-3 sm:px-5">
              <button
                onClick={closeLoanDetail}
                className="sip-button-secondary sip-proof-borrower-close"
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
