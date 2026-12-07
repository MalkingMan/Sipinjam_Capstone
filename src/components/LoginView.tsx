/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { Eye, EyeOff, User, Key, Info, ArrowRight } from 'lucide-react';
import { User as UserType } from '../types';
import { apiLogin, apiRequestPasswordReset } from '../data/api';
import SchoolIdentity from './SchoolIdentity';

interface LoginViewProps {
  onLoginSuccess: (user: UserType) => void | Promise<void>;
}

export default function LoginView({ onLoginSuccess }: LoginViewProps) {
  const [nisNip, setNisNip] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [resetStatus, setResetStatus] = useState<string | null>(null);

  const handleLogin = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (isLoading) return;
    // Read the fields themselves: password managers may fill without a React change event.
    const fields = new FormData(e.currentTarget);
    const username = String(fields.get('username') || '').trim();
    const currentPassword = String(fields.get('password') || '');
    if (!username || !currentPassword) {
      setError('NIS / NIP dan password wajib diisi.');
      return;
    }

    setIsLoading(true);
    setError(null);

    try {
      const result = await apiLogin(username, currentPassword);
      await onLoginSuccess(result.user as UserType);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login gagal. Silakan coba lagi.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleForgotPassword = async () => {
    if (!nisNip.trim()) {
      setError('Masukkan NIS/NIP terlebih dahulu untuk mengajukan reset password.');
      return;
    }
    setError(null);
    setResetStatus('Mengirim permintaan reset...');
    try {
      const result = await apiRequestPasswordReset(nisNip.trim());
      setResetStatus(result.message);
    } catch (err) {
      setResetStatus(err instanceof Error ? err.message : 'Permintaan reset belum dapat dikirim.');
    }
  };

  return (
    <div id="login_screen" className="sip-auth-page">
      <header className="sip-auth-header"><div className="sip-masthead-inner"><SchoolIdentity /></div></header>
      <main className="sip-auth-content">
          <section className="sip-panel sip-auth-card">
            <h1 className="sip-title mb-2">Masuk ke SiPinjam</h1>
            <p className="sip-muted mb-5 text-sm">Gunakan NIS atau NIP dan kata sandi untuk masuk.</p>

            <form id="login-form" name="login" method="post" autoComplete="on" onSubmit={handleLogin} className="space-y-4">
              {error && (
                <div role="alert" className="p-3 bg-red-50 text-xs text-red-700 border border-red-200 rounded-lg flex items-start gap-2 animate-fade-in">
                  <Info className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}
              {resetStatus && (
                <div role="status" aria-live="polite" className="p-3 bg-blue-50 text-xs text-blue-800 border border-blue-200 rounded-lg flex items-start gap-2">
                  <Info className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{resetStatus}</span>
                </div>
              )}

              <div>
                <label htmlFor="nis_nip_field" className="block text-xs font-medium text-gray-600 mb-1.5">
                  Nomor Induk (NIS / NIP)
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-gray-500">
                    <User className="w-4 h-4" />
                  </div>
                  <input
                    id="nis_nip_field"
                    name="username"
                    type="text"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    placeholder="Contoh: 12345678"
                    value={nisNip}
                    autoComplete="username"
                    onChange={(e) => setNisNip(e.target.value)}
                    className="w-full min-h-11 rounded-[7px] border border-[var(--sip-border)] bg-white pr-3 pl-9 text-base placeholder:text-[var(--sip-muted)]"
                    readOnly={isLoading}
                    required
                  />
                </div>
              </div>

              <div>
                <div className="flex justify-between items-center mb-1.5">
                  <label htmlFor="password_field" className="text-xs font-medium text-gray-600">
                    Kata Sandi
                  </label>
                  <button
                    type="button"
                    onClick={handleForgotPassword}
                    className="min-h-11 text-sm font-semibold text-brand-600 hover:underline"
                  >
                    Lupa kata sandi?
                  </button>
                </div>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-gray-500">
                    <Key className="w-4 h-4" />
                  </div>
                  <input
                    id="password_field"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    placeholder="Masukkan kata sandi..."
                    value={password}
                    autoComplete="current-password"
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full min-h-11 rounded-[7px] border border-[var(--sip-border)] bg-white pr-11 pl-9 text-base placeholder:text-[var(--sip-muted)]"
                    readOnly={isLoading}
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}
                    className="sip-muted absolute inset-y-0 right-0 flex min-w-11 items-center justify-center rounded-[7px]"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                id="submit_login_btn"
                type="submit"
                disabled={isLoading}
                className="sip-button w-full"
              >
                {isLoading ? (
                  <>
                    <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"></span>
                    <span>Memverifikasi...</span>
                  </>
                ) : (
                  <>
                    Masuk ke Sistem
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </form>

            <div className="mt-4 border-t border-gray-100 pt-3 text-center">
              <a href="/pengaturan-akun" className="sip-button-link underline underline-offset-4">Gunakan kode dari TU</a>
              <p className="text-xs text-gray-600">Untuk mengaktifkan akun baru atau membuat password setelah reset.</p>
            </div>

          </section>

          {/* Footer */}
          <footer className="sip-muted mt-6 space-y-1 text-center text-xs">
            <p>SiPinjam · SMAN 1 Sentolo</p>
            <p>
              Hubungi Sub-Seksi Sarpras Tata Usaha jika NIP/NIS Anda belum terdaftar.
            </p>
          </footer>
      </main>
    </div>
  );
}
