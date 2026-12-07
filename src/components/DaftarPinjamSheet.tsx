import { useCallback } from 'react';
import { DetailPeminjaman } from '../types';
import { getBarang } from '../data/db';
import { X, Trash2, Minus, Plus, ShoppingBag, CalendarDays, Package, ArrowRight } from 'lucide-react';
import { useAccessibleDialog } from '../useAccessibleDialog';
import type { LoanSchedule, ScheduleAvailability } from '../dateAvailability';
import { fmtShortDate } from '../utils';

interface DaftarPinjamSheetProps {
  isOpen: boolean;
  onClose: () => void;
  items: DetailPeminjaman[];
  schedule: LoanSchedule;
  stockForSchedule: ScheduleAvailability;
  onUpdateQty: (barangId: string, jumlah: number) => void;
  onProceed: () => void;
}

export default function DaftarPinjamSheet({ isOpen, onClose, items, schedule, stockForSchedule, onUpdateQty, onProceed }: DaftarPinjamSheetProps) {
  const allBarang = getBarang();
  const closeSheet = useCallback(() => onClose(), [onClose]);
  const sheetRef = useAccessibleDialog<HTMLDivElement>(isOpen, closeSheet);

  if (!isOpen) return null;

  const totalUnit = items.reduce((acc, curr) => acc + curr.jumlah, 0);
  const totalJenis = items.length;
  const rows = items.map(item => {
    const barang = allBarang.find(candidate => candidate.id === item.barang_id);
    const available = barang ? stockForSchedule(barang) : 0;
    return { item, barang, available, exceedsStock: available !== null && item.jumlah > available };
  });
  const hasConflict = rows.some(row => row.exceedsStock);

  const hasSchedule = Boolean(schedule.tglMulai && schedule.tglKembali && schedule.jamAmbil && schedule.jamKembali);

  return (
    <>
      <div className="fixed inset-0 z-[60] bg-[var(--sip-ink)]/55" onClick={onClose} aria-hidden="true" />
      <div ref={sheetRef} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="cart-title" className="fixed top-0 right-0 z-[70] flex h-dvh w-full max-w-[28rem] flex-col overflow-hidden bg-white text-[var(--sip-ink)] shadow-xl sm:rounded-l-[10px]">
        <header className="flex items-start justify-between gap-2 border-b border-[var(--sip-border)] p-4 sm:p-5">
          <div>
            <h2 id="cart-title" className="text-2xl font-semibold text-[var(--sip-navy)]">Daftar pinjam</h2>
            <p className="sip-muted mt-1 text-sm">Periksa jumlah barang sebelum melanjutkan.</p>
          </div>
          <button type="button" aria-label="Tutup daftar pinjam" onClick={onClose} className="sip-button-secondary size-11 shrink-0 !p-0">
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </header>

        <div className="flex-1 space-y-4 overflow-y-auto bg-[var(--sip-paper)] p-4 sm:p-5">
          {items.length === 0 ? (
            <div className="sip-panel flex flex-col items-center gap-3 p-6 text-center">
              <ShoppingBag className="h-7 w-7 text-[var(--sip-blue)]" aria-hidden="true" />
              <p className="font-semibold text-[var(--sip-navy)]">Daftar pinjam kosong</p>
              <p className="sip-muted text-sm">Tambahkan barang dari katalog untuk membuat pengajuan.</p>
              <button type="button" className="sip-button-secondary" onClick={onClose}>Tutup daftar</button>
            </div>
          ) : (
            <>
              <section aria-labelledby="cart-schedule" className="rounded-[10px] border border-[var(--sip-border)] bg-[var(--sip-tint)] p-4">
                <h3 id="cart-schedule" className="mb-2 flex items-center gap-2 text-sm font-semibold text-[var(--sip-navy)]">
                  <CalendarDays className="h-4 w-4" aria-hidden="true" />
                  Jadwal pinjam
                </h3>
                {hasSchedule ? (
                  <dl className="sip-muted grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm">
                    <dt>Ambil</dt><dd>{fmtShortDate(schedule.tglMulai)} · {schedule.jamAmbil} WIB</dd>
                    <dt>Kembali</dt><dd>{fmtShortDate(schedule.tglKembali)} · {schedule.jamKembali} WIB</dd>
                  </dl>
                ) : <p className="sip-muted text-sm">Lengkapi jadwal di katalog atau formulir untuk melihat stok tersedia.</p>}
              </section>
              <ul className="sip-panel divide-y divide-[var(--sip-border)] px-3 sm:px-4">
                {rows.map(({ item, barang, available, exceedsStock }) => {
                  const name = barang?.nama ?? 'Barang tidak tersedia';
                  return (
                    <li key={item.barang_id} className="flex items-start gap-3 py-3">
                      <span className="grid size-10 shrink-0 place-items-center rounded-[7px] bg-[var(--sip-tint)] text-[var(--sip-blue)]">
                        <Package className="h-5 w-5" aria-hidden="true" />
                      </span>
                      <div className="min-w-0 flex-1 space-y-2">
                        <div>
                          <h3 className="break-words font-semibold text-[var(--sip-navy)]">{name}</h3>
                          {barang && <p className="sip-muted text-sm">{barang.kode}</p>}
                          <p className={exceedsStock ? 'text-sm text-red-700' : 'sip-muted text-sm'}>
                            {!barang ? 'Hapus barang ini dari daftar pinjam.' : exceedsStock ? `Diminta ${item.jumlah} unit, tersedia ${available} untuk jadwal ini.`
                              : available === null ? 'Periksa jadwal pengambilan dan pengembalian.' : `${available} unit tersedia pada jadwal ini`}
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center rounded-[7px] border border-[var(--sip-border)] bg-[var(--sip-paper)]">
                            <button type="button" onClick={() => onUpdateQty(item.barang_id, item.jumlah - 1)} aria-label={`Kurangi jumlah ${name}`} className="grid size-11 place-items-center rounded-[6px] text-[var(--sip-navy)] hover:bg-[var(--sip-tint)]">
                              <Minus className="h-4 w-4" aria-hidden="true" />
                            </button>
                            <span className="min-w-6 text-center text-sm font-medium">{item.jumlah}</span>
                            <button
                              type="button"
                              disabled={item.jumlah >= (available ?? 0)}
                              onClick={() => onUpdateQty(item.barang_id, item.jumlah + 1)}
                              aria-label={`Tambah jumlah ${name}`}
                              className="grid size-11 place-items-center rounded-[6px] text-[var(--sip-navy)] hover:bg-[var(--sip-tint)] disabled:opacity-40"
                            >
                              <Plus className="h-4 w-4" aria-hidden="true" />
                            </button>
                          </div>
                          <button type="button" onClick={() => onUpdateQty(item.barang_id, 0)} aria-label={`Hapus ${name} dari daftar`} className="grid size-11 place-items-center rounded-[7px] text-red-700 hover:bg-red-50">
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </div>

        {items.length > 0 && (
          <footer className="space-y-3 border-t border-[var(--sip-border)] bg-white p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span className="sip-muted">Total peminjaman</span>
              <strong className="text-[var(--sip-navy)]">{totalJenis} jenis · {totalUnit} unit</strong>
            </div>
            <div>
              <p id="cart-stock-conflict" role="status" className={hasConflict ? 'mb-2 text-sm text-red-700' : 'sr-only'}>
                {hasConflict && 'Kurangi jumlah atau hapus barang yang stoknya kurang sebelum melanjutkan.'}
              </p>
              <button type="button" disabled={hasConflict} aria-describedby={hasConflict ? 'cart-stock-conflict' : undefined}
                onClick={() => { onClose(); onProceed(); }} className="sip-button w-full">
                Lanjutkan ke form kegiatan
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </footer>
        )}
      </div>
    </>
  );
}
