/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef, useEffect, useCallback } from 'react';
import { User, Barang, Kategori, BarangStatus } from '../types';
import { getBarang, getKategori, getPeminjaman, saveItem, deleteItem, createKategori, hydrateFromBackend } from '../data/db';
import { Plus, Edit, Trash2, Search, X, Database, ChevronDown, Check } from 'lucide-react';
import { getMaxReservedQuantity } from '../dateAvailability';
import ConfirmDialog from './ConfirmDialog';
import { apiRequest } from '../data/api';
import { useAccessibleDialog } from '../useAccessibleDialog';

interface AdminInventarisProps {
  key?: any;
  currentUser: User;
  onRefresh: () => void;
}

export default function AdminInventaris({ currentUser, onRefresh }: AdminInventarisProps) {
  const [search, setSearch] = useState('');
  const [selectedKategori, setSelectedKategori] = useState('semua');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingBarang, setEditingBarang] = useState<Barang | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Barang | null>(null);
  const [unitItem, setUnitItem] = useState<Barang | null>(null);
  const [unitResult, setUnitResult] = useState<{ codes: string[] } | { error: string } | null>(null);
  const closeUnits = useCallback(() => setUnitItem(null), []);
  const unitDialogRef = useAccessibleDialog<HTMLDivElement>(Boolean(unitItem), closeUnits);
  useEffect(() => {
    if (!unitItem) return;
    let active = true;
    void apiRequest<{ codes: string[] }>(`/api/barang/${encodeURIComponent(unitItem.id)}/unit`)
      .then(result => { if (active) setUnitResult(result); })
      .catch(error => { if (active) setUnitResult({ error: error.message }); });
    return () => { active = false; };
  }, [unitItem]);

  const [notice, setNotice] = useState<string | null>(null);
  const saving = useRef(false);
  const [isSaving, setIsSaving] = useState(false);
  const closeInventoryDialog = useCallback(() => setIsModalOpen(false), []);
  const inventoryDialogRef = useAccessibleDialog<HTMLDivElement>(isModalOpen, closeInventoryDialog);

  const [kode, setKode] = useState('');
  const [nama, setNama] = useState('');
  const [kategoriId, setKategoriId] = useState('');
  const [foto, setFoto] = useState('');
  const [stokTotal, setStokTotal] = useState<number | ''>(1);
  const [lokasi, setLokasi] = useState('');
  const [status, setStatus] = useState<BarangStatus>('aktif');
  const [deskripsi, setDeskripsi] = useState('');
  const [specMerk, setSpecMerk] = useState('');
  const [specFitur, setSpecFitur] = useState('');

  // Kategori custom dropdown
  const [isKatDropdownOpen, setIsKatDropdownOpen] = useState(false);
  const [showAddKat, setShowAddKat] = useState(false);
  const [newKatNama, setNewKatNama] = useState('');
  const katDropRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (katDropRef.current && !katDropRef.current.contains(e.target as Node)) {
        setIsKatDropdownOpen(false);
        setShowAddKat(false);
        setNewKatNama('');
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const handleImageFile = (file?: File) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setNotice('Silakan pilih file gambar JPG, PNG, atau WEBP.');
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setNotice('Ukuran gambar maksimal 2 MB agar penyimpanan browser tetap aman.');
      return;
    }
    const reader = new FileReader();
    reader.onload = (event) => {
      if (event.target?.result) setFoto(event.target.result as string);
    };
    reader.readAsDataURL(file);
  };

  const handleAddKategori = async () => {
    const nama = newKatNama.trim();
    if (!nama) return;
    const newKat: Kategori = { id: `KAT-${Date.now()}`, nama, ikon: 'Package' };
    try {
    const result = await createKategori(newKat);
    setKategoriId(result.kategori.id);
    setShowAddKat(false);
    setNewKatNama('');
    setIsKatDropdownOpen(false);
    onRefresh();
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Kategori belum tersimpan.'); }
  };

  const barangList = getBarang();
  const kategoriList = getKategori();
  const allLoans = getPeminjaman();

  const filteredList = barangList.filter((b) => {
    const matchesSearch = b.nama.toLowerCase().includes(search.toLowerCase()) ||
                          b.kode.toLowerCase().includes(search.toLowerCase());
    const matchesKategori = selectedKategori === 'semua' || b.kategori_id === selectedKategori;
    return matchesSearch && matchesKategori;
  });

  const openAddModal = () => {
    setEditingBarang(null);
    setKode(`BRG-${Math.floor(Math.random() * 900) + 100}`);
    setNama('');
    setKategoriId(kategoriList[0]?.id || '');
    setFoto('https://images.unsplash.com/photo-1535016120720-40c646be5580?w=600&auto=format&fit=crop&q=60');
    setStokTotal(5);
    setLokasi('Gudang SMAN 1 Sentolo');
    setStatus('aktif');
    setDeskripsi('');
    setSpecMerk('');
    setSpecFitur('');
    setIsModalOpen(true);
  };

  const openEditModal = (b: Barang) => {
    setEditingBarang(b);
    setKode(b.kode);
    setNama(b.nama);
    setKategoriId(b.kategori_id);
    setFoto(b.foto);
    setStokTotal(b.stok_total);
    setLokasi(b.lokasi);
    setStatus(b.status);
    setDeskripsi(b.deskripsi);
    setSpecMerk(b.spesifikasi?.Merk || '');
    setSpecFitur(b.spesifikasi?.Kondisi || b.spesifikasi?.Fitur || b.spesifikasi?.Resolusi || b.spesifikasi?.Pembesaran || '');
    setIsModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving.current) return;
    saving.current = true; setIsSaving(true);
    try {
    if (stokTotal === '' || !Number.isSafeInteger(stokTotal) || stokTotal < 0 || stokTotal > 2147483647) {
      setNotice('Isi jumlah stok total dengan bilangan bulat 0–2147483647.');
      return;
    }
    if (!nama.trim() || !kode.trim() || !lokasi.trim() || !deskripsi.trim()) {
      setNotice('Mohon isi seluruh field wajib.');
      return;
    }

    if (editingBarang) {
      const minimumStock = getMaxReservedQuantity(editingBarang.id, getPeminjaman());
      if (stokTotal < minimumStock) {
        setNotice(`Stok total tidak dapat lebih kecil dari ${minimumStock} unit yang masih dialokasikan pada jadwal aktif.`);
        return;
      }
    }

    const currentBarangList = getBarang();
    const specObject: { [key: string]: string } = { ...(editingBarang?.spesifikasi || {}) };
    if (specMerk.trim()) specObject['Merk'] = specMerk.trim();
    if (specFitur.trim()) specObject['Kondisi'] = specFitur.trim();

    if (editingBarang) {
      const nextTersedia = Math.min(stokTotal, editingBarang.stok_tersedia);
      const updated = currentBarangList.map((b) => {
        if (b.id === editingBarang.id) {
          return { ...b, kode: kode.trim().toUpperCase(), nama: nama.trim(), kategori_id: kategoriId, foto: foto.trim(), stok_total: stokTotal, stok_tersedia: nextTersedia, lokasi: lokasi.trim(), status, deskripsi: deskripsi.trim(), spesifikasi: specObject };
        }
        return b;
      });
      await saveItem({ ...updated.find(b => b.id === editingBarang.id)!, version: editingBarang.version }, true);
    } else {
      const newBarang: Barang = {
        id: `BRG-${Date.now()}`,
        kode: kode.trim().toUpperCase(),
        nama: nama.trim(),
        kategori_id: kategoriId,
        foto: foto.trim(),
        stok_total: stokTotal,
        stok_tersedia: stokTotal,
        lokasi: lokasi.trim(),
        status,
        deskripsi: deskripsi.trim(),
        spesifikasi: specObject
      };
      await saveItem(newBarang, false);
    }

    setIsModalOpen(false);
    onRefresh();
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Barang belum tersimpan.'); await hydrateFromBackend(); }
    finally { saving.current = false; setIsSaving(false); }
  };

  const handleDelete = (barangId: string) => {
    const barangTarget = barangList.find(b => b.id === barangId);
    if (!barangTarget) return;
    // Barang terkunci jika ada transaksi aktif yang mereservasi/memakainya:
    // Barang tidak boleh dihapus selama masih terkait reservasi atau peminjaman aktif.
    const lockedStatuses = ['menunggu_surat', 'menunggu_verifikasi', 'menunggu', 'disetujui', 'dipinjam', 'terlambat'];
    const blockingLoan = allLoans.find(
      (l) => lockedStatuses.includes(l.status) &&
             l.items.some((it) => it.barang_id === barangId)
    );
    if (blockingLoan) {
      setNotice(`Barang terkait transaksi aktif (${blockingLoan.kode} — ${blockingLoan.status.replace('_', ' ')}). Selesaikan atau tolak transaksi tersebut terlebih dahulu.`);
      return;
    }
    setDeleteTarget(barangTarget);
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    try { await deleteItem(deleteTarget); }
    catch (error) { setNotice(error instanceof Error ? error.message : 'Barang belum dapat dihapus.'); setDeleteTarget(null); return; }
    setDeleteTarget(null);
    onRefresh();
  };

  return (
    <div id="admin_inventaris_view" className="p-4 md:p-6 max-w-7xl mx-auto space-y-6 font-sans">

      {notice && (
        <div role="alert" className="flex items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          <span>{notice}</span>
          <button onClick={() => setNotice(null)} className="font-medium underline">Tutup</button>
        </div>
      )}

      {/* Title & Actions */}
      <div className="flex justify-between items-center flex-wrap gap-4 pb-4 border-b border-gray-200">
        <div>
          <h2 className="text-xl font-semibold text-gray-900 flex items-center gap-2">
            <Database className="w-5 h-5 text-gray-500" />
            Inventaris & Sarana SMAN 1 Sentolo
          </h2>
          <span className="text-xs text-gray-500 block mt-0.5 uppercase tracking-wide">Pencatatan SKU, Lokasi Simpan, serta Volume</span>
        </div>
        <button
          onClick={openAddModal}
          className="bg-[#334155] hover:bg-[#1E293B] text-white font-medium text-sm px-4 py-2 rounded-lg transition flex items-center gap-1.5 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          Tambah Barang Baru
        </button>
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-3 items-center justify-between bg-white border border-gray-200 p-4 rounded-2xl shadow-soft">
        <div className="flex gap-2 w-full sm:w-auto flex-wrap">
          <button
            onClick={() => setSelectedKategori('semua')}
            className={`px-3.5 py-1.5 border rounded-full text-xs font-medium transition shrink-0 cursor-pointer ${
              selectedKategori === 'semua' ? 'bg-[#334155] text-white border-[#334155]' : 'bg-white border-gray-200 text-gray-600 hover:bg-gray-50'
            }`}
          >
            Semua
          </button>
          {kategoriList.map(kat => (
            <button
              key={kat.id}
              onClick={() => setSelectedKategori(kat.id)}
              className={`px-3.5 py-1.5 border rounded-full text-xs font-medium transition shrink-0 cursor-pointer ${
                selectedKategori === kat.id ? 'bg-[#334155] text-white border-[#334155]' : 'bg-white border-gray-200 text-gray-600 hover:bg-gray-50'
              }`}
            >
              {kat.nama}
            </button>
          ))}
        </div>
        <div className="relative w-full sm:w-72">
          <span className="absolute inset-y-0 left-0 pl-3 flex items-center text-gray-500">
            <Search className="w-4 h-4" />
          </span>
          <input
            type="text"
            placeholder="Cari kode/nama..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full text-sm pl-9 pr-3 py-2 text-gray-800 placeholder-gray-500 rounded-lg border border-gray-300 focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500"
          />
        </div>
      </div>

      {/* Table */}
      <div className="bg-white border border-gray-200 rounded-2xl shadow-soft overflow-x-auto">
        <table className="w-full text-left border-collapse text-sm">
          <thead className="bg-gray-50 border-b border-gray-200 text-gray-500 text-xs font-medium uppercase tracking-wide">
            <tr>
              <th scope="col" className="p-3.5 pl-4">No.</th>
              <th scope="col" className="p-3.5">Foto</th>
              <th className="p-3.5">Kode SKU</th>
              <th className="p-3.5">Nama Inventaris</th>
              <th className="p-3.5 text-center">Stok fisik tersedia / total</th>
              <th className="p-3.5">Lokasi Simpan</th>
              <th className="p-3.5">Status</th>
              <th className="p-3.5 text-right pr-4">Kontrol</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {filteredList.length === 0 ? (
              <tr>
                <td colSpan={8} className="p-10 text-center">
                  <p className="text-sm font-semibold text-gray-800">Data inventaris tidak ditemukan</p>
                  <p className="mt-1 text-xs text-gray-500">Ubah kata pencarian atau pilih kategori lain.</p>
                </td>
              </tr>
            ) : filteredList.map((item, index) => {
              const available = item.stok_tersedia;
              const total = item.stok_total;
              return (
                <tr key={item.id} className="hover:bg-gray-50 transition">
                  <td className="p-3 pl-4 tabular-nums text-gray-600">{index + 1}</td>
                  <td className="p-3">
                    <div className="w-12 h-9 rounded-lg overflow-hidden border border-gray-200 bg-gray-100">
                      <img
                        loading="lazy"
                        src={item.foto}
                        alt=""
                        className="w-full h-full object-cover"
                        onError={(e) => { e.currentTarget.src = 'https://placehold.co/150x150/f9fafb/6b7280?text=Tidak+Ada+Gambar'; }}
                      />
                    </div>
                  </td>
                  <td className="p-3 text-slate-700">
                    <span className="block whitespace-nowrap text-xs font-medium uppercase">{item.kode}</span>
                    <button type="button" aria-label={`Lihat kode unit ${item.nama}`}
                      onClick={() => { setUnitResult(null); setUnitItem(item); }}
                      className="min-h-11 whitespace-nowrap text-xs font-medium text-blue-800 hover:underline">
                      Lihat kode unit
                    </button>
                  </td>
                  <td className="p-3">
                    <span className="font-medium text-gray-900 block text-sm leading-tight">{item.nama}</span>
                    <span className="text-xs text-gray-500 mt-0.5 block">
                      {kategoriList.find(c => c.id === item.kategori_id)?.nama || 'Lain-lain'}
                    </span>
                  </td>
                  <td className="p-3 text-center">
                    <span className={`font-bold text-sm ${available === 0 ? 'text-[#B91C1C]' : 'text-[#16A34A]'}`}>
                      {available} / {total}
                    </span>
                    <span className="text-[10px] text-gray-500 block font-medium uppercase tracking-wide mt-0.5">Unit</span>
                  </td>
                  <td className="p-3 text-gray-600 text-sm max-w-[120px] truncate" title={item.lokasi}>
                    {item.lokasi}
                  </td>
                  <td className="p-3">
                    {item.status === 'aktif' && (
                      <span className="bg-green-50 text-green-700 text-xs font-medium px-2.5 py-0.5 rounded-full">Aktif</span>
                    )}
                    {item.status === 'perawatan' && (
                      <span className="bg-amber-50 text-amber-700 text-xs font-medium px-2.5 py-0.5 rounded-full">Servis</span>
                    )}
                    {item.status === 'nonaktif' && (
                      <span className="bg-gray-100 text-gray-500 text-xs font-medium px-2.5 py-0.5 rounded-full">Nonaktif</span>
                    )}
                  </td>
                  <td className="p-3 text-right pr-4 space-x-1.5">
                    <button
                      onClick={() => openEditModal(item)}
                      className="p-1.5 border border-gray-200 rounded-md hover:bg-gray-50 text-gray-500 hover:text-[#334155] transition cursor-pointer inline-flex items-center"
                      title="Edit"
                    >
                      <Edit className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => handleDelete(item.id)}
                      className="p-1.5 border border-gray-200 rounded-md hover:bg-red-50 text-gray-500 hover:text-[#B91C1C] transition cursor-pointer inline-flex items-center"
                      title="Hapus"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {unitItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-gray-900/50 p-4">
          <div ref={unitDialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="unit-codes-title"
            className="w-full max-w-md rounded-xl bg-white p-5 shadow-lg">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 id="unit-codes-title" className="font-semibold text-slate-900">Kode unit {unitItem.nama}</h3>
                <p className="text-sm text-slate-600">SKU {unitItem.kode}</p>
              </div>
              <button type="button" aria-label="Tutup kode unit" onClick={closeUnits} className="grid min-h-11 min-w-11 place-items-center rounded hover:bg-slate-100"><X className="h-5 w-5" /></button>
            </div>
            {unitResult === null ? <p role="status" className="mt-3 text-sm">Memuat kode unit…</p>
              : 'error' in unitResult ? <p role="alert" className="mt-3 text-sm text-red-700">{unitResult.error}</p>
              : unitResult.codes.length === 0 ? <p className="mt-3 text-sm">Belum ada unit dalam inventaris.</p>
              : <ol className="mt-3 max-h-[60vh] divide-y overflow-y-auto text-sm">
                {unitResult.codes.map((code, index) => (
                  <li key={code} className="flex items-center gap-4 px-2 py-2">
                    <span className="w-8 shrink-0 tabular-nums text-slate-600">{index + 1}.</span>
                    <code className="break-all">{code}</code>
                  </li>
                ))}
              </ol>}
          </div>
        </div>
      )}

      {/* Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 bg-gray-900/50 flex items-center justify-center p-4 z-50">
          <div ref={inventoryDialogRef} role="dialog" aria-modal="true" aria-labelledby="inventory-dialog-title" tabIndex={-1} className="bg-white rounded-2xl border border-gray-200 w-full max-w-2xl overflow-hidden flex flex-col shadow-lg animate-scale-up">

            {/* Modal Header */}
            <div className="px-5 py-4 border-b border-gray-100 flex justify-between items-center bg-white">
              <span id="inventory-dialog-title" className="font-semibold text-sm text-gray-900">
                {editingBarang ? 'Edit Detail Inventaris' : 'Tambah Barang Inventaris Baru'}
              </span>
              <button type="button" aria-label="Tutup dialog inventaris" onClick={closeInventoryDialog} className="p-1.5 hover:bg-gray-100 rounded-lg text-gray-500 hover:text-gray-700 transition cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Modal Form */}
            <form onSubmit={handleSave} className="p-5 overflow-y-auto max-h-[75vh] space-y-4">
              {notice && <p role="alert" className="text-red-700">{notice}</p>}
              {isSaving && <p role="status">Menyimpan barang…</p>}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="kode_field" className="block text-xs font-medium text-gray-500 uppercase tracking-wide mb-1">Kode SKU</label>
                  <input
                    id="kode_field"
                    type="text"
                    value={kode}
                    onChange={(e) => setKode(e.target.value)}
                    className="w-full py-2 px-3 border border-gray-300 rounded-md text-sm text-gray-900 bg-gray-50 focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500"
                    placeholder="Contoh: PRJ-E01"
                  />
                </div>
                <div>
                  <span id="kategori-field-label" className="block text-xs font-medium text-gray-500 uppercase tracking-wide mb-1">Kategori</span>
                  <div className="relative" ref={katDropRef}>
                    {/* Trigger */}
                    <button
                      type="button"
                      onClick={() => { setIsKatDropdownOpen((v: boolean) => !v); setShowAddKat(false); setNewKatNama(''); }}
                      className="w-full py-2 px-3 border border-gray-300 rounded-md text-sm text-gray-900 bg-gray-50 focus:outline-none focus:ring-1 focus:ring-blue-500 text-left flex justify-between items-center gap-1 cursor-pointer"
                    >
                      <span className="truncate">{kategoriList.find(c => c.id === kategoriId)?.nama || 'Pilih...'}</span>
                      <ChevronDown className={`w-4 h-4 text-gray-500 shrink-0 transition-transform ${isKatDropdownOpen ? 'rotate-180' : ''}`} />
                    </button>

                    {/* Dropdown panel */}
                    {isKatDropdownOpen && (
                      <div className="absolute z-20 mt-1 w-full bg-white border border-gray-200 rounded-lg shadow-lg flex flex-col max-h-56 overflow-hidden">
                        <div className="overflow-y-auto flex-1">
                          {kategoriList.map(c => (
                            <button
                              key={c.id}
                              type="button"
                              onClick={() => { setKategoriId(c.id); setIsKatDropdownOpen(false); }}
                              className={`w-full px-3 py-2 text-left text-sm flex items-center justify-between gap-2 hover:bg-gray-50 transition cursor-pointer ${c.id === kategoriId ? 'text-[#334155] font-medium bg-slate-50' : 'text-gray-700'}`}
                            >
                              <span>{c.nama}</span>
                              {c.id === kategoriId && <Check className="w-3.5 h-3.5 text-[#334155] shrink-0" />}
                            </button>
                          ))}
                        </div>

                        {/* Add new kategori */}
                        <div className="border-t border-gray-100">
                          {!showAddKat ? (
                            <button
                              type="button"
                              onClick={() => setShowAddKat(true)}
                              className="w-full px-3 py-2 text-left text-sm text-[#334155] hover:bg-slate-50 flex items-center gap-1.5 font-medium transition cursor-pointer"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              Tambah Kategori Baru
                            </button>
                          ) : (
                            <div className="p-2 flex gap-1.5">
                              <input
                                type="text"
                                autoFocus
                                value={newKatNama}
                                onChange={(e) => setNewKatNama(e.target.value)}
                                onKeyDown={(e: React.KeyboardEvent<HTMLInputElement>) => {
                                  if (e.key === 'Enter') { e.preventDefault(); handleAddKategori(); }
                                  if (e.key === 'Escape') { setShowAddKat(false); setNewKatNama(''); }
                                }}
                                placeholder="Nama kategori baru..."
                                className="flex-1 min-w-0 py-1.5 px-2 border border-gray-300 rounded text-sm text-gray-900 focus:outline-none focus:ring-1 focus:ring-blue-500"
                              />
                              <button
                                type="button"
                                onClick={handleAddKategori}
                                className="px-2.5 py-1 bg-[#334155] text-white rounded text-xs font-medium hover:bg-[#1E293B] transition cursor-pointer shrink-0"
                              >
                                Simpan
                              </button>
                              <button
                                type="button"
                                onClick={() => { setShowAddKat(false); setNewKatNama(''); }}
                                className="p-1.5 bg-gray-100 text-gray-500 rounded hover:bg-gray-200 transition cursor-pointer shrink-0"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              <div>
                <label htmlFor="nama_field" className="block text-xs font-medium text-gray-500 uppercase tracking-wide mb-1">Nama Barang Lengkap *</label>
                <input
                  id="nama_field"
                  type="text"
                  value={nama}
                  required
                  onChange={(e) => setNama(e.target.value)}
                  className="w-full py-2 px-3 border border-gray-300 rounded-md text-sm text-gray-900 focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500"
                  placeholder="Contoh: Kamera Canon DSLR 3000D"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="stok_field" className="block text-xs font-medium text-gray-500 uppercase tracking-wide mb-1">Jumlah Stok Total *</label>
                  <input
                    id="stok_field"
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    value={stokTotal}
                    required
                    onChange={(e) => { const value = e.target.value; if (/^\d*$/.test(value)) setStokTotal(value === '' ? '' : Number(value)); }}
                    className="w-full py-2 px-3 border border-gray-300 rounded-md text-sm text-gray-900 focus:outline-none focus:ring-1 focus:ring-blue-500"
                  />
                </div>
                <div>
                  <label htmlFor="stat_field" className="block text-xs font-medium text-gray-500 uppercase tracking-wide mb-1">Status</label>
                  <select
                    id="stat_field"
                    value={status}
                    onChange={(e) => setStatus(e.target.value as BarangStatus)}
                    className="w-full py-2 px-3 border border-gray-300 rounded-md text-sm text-gray-900 focus:outline-none focus:ring-1 focus:ring-blue-500"
                  >
                    <option value="aktif">Aktif (Dapat Dipinjam)</option>
                    <option value="perawatan">Servis / Dalam Perbaikan</option>
                    <option value="nonaktif">Nonaktif / Rusak</option>
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="lok_field" className="block text-xs font-medium text-gray-500 uppercase tracking-wide mb-1">Lokasi Penyimpanan *</label>
                <input
                  id="lok_field"
                  type="text"
                  required
                  value={lokasi}
                  onChange={(e) => setLokasi(e.target.value)}
                  className="w-full py-2 px-3 border border-gray-300 rounded-md text-sm text-gray-900 focus:outline-none focus:ring-1 focus:ring-blue-500"
                  placeholder="Contoh: Loker Inventaris TU"
                />
              </div>

              <div>
                <label htmlFor="foto-inventaris-input" className="block text-xs font-medium text-gray-500 uppercase tracking-wide mb-2">Foto Inventaris</label>
                <input
                  ref={fileInputRef}
                  id="foto-inventaris-input"
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(event) => handleImageFile(event.target.files?.[0])}
                  className="sr-only"
                />
                <div
                  className="w-full h-64 sm:h-80 border-2 border-dashed border-gray-300 rounded-lg p-6 flex flex-col items-center justify-center bg-gray-50 hover:bg-gray-100 transition cursor-pointer relative overflow-hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-700"
                  onDragOver={(e) => { e.preventDefault(); e.currentTarget.classList.add('border-blue-400', 'bg-blue-50'); }}
                  onDragLeave={(e) => { e.preventDefault(); e.currentTarget.classList.remove('border-blue-400', 'bg-blue-50'); }}
                  onDrop={(e) => {
                    e.preventDefault();
                    e.currentTarget.classList.remove('border-blue-400', 'bg-blue-50');
                    handleImageFile(e.dataTransfer.files?.[0]);
                  }}
                  role="button"
                  tabIndex={0}
                  aria-label="Pilih foto inventaris, ukuran maksimal 2 MB"
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      fileInputRef.current?.click();
                    }
                  }}
                  onClick={() => fileInputRef.current?.click()}
                >
                  {foto && foto !== 'https://images.unsplash.com/photo-1535016120720-40c646be5580?w=600&auto=format&fit=crop&q=60' ? (
                    <div className="absolute inset-0 w-full h-full">
                      <img loading="lazy" src={foto} alt="Preview inventaris" className="w-full h-full object-contain p-2" />
                      <div className="absolute inset-0 bg-black/40 flex items-center justify-center opacity-0 hover:opacity-100 transition-opacity">
                        <span className="text-white text-xs font-medium bg-gray-900/80 px-3 py-1 rounded-lg">Ganti Foto</span>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="w-10 h-10 bg-gray-200 rounded-full flex items-center justify-center mb-2">
                        <svg className="w-5 h-5 text-gray-500" fill="none" strokeWidth="2" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"></path></svg>
                      </div>
                      <p className="text-sm font-medium text-gray-700 text-center">Tarik gambar ke sini, atau klik untuk memilih</p>
                      <p className="text-xs text-gray-500 mt-1">JPG, PNG, WEBP</p>
                    </>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-gray-50 p-3 rounded-lg border border-gray-100">
                <span className="block text-xs font-medium text-gray-500 uppercase tracking-wide col-span-2">Spesifikasi Tambahan:</span>
                <div>
                  <label htmlFor="spec_m" className="block text-xs font-medium text-gray-500 uppercase tracking-wide mb-1">Merek</label>
                  <input
                    id="spec_m"
                    value={specMerk}
                    onChange={(e) => setSpecMerk(e.target.value)}
                    className="w-full py-1.5 px-3 border border-gray-300 rounded-md bg-white text-sm text-gray-900 focus:outline-none focus:ring-1 focus:ring-blue-500"
                    placeholder="Contoh: Epson"
                  />
                </div>
                <div>
                  <label htmlFor="spec_f" className="block text-xs font-medium text-gray-500 uppercase tracking-wide mb-1">Kondisi / Resolusi</label>
                  <input
                    id="spec_f"
                    value={specFitur}
                    onChange={(e) => setSpecFitur(e.target.value)}
                    className="w-full py-1.5 px-3 border border-gray-300 rounded-md bg-white text-sm text-gray-900 focus:outline-none focus:ring-1 focus:ring-blue-500"
                    placeholder="Contoh: Sangat Baik"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="desc_field" className="block text-xs font-medium text-gray-500 uppercase tracking-wide mb-1">Deskripsi Rinci *</label>
                <textarea
                  id="desc_field"
                  rows={3}
                  required
                  value={deskripsi}
                  onChange={(e) => setDeskripsi(e.target.value)}
                  className="w-full py-2 px-3 border border-gray-300 rounded-md text-sm text-gray-900 focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500 resize-none"
                  placeholder="Deskripsikan fitur alat..."
                />
              </div>

              <div className="pt-4 border-t border-gray-100 flex justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="py-2 px-4 bg-white text-gray-700 hover:bg-gray-50 border border-gray-200 rounded-lg text-sm font-medium cursor-pointer"
                >
                  Batalkan
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="py-2 px-5 bg-[#334155] hover:bg-[#1E293B] text-white rounded-lg text-sm font-medium transition cursor-pointer"
                >
                  Simpan SKU
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      <ConfirmDialog
        isOpen={deleteTarget !== null}
        title="Hapus barang inventaris?"
        description={`Barang ${deleteTarget?.nama || ''} akan dihapus permanen dari katalog.`}
        confirmLabel="Hapus Barang"
        destructive
        onCancel={() => setDeleteTarget(null)}
        onConfirm={confirmDelete}
      />
    </div>
  );
}
