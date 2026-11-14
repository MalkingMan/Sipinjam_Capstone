/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { ShieldCheck, Eye, EyeOff, User, Key, Info, ArrowRight, UserPlus } from 'lucide-react';
import { User as UserType } from '../types';
import { apiLogin, apiRequestPasswordReset } from '../data/api';

interface LoginViewProps {
  onLoginSuccess: (user: UserType) => void | Promise<void>;
  onShowRegister: () => void;
}

export default function LoginView({ onLoginSuccess, onShowRegister }: LoginViewProps) {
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
    <div id="login_screen" className="min-h-screen bg-slate-50 flex flex-col font-sans relative overflow-hidden">
      {/* Soft decorative gradient blobs */}
      <div className="absolute -top-24 -right-24 w-96 h-96 bg-slate-200/40 rounded-full blur-3xl pointer-events-none"></div>
      <div className="absolute -bottom-32 -left-24 w-96 h-96 bg-slate-100 rounded-full blur-3xl pointer-events-none"></div>

      <div className="flex-1 flex items-center justify-center p-4 relative">
        <div className="w-full max-w-md">
          {/* Brand header */}
          <div className="flex flex-col items-center text-center mb-6">
            <div className="w-14 h-14 bg-slate-700 text-white flex items-center justify-center rounded-2xl shadow-lg shadow-slate-700/20 mb-4">
              <ShieldCheck className="w-8 h-8" />
            </div>
            <h1 className="text-2xl font-bold text-gray-900 tracking-tight">SIPINJAM</h1>
            <p className="text-sm font-medium text-gray-500 mt-1">SMA Negeri 1 Sentolo</p>
            <p className="text-xs text-gray-500 mt-0.5">Sistem Peminjaman Barang Inventaris</p>
          </div>

          {/* Card */}
          <div className="bg-white rounded-2xl border border-gray-200 shadow-card p-6 md:p-7">
            <h2 className="text-base font-semibold text-gray-900 mb-1">Masuk ke akun Anda</h2>
            <p className="text-xs text-gray-500 mb-5">Gunakan Nomor Induk dan kata sandi sekolah.</p>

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
                    className="w-full h-11 pl-9 pr-3 bg-gray-50 border border-gray-300 rounded-xl text-sm text-gray-900 placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-slate-500/30 focus:border-slate-500 focus:bg-white transition-all"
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
                    className="text-xs font-medium text-slate-700 hover:text-slate-900 hover:underline focus:outline-none"
                  >
                    Lupa password?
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
                    className="w-full h-11 pl-9 pr-10 bg-gray-50 border border-gray-300 rounded-xl text-sm text-gray-900 placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-slate-500/30 focus:border-slate-500 focus:bg-white transition-all"
                    readOnly={isLoading}
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}
                    className="absolute inset-y-0 right-0 pr-3 flex items-center text-gray-500 hover:text-gray-600 focus:outline-none"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                id="submit_login_btn"
                type="submit"
                disabled={isLoading}
                className="w-full h-11 bg-slate-700 hover:bg-slate-800 text-white rounded-xl text-sm font-semibold active:scale-[0.98] transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shadow-sm shadow-slate-700/20"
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

            {/* Register link */}
            <div className="mt-4 pt-4 border-t border-gray-100 text-center">
              <p className="text-xs text-gray-500 mb-2">Belum punya akun?</p>
              <button
                type="button"
                onClick={onShowRegister}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 hover:text-slate-900 hover:underline transition cursor-pointer"
              >
                <UserPlus className="w-3.5 h-3.5" />
                Daftar Akun Baru
              </button>
            </div>

          </div>

          {/* Footer */}
          <div className="text-center mt-6">
            <p className="text-xs text-gray-500">© 2026 SIPINJAM · SMAN 1 Sentolo, Kulon Progo, DIY</p>
            <p className="text-[10px] text-gray-500 mt-1">
              Hubungi Sub-Seksi Sarpras Tata Usaha jika NIP/NIS Anda belum terdaftar.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
