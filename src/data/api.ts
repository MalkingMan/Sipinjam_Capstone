const API_BASE = (import.meta as unknown as { env?: Record<string, string> }).env?.VITE_API_BASE || '';
export class ApiError extends Error {
  constructor(message: string, public status: number) { super(message); }
}
export async function apiRequest<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(`${API_BASE}${path}`, {
      method, credentials: 'include', signal: controller.signal,
      headers: { 'Content-Type': 'application/json', 'X-Sipinjam-Request': '1' },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      if (response.status === 401 && path !== '/api/login') window.dispatchEvent(new Event('sipinjam-session-expired'));
      throw new ApiError(result.error || `Permintaan gagal (${response.status}).`, response.status);
    }
    return result as T;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new Error('Server belum dapat dihubungi. Periksa koneksi lalu coba lagi.');
  } finally { window.clearTimeout(timeout); }
}
export interface BootstrapData { users: import('../types').User[]; kategori: import('../types').Kategori[]; barang: import('../types').Barang[]; peminjaman: import('../types').Peminjaman[]; penanggung_jawab?: import('../types').PenanggungJawab[]; organisasi?: import('../types').OrganisasiPeminjam[]; pengaturan: import('./db').PengaturanSurat | null; }
export const apiBootstrap = () => apiRequest<BootstrapData>('/api/bootstrap');
export const apiLogin = (nis_nip: string, password: string) => apiRequest<{ user: import('../types').User }>('/api/login', 'POST', { nis_nip, password });
export const apiLogout = () => apiRequest('/api/logout', 'POST');
export interface RegisterPayload { nis_nip: string; nama: string; email?: string; kelas_jabatan: string; organisasi?: string; password: string; }
export const apiRegister = (data: RegisterPayload) => apiRequest<{ user: import('../types').User }>('/api/register', 'POST', data);
export const apiUpdateProfile = (id: string, data: { nama: string; email?: string; kelas_jabatan: string; organisasi?: string; password_lama?: string; password_baru?: string }) => apiRequest<{ user: import('../types').User }>(`/api/users/${encodeURIComponent(id)}`, 'PATCH', data);
export const apiRequestPasswordReset = (nis_nip: string) => apiRequest<{ message: string }>('/api/password-reset-requests', 'POST', { nis_nip });
