import React, { useState } from 'react';
import { getPengaturanSurat, savePengaturanSurat, PengaturanSurat } from '../data/db';
import { Save, UploadCloud, AlertCircle, CheckCircle, Printer } from 'lucide-react';
import AdminOrganisasiCard from './AdminOrganisasiCard';
import AdminPenanggungJawabCard from './AdminPenanggungJawabCard';

export default function AdminPengaturanSurat() {
  const [settings, setSettings] = useState<PengaturanSurat>(getPengaturanSurat());
  const [saveStatus, setSaveStatus] = useState<{ text: string; error: boolean } | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setSettings(prev => ({ ...prev, [e.target.name]: e.target.type === 'number' ? Number(e.target.value) : e.target.value }));
  };

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setSaveStatus({ text: 'File logo harus berupa gambar.', error: true });
      e.target.value = '';
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setSaveStatus({ text: 'Ukuran logo maksimal 2 MB.', error: true });
      e.target.value = '';
      return;
    }
    const reader = new FileReader();
    setSaveStatus(null);
    reader.onloadend = () => {
      setSettings(prev => ({ ...prev, logo_sekolah: reader.result as string }));
    };
    reader.readAsDataURL(file);
  };

  const handleSave = async () => {
    setSaveStatus(null);
    setIsSaving(true);
    try {
      await savePengaturanSurat(settings);
      setSettings(getPengaturanSurat());
      setSaveStatus({ text: 'Pengaturan berhasil disimpan.', error: false });
    } catch (error) {
      setSaveStatus({ text: error instanceof Error ? error.message : 'Pengaturan belum tersimpan.', error: true });
    }
    finally { setIsSaving(false); }
  };

  return (
    <div className="sip-page space-y-5">

      {/* Title */}
      <header>
        <h1 className="sip-title">Pengaturan surat</h1>
        <p className="sip-muted mt-1">Sesuaikan informasi resmi untuk surat peminjaman.</p>
      </header>

      <section className="sip-panel min-w-0 space-y-6 p-4 sm:p-5" aria-labelledby="letter-settings-title">
        <h2 id="letter-settings-title" className="text-xl font-semibold sm:text-2xl">Data surat resmi</h2>

        {/* Logo Sekolah */}
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
        <div className="min-w-0 space-y-3">
          <h3 className="text-base font-semibold">Identitas sekolah</h3>
          <div className="flex flex-wrap items-start gap-3">
            <div className="grid size-20 shrink-0 place-items-center overflow-hidden rounded-lg border border-[var(--sip-border)] bg-brand-50 p-2">
              {settings.logo_sekolah ? (
                <img src={settings.logo_sekolah} alt="Logo" className="w-full h-full object-contain" />
              ) : (
                <span className="text-xs font-medium text-gray-500">Belum ada logo</span>
              )}
            </div>
            <div className="min-w-0 flex-1 basis-44">
              <label htmlFor="logo_sekolah" className="sip-button-secondary focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-brand-600">
                <UploadCloud className="w-4 h-4" aria-hidden="true" />
                Unggah logo
                <input id="logo_sekolah" type="file" accept="image/jpeg,image/png,image/webp" onChange={handleLogoUpload} className="sr-only" />
              </label>
              <p className="sip-muted mt-2 max-w-sm text-sm">
                Maksimal 2 MB. Gunakan PNG transparan berbentuk persegi. Kop cetak memakai lambang resmi dari dokumen KOP SEKOLAH 2025.
              </p>
            </div>
          </div>
        </div>

        {/* Tanda Tangan */}
        <div className="min-w-0 space-y-3 border-t border-[var(--sip-border)] pt-5 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-6">
          <h3 className="text-base font-semibold">Penandatangan surat</h3>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-3">
            <h4 className="sip-muted text-sm font-semibold">Kesiswaan</h4>
            <div>
              <label htmlFor="waka_kesiswaan_nama" className="block text-xs font-medium text-gray-500 uppercase tracking-wide mb-1">Nama Pejabat</label>
              <input
                type="text"
                id="waka_kesiswaan_nama"
                name="waka_kesiswaan_nama"
                value={settings.waka_kesiswaan_nama}
                onChange={handleChange}
                className="min-h-11 w-full rounded-lg border border-[#D9DFE7] bg-white px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="waka_kesiswaan_nip" className="block text-xs font-medium text-gray-500 uppercase tracking-wide mb-1">NIP Pejabat</label>
              <input
                type="text"
                id="waka_kesiswaan_nip"
                name="waka_kesiswaan_nip"
                value={settings.waka_kesiswaan_nip}
                onChange={handleChange}
                className="min-h-11 w-full rounded-lg border border-[#D9DFE7] bg-white px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="space-y-3">
            <h4 className="sip-muted text-sm font-semibold">Sarpras</h4>
            <div>
              <label htmlFor="waka_sarpras_nama" className="block text-xs font-medium text-gray-500 uppercase tracking-wide mb-1">Nama Pejabat</label>
              <input
                type="text"
                id="waka_sarpras_nama"
                name="waka_sarpras_nama"
                value={settings.waka_sarpras_nama}
                onChange={handleChange}
                className="min-h-11 w-full rounded-lg border border-[#D9DFE7] bg-white px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="waka_sarpras_nip" className="block text-xs font-medium text-gray-500 uppercase tracking-wide mb-1">NIP Pejabat</label>
              <input
                type="text"
                id="waka_sarpras_nip"
                name="waka_sarpras_nip"
                value={settings.waka_sarpras_nip}
                onChange={handleChange}
                className="min-h-11 w-full rounded-lg border border-[#D9DFE7] bg-white px-3 py-2 text-sm"
              />
            </div>
          </div>
          </div>
        </div>
        </div>

        {/* Counter */}
        <div className="space-y-3 border-t border-[var(--sip-border)] pt-5">
          <h3 className="text-base font-semibold">Penomoran surat</h3>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="surat_counter" className="mb-1 block text-sm font-medium">Nomor urut berikutnya</label>
            <input
              type="number"
              id="surat_counter"
                name="surat_counter"
              value={settings.surat_counter}
              onChange={handleChange}
              className="min-h-11 w-full rounded-lg border border-[#D9DFE7] bg-white px-3 py-2 text-sm"
            />
            <p className="sip-muted mt-1 text-xs">Dipakai saat membuat surat baru.</p>
          </div>
          <div>
            <label htmlFor="surat_tahun" className="mb-1 block text-sm font-medium">Tahun anggaran surat</label>
            <input
              type="number"
              id="surat_tahun"
                name="surat_tahun"
              value={settings.surat_tahun}
              onChange={handleChange}
              className="min-h-11 w-full rounded-lg border border-[#D9DFE7] bg-white px-3 py-2 text-sm"
            />
          </div>
          </div>
        </div>

        {saveStatus && (
          <div role={saveStatus.error ? 'alert' : 'status'} className={`flex flex-wrap items-center gap-2 rounded-lg px-3 py-2 text-sm ${saveStatus.error ? 'bg-red-50 text-red-800' : 'bg-green-50 text-green-800'}`}>
            {saveStatus.error ? <AlertCircle className="size-4 shrink-0" aria-hidden="true" /> : <CheckCircle className="size-4 shrink-0" aria-hidden="true" />}
            <span className="min-w-0 break-words">{saveStatus.text}</span>
            {saveStatus.error && <button type="button" onClick={() => { setSettings(getPengaturanSurat()); setSaveStatus(null); }} className="min-h-11 underline">Muat pengaturan terbaru</button>}
          </div>
        )}
        <div className="flex flex-wrap gap-2 border-t border-[var(--sip-border)] pt-4">
          <button
            onClick={handleSave} disabled={isSaving} className="sip-button"
          >
            <Save className="w-4 h-4" />
            {isSaving ? 'Menyimpan…' : 'Simpan Pengaturan'}
          </button>
          <a href="#cetak_template" className="sip-button-secondary">
            <Printer aria-hidden="true" className="size-4 shrink-0" /> Cetak template kosong
          </a>
        </div>
      </section>
      <AdminOrganisasiCard />
      <AdminPenanggungJawabCard />
    </div>
  );
}
