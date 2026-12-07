import React, { useState, useEffect } from 'react';
import { getPengaturanSurat, savePengaturanSurat, PengaturanSurat } from '../data/db';
import { Save, UploadCloud, Info, CheckCircle, Printer } from 'lucide-react';
import AdminOrganisasiCard from './AdminOrganisasiCard';
import AdminPenanggungJawabCard from './AdminPenanggungJawabCard';

export default function AdminPengaturanSurat() {
  const [settings, setSettings] = useState<PengaturanSurat>(getPengaturanSurat());
  const [saveStatus, setSaveStatus] = useState<string>('');
  const [isSaving, setIsSaving] = useState(false);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setSettings(prev => ({ ...prev, [e.target.name]: e.target.type === 'number' ? Number(e.target.value) : e.target.value }));
  };

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setSaveStatus('File logo harus berupa gambar.');
      e.target.value = '';
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setSaveStatus('Ukuran logo maksimal 2 MB.');
      e.target.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onloadend = () => {
      setSettings(prev => ({ ...prev, logo_sekolah: reader.result as string }));
    };
    reader.readAsDataURL(file);
  };

  const handleSave = async () => {
    setIsSaving(true);
    try {
      await savePengaturanSurat(settings);
      setSettings(getPengaturanSurat());
      setSaveStatus('Pengaturan berhasil disimpan.');
    } catch (error) { setSaveStatus(error instanceof Error ? error.message : 'Pengaturan belum tersimpan.'); }
    finally { setIsSaving(false); }
    setTimeout(() => setSaveStatus(''), 5000);
  };

  return (
    <div className="sip-page space-y-5">

      {/* Title */}
      <header>
        <h1 className="sip-title">Pengaturan surat</h1>
        <p className="sip-muted mt-1">Sesuaikan informasi resmi untuk surat peminjaman.</p>
      </header>

      {/* Success Alert */}
      {saveStatus && (
        <div role="status" aria-live="polite" className="p-3 bg-green-50 border border-green-200 text-green-700 rounded-lg text-sm flex items-center gap-2">
          <CheckCircle className="w-4 h-4 shrink-0" />
          <span className="font-medium">{saveStatus}</span>
          <button type="button" onClick={() => setSettings(getPengaturanSurat())} className="underline">Muat pengaturan terbaru</button>
        </div>
      )}

      <section className="sip-panel max-w-[820px] space-y-5 p-4 sm:p-6" aria-labelledby="letter-settings-title">
        <h2 id="letter-settings-title" className="text-xl font-semibold sm:text-2xl">Data surat resmi</h2>

        {/* Logo Sekolah */}
        <div>
          <h3 className="text-sm font-semibold text-gray-700 uppercase tracking-wide mb-3 pb-2 border-b border-gray-100">
            Identitas Sekolah
          </h3>
          <div className="flex flex-wrap items-start gap-4">
            <div className="w-24 h-24 border border-gray-200 rounded-lg bg-gray-50 flex items-center justify-center shrink-0 overflow-hidden">
              {settings.logo_sekolah ? (
                <img src={settings.logo_sekolah} alt="Logo" className="w-full h-full object-contain" />
              ) : (
                <span className="text-xs font-medium text-gray-500">Belum ada logo</span>
              )}
            </div>
            <div>
              <label htmlFor="logo_sekolah" className="sip-button-secondary">
                <UploadCloud className="w-4 h-4" />
                Upload Logo Baru
                <input id="logo_sekolah" type="file" accept="image/jpeg,image/png,image/webp" onChange={handleLogoUpload} className="hidden" />
              </label>
              <p className="text-xs text-gray-500 mt-2 max-w-xs leading-relaxed">
                Rekomendasi rasio 1:1, transparan (PNG). Logo disimpan sebagai identitas sekolah; kop cetak memakai lambang resmi dari dokumen KOP SEKOLAH 2025.
              </p>
            </div>
          </div>
        </div>

        {/* Tanda Tangan */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-4 border-t border-gray-100">
          <div className="space-y-3">
            <h3 className="text-sm font-semibold text-gray-700 uppercase tracking-wide">Tanda Tangan Kesiswaan</h3>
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
            <h3 className="text-sm font-semibold text-gray-700 uppercase tracking-wide">Tanda Tangan Sarpras</h3>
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

        {/* Counter */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4 border-t border-gray-100">
          <div>
            <label htmlFor="surat_counter" className="block text-xs font-medium text-gray-500 uppercase tracking-wide mb-1">Counter Urutan Surat</label>
            <input
              type="number"
              id="surat_counter"
                name="surat_counter"
              value={settings.surat_counter}
              onChange={handleChange}
              className="min-h-11 w-full rounded-lg border border-[#D9DFE7] bg-white px-3 py-2 text-sm"
            />
            <p className="text-xs text-gray-500 mt-1">Atur jika ingin memulai nomor surat dari angka tertentu.</p>
          </div>
          <div>
            <label htmlFor="surat_tahun" className="block text-xs font-medium text-gray-500 uppercase tracking-wide mb-1">Tahun Anggaran Surat</label>
            <input
              type="number"
              id="surat_tahun"
                name="surat_tahun"
              value={settings.surat_tahun}
              onChange={handleChange}
              className="min-h-11 w-full rounded-lg border border-[#D9DFE7] bg-white px-3 py-2 text-sm"
            />
            <p className="text-xs text-gray-500 mt-1">Contoh: 2026</p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2 pt-4">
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
