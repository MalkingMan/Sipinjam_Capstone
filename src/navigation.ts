import type { UserRole } from './types';

export function normalizeTab(value: string, role?: UserRole): string {
  const pages = ['dashboard', 'katalog', 'form_peminjaman', 'peminjaman_saya', 'cetak_template', 'profil_saya'];
  if (role === 'admin') pages.push('admin_accounts', 'admin_inventaris', 'admin_pengaturan', 'admin_riwayat', 'admin_kalender_layanan');
  return pages.includes(value) || /^cetak_surat_[\w-]+$/.test(value) ? value : 'dashboard';
}
