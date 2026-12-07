import type { DetailPeminjaman, JumlahKondisi, KondisiBarang } from './types';

export const kondisiLabels: Record<KondisiBarang, string> = {
  baik: 'Baik',
  rusak_ringan: 'Rusak ringan',
  rusak_berat: 'Rusak berat',
  hilang: 'Hilang',
};

export const kondisiRusak = ['rusak_ringan', 'rusak_berat', 'hilang'] as const;
export type JumlahKerusakan = Omit<JumlahKondisi, 'baik'>;
export const tanpaKerusakan: JumlahKerusakan = { rusak_ringan: 0, rusak_berat: 0, hilang: 0 };

export function jumlahPengembalian(jumlah: number, kerusakan = tanpaKerusakan): JumlahKondisi | null {
  const values = kondisiRusak.map(k => kerusakan[k]);
  const total = values.reduce((sum, value) => sum + value, 0);
  if (total > jumlah || values.some(value => !Number.isSafeInteger(value) || value < 0)) return null;
  return { baik: jumlah - total, ...kerusakan };
}

export function labelKondisiKembali(detail: DetailPeminjaman): string {
  const amounts = detail.jumlah_kondisi_kembali;
  if (amounts) {
    return (Object.keys(kondisiLabels) as KondisiBarang[])
      .filter(k => amounts[k] > 0)
      .map(k => `${amounts[k]} ${kondisiLabels[k].toLowerCase()}`)
      .join(', ');
  }
  return detail.kondisi_kembali ? kondisiLabels[detail.kondisi_kembali] : '';
}
