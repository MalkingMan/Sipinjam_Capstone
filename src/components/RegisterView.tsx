import { useState, type FormEvent } from 'react';
import { apiCompleteReset, apiRegister } from '../data/api';
import type { User } from '../types';
import SchoolIdentity from './SchoolIdentity';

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
  const input = 'mt-1 w-full min-h-11 rounded-[7px] border border-[var(--sip-border)] bg-white px-3 text-base';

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
    <div className="sip-auth-page">
      <header className="sip-auth-header"><div className="sip-masthead-inner"><SchoolIdentity /></div></header>
      <main className="sip-auth-content">
      <section className="sip-panel sip-auth-card space-y-3">
        <h1 className="sip-title">{useCode ? 'Atur kata sandi' : 'Kata sandi guru atau staf'}</h1>
        {!completedUser && !message && <p className="text-sm text-gray-600">{useCode
          ? 'Gunakan kode sekali pakai dari TU untuk aktivasi akun atau reset kata sandi. Jika kedaluwarsa, minta kode baru ke TU.'
          : 'Buat kata sandi untuk akun yang disiapkan sekolah. Bawa identitas Anda ke TU untuk mengaktifkan akun.'}</p>}
        {message && <p role="status" className="rounded-lg bg-green-50 p-4 text-green-900">{message}</p>}
        <form key={String(useCode)} className="space-y-3" onSubmit={submit} method="post" autoComplete="on">
          {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-red-700">{error}</p>}
          {!completedUser && !message && <fieldset disabled={busy} className="space-y-3">
            <label className="block text-sm font-medium">Nomor induk
              <input required name="username" maxLength={50} autoComplete="username" autoCapitalize="none" spellCheck={false} className={input} />
            </label>
            {useCode && <label className="block text-sm font-medium">Kode dari TU
              <input required name="activation_code" maxLength={100} autoComplete="off" autoCapitalize="none" spellCheck={false} className={input} />
            </label>}
            <label className="block text-sm font-medium">Kata sandi baru
              <input required name="password" type="password" minLength={6} autoComplete="new-password" className={input} aria-describedby="password-help" />
            </label>
            <p id="password-help" className="sip-muted text-xs">Minimal 6 karakter.</p>
            <label className="block text-sm font-medium">Konfirmasi kata sandi
              <input required name="confirmation" type="password" minLength={6} autoComplete="new-password" className={input} />
            </label>
          </fieldset>}
          {!message && <button disabled={busy} className="sip-button w-full">{busy ? 'Memproses…' : completedUser ? 'Lanjut ke dasbor' : 'Simpan kata sandi'}</button>}
        </form>
        <div className="flex flex-wrap items-center justify-between gap-x-2 border-t border-[var(--sip-border)] pt-1 text-sm">
        <button type="button" disabled={busy} onClick={onBack} className="sip-button-link !px-0">Kembali ke login</button>
        {!completedUser && <button type="button" disabled={busy} className="sip-button-link !px-0" onClick={() => {
          setUseCode(!useCode);
          setError('');
          setMessage('');
        }}>{useCode ? 'Akun guru atau staf' : 'Gunakan kode dari TU'}</button>}
        </div>
      </section>
      </main>
    </div>
  );
}
