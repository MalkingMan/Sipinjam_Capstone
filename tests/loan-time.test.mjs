import test from 'node:test';
import assert from 'node:assert/strict';
import { activityScheduleIssue, loanTimeError, schoolClock, LOAN_TIME_OPTIONS, earliestLoanDate } from '../shared/loan-time.js';

test('calendar disables today once no valid start minute remains in WIB', () => {
  assert.equal(earliestLoanDate(new Date('2030-01-01T15:28:00+07:00')), '2030-01-01');
  assert.equal(earliestLoanDate(new Date('2030-01-01T15:29:00+07:00')), '2030-01-02');
  assert.equal(earliestLoanDate(new Date('2030-12-31T21:00:00+07:00')), '2031-01-01');
  assert.equal(earliestLoanDate(new Date('2030-01-01T00:00:00+07:00')), '2030-01-01');
});

test('time choices contain only school hours, with minute precision', () => {
  assert.equal(LOAN_TIME_OPTIONS[0], '06:00');
  assert.equal(LOAN_TIME_OPTIONS.at(-1), '15:30');
  assert.equal(LOAN_TIME_OPTIONS.length, 571);
  assert.ok(!LOAN_TIME_OPTIONS.includes('21:00'));
});
test('same-day checks use WIB and explain closed, past and reversed times', () => {
  const morning = new Date('2030-01-01T01:15:00Z');
  assert.deepEqual(schoolClock(morning), { date: '2030-01-01', time: '08:15' });
  assert.match(loanTimeError('2030-01-01', '07:00', '15:30', morning), /sudah lewat/);
  assert.match(loanTimeError('2030-01-01', '08:15', '15:30', morning), /sudah lewat/);
  assert.equal(loanTimeError('2030-01-01', '08:16', '15:30', morning), null);
  assert.match(loanTimeError('2030-01-01', '07:00', '06:30', morning), /harus setelah waktu mulai/);
  const night = new Date('2030-01-01T14:00:00Z');
  assert.match(loanTimeError('2030-01-01', '07:00', '15:30', night), /sudah tutup/);
  assert.equal(loanTimeError('2030-01-02', '06:00', '15:30', night), null);
  assert.match(loanTimeError('2030-01-02', '21:00', '22:00', night), /Waktu mulai/);
  assert.match(loanTimeError('2030-01-02', '07:00', '21:00', night), /Waktu selesai/);
});

test('an activity outside the loan window identifies the field that needs correction', () => {
  const loan = { tgl_mulai: '2030-01-02', tgl_kembali_rencana: '2030-01-02', jam_ambil: '08:00', jam_kembali: '13:00',
    surat_tanggal_kegiatan: '2030-01-02', surat_waktu_mulai: '08:00', surat_waktu_selesai: '13:00' };
  assert.equal(activityScheduleIssue(loan), null);
  assert.equal(activityScheduleIssue({ ...loan, surat_tanggal_kegiatan: '2030-01-03' })?.id, 'surat_tanggal');
  assert.equal(activityScheduleIssue({ ...loan, surat_waktu_mulai: '07:59' })?.id, 'surat_waktu_mulai');
  assert.equal(activityScheduleIssue({ ...loan, surat_waktu_selesai: '13:01' })?.id, 'surat_waktu_selesai');
  assert.equal(activityScheduleIssue({ ...loan, surat_waktu_selesai: '08:00' })?.id, 'surat_waktu_selesai');
});
