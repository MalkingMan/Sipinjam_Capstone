import { Peminjaman } from '../types';
import { fmtTgl } from '../utils';

export default function PickupCorrectionRecord({ loan }: { loan: Peminjaman }) {
  const audit = loan.koreksi_pengambilan;
  if (!audit) return null;
  return <section className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-gray-800 space-y-1">
    <h3 className="font-semibold">Riwayat Koreksi Pengambilan</h3>
    <p>Hasil: {audit.hasil === 'tidak_diambil' ? 'Tidak pernah diambil' : audit.hasil === 'sudah_kembali' ? 'Sudah dikembalikan' : 'Belum dikembalikan'}</p>
    {audit.tgl_ambil_aktual && <p>Diambil: {fmtTgl(audit.tgl_ambil_aktual)}</p>}
    {audit.tgl_kembali_aktual && <p>Dikembalikan: {fmtTgl(audit.tgl_kembali_aktual)}</p>}
    <p className="whitespace-pre-wrap break-words">Alasan: {audit.alasan}</p>
    <p>Dicatat oleh {audit.petugas_nama}, {new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Jakarta', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(audit.dicatat_pada))} WIB</p>
  </section>;
}
