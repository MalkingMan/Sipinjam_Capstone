import type { Peminjaman } from './types';
import { canUploadPickupProof, hasVerifiedPickupProof, loanDeadlines, schoolClock, serviceIssue } from '../shared/loan-time.js';

type Clock = ReturnType<typeof schoolClock>;
type Calendar = NonNullable<Parameters<typeof loanDeadlines>[2]>;
type TaskKind = 'return' | 'pickup' | 'letter' | 'review' | 'proof' | 'scheduled';

export function getDashboardTask(loans: Peminjaman[], clock: Clock, calendar: Calendar) {
  const tasks: { loan: Peminjaman; kind: TaskKind; priority: number; due: string }[] = [];
  for (const loan of loans) {
    const deadline = loanDeadlines(loan, clock, calendar);
    if (loan.status === 'terlambat' || (loan.status === 'dipinjam' && loan.tgl_kembali_rencana <= clock.date)) {
      tasks.push({ loan, kind: 'return', priority: 0, due: deadline.pickupEnd });
    } else if (loan.status === 'disetujui') {
      const plannedTime = loan.jam_ambil || loan.surat_waktu_mulai || deadline.pickupStart.slice(-5);
      const issue = serviceIssue(calendar, loan.tgl_mulai, plannedTime, 'pickup');
      if (issue || loan.pengambilan_perlu_diperiksa || deadline.pickupClosed || loan.penyesuaian_stok?.status === 'perlu_penyesuaian') {
        tasks.push({ loan, kind: 'review', priority: 3, due: deadline.pickupEnd });
      } else if (!hasVerifiedPickupProof(loan)) {
        const pending = Boolean(loan.bukti_pengambilan) && loan.verifikasi_bukti?.status !== 'perlu_perbaikan';
        tasks.push({ loan, kind: pending ? 'review' : 'proof', priority: pending ? 3 : 1, due: deadline.pickupEnd });
      } else if (deadline.pickupOpen) {
        tasks.push({ loan, kind: 'pickup', priority: 1, due: deadline.pickupEnd });
      } else {
        tasks.push({ loan, kind: 'scheduled', priority: 5, due: `${loan.tgl_mulai}T${plannedTime}` });
      }
    } else if (loan.status === 'menunggu_surat' && !deadline.letterClosed) {
      tasks.push({ loan, kind: 'letter', priority: 2, due: deadline.letter });
    } else if (canUploadPickupProof(loan, clock) && (!loan.bukti_pengambilan || loan.verifikasi_bukti?.status === 'perlu_perbaikan')) {
      tasks.push({ loan, kind: 'proof', priority: 4, due: deadline.pickupEnd });
    }
  }
  const task = tasks.sort((left, right) => left.priority - right.priority || left.due.localeCompare(right.due))[0];
  return task ? { loan: task.loan, kind: task.kind } : null;
}
