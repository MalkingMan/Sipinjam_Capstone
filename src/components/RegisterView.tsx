import { useState, type FormEvent } from 'react';
import { apiCompleteReset, apiRegister } from '../data/api';
import type { User } from '../types';

interface RegisterViewProps {
  onBack: () => void;
  onSuccess: (user: User) => void | Promise<void>;
}

export default function RegisterView({ onBack, onSuccess }: RegisterViewProps) {
  const [useCode, setUseCode] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [completedUser, setCompletedUser] = useState<User | null>(null);
  const input = 'mt-1 w-full min-h-11 rounded-lg border border-gray-300 px-3 text-base focus-visible:outline-2 focus-visible:outline-slate-600';

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const nis_nip = String(fields.get('username') ?? '').trim();
    const password = String(fields.get('password') ?? '');
    const activation_code = String(fields.get('activation_code') ?? '').trim();
    setError('');
    if (!completedUser && password !== fields.get('confirmation')) {
      setError('Konfirmasi password tidak cocok.');
      return;
    }
    setBusy(true);
    try {
      if (useCode) {
        const user = completedUser ?? (await apiCompleteReset({ nis_nip, password, activation_code })).user;
        setCompletedUser(user);
        form.reset();
        await onSuccess(user);
      } else {
        const result = await apiRegister({ nis_nip, password });
        form.reset();
        setMessage(result.message);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Permintaan gagal.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 p-4">
      <section className="w-full max-w-md space-y-4 rounded-2xl border border-gray-200 bg-white p-6">
        <h1 className="text-xl font-semibold">{useCode ? 'Buat password dengan kode TU' : 'Buat password guru / staf'}</h1>
        {!completedUser && !message && <p className="text-sm text-gray-600">{useCode
          ? 'Masukkan kode sekali pakai yang diberikan TU untuk mengaktifkan akun atau mengganti password. Minta kode baru ke TU jika kode kedaluwarsa.'
          : 'Buat password untuk akun guru atau staf yang disiapkan sekolah. Setelah itu, bawa identitas Anda ke TU untuk pengaktifan akun.'}</p>}
        {message && <p role="status" className="rounded-lg bg-green-50 p-4 text-green-900">{message}</p>}
        <form key={String(useCode)} className="space-y-4" onSubmit={submit} method="post" autoComplete="on">
          {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-red-700">{error}</p>}
          {!completedUser && !message && <fieldset disabled={busy} className="space-y-4">
            <label className="block text-sm font-medium">Nomor induk
              <input required name="username" maxLength={50} autoComplete="username" autoCapitalize="none" spellCheck={false} className={input} />
            </label>
            {useCode && <label className="block text-sm font-medium">Kode dari TU
              <input required name="activation_code" maxLength={100} autoComplete="off" autoCapitalize="none" spellCheck={false} className={input} />
            </label>}
            <label className="block text-sm font-medium">Password baru
              <input required name="password" type="password" minLength={6} autoComplete="new-password" className={input} aria-describedby="password-help" />
            </label>
            <p id="password-help" className="text-sm text-gray-600">Minimal 6 karakter. Pilih password pribadi.</p>
            <label className="block text-sm font-medium">Konfirmasi password
              <input required name="confirmation" type="password" minLength={6} autoComplete="new-password" className={input} />
            </label>
          </fieldset>}
          {!message && <button disabled={busy} className="min-h-11 w-full rounded-lg bg-slate-700 px-4 text-white hover:bg-slate-800 disabled:opacity-60">{busy ? 'Memproses…' : completedUser ? 'Lanjut ke dasbor' : 'Simpan password'}</button>}
          <button type="button" disabled={busy} onClick={onBack} className="min-h-11 w-full rounded-lg border border-gray-300 px-4 hover:bg-slate-50">Kembali ke login</button>
        </form>
        {!completedUser && <button type="button" disabled={busy} className="min-h-11 rounded text-sm text-slate-700 underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-slate-600" onClick={() => {
          setUseCode(!useCode);
          setError('');
          setMessage('');
        }}>{useCode ? 'Buat password akun guru / staf' : 'Gunakan kode dari TU'}</button>}
      </section>
    </main>
  );
}
