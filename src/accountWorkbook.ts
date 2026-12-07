const columns = {
  nis_nip: ['nis_nip', 'nis', 'nip', 'nomor induk', 'nis/nip'],
  nama: ['nama', 'nama lengkap', 'nama resmi'],
  kelas_jabatan: ['kelas_jabatan', 'kelas', 'jabatan', 'kelas/jabatan'],
  role: ['role', 'peran'],
  identity_type: ['identity_type', 'jenis identitas'],
};

export async function readAccountWorkbook(file: File) {
  if (!/\.xlsx$/i.test(file.name)) throw new Error('Pilih file Excel berformat .xlsx.');
  if (file.size > 2 * 1024 * 1024) throw new Error('Ukuran file Excel maksimal 2 MB.');

  const { readSheet } = await import('read-excel-file/browser');
  const data = await readSheet(file).catch(() => { throw new Error('File Excel tidak dapat dibaca. Simpan kembali sebagai .xlsx.'); });
  const normalize = (value: unknown) => String(value ?? '').trim().toLowerCase().replace(/\s*\/\s*/g, '/');
  const [header = [], ...body] = data;
  const headings = header.map(normalize);
  const index = Object.fromEntries(Object.entries(columns).map(([key, aliases]) => [
    key, headings.reduce<number[]>((matches, heading, i) => aliases.includes(heading) ? [...matches, i] : matches, []),
  ]));
  const studentSheet = index.nis_nip.length === 1 && headings[index.nis_nip[0]] === 'nis';
  for (const [key, positions] of Object.entries(index)) {
    const optional = studentSheet && (key === 'role' || key === 'identity_type');
    if (positions.length !== 1 && !(optional && positions.length === 0)) {
      throw new Error(`Baris 1 harus berisi satu kolom ${key}.`);
    }
  }
  const rows = body.flatMap((row, i) => {
    if (row.every(cell => cell == null || String(cell).trim() === '')) return [];
    const read = (key: keyof typeof columns) => row[index[key][0]];
    const number = read('nis_nip');
    const role = normalize(read('role')) || (studentSheet ? 'siswa' : '');
    const identity_type = normalize(read('identity_type')) || (studentSheet ? 'nis' : '');
    if (typeof number === 'number' && (!Number.isSafeInteger(number) || identity_type === 'nip')) {
      throw new Error(`Baris ${i + 2}: simpan nomor induk sebagai teks di Excel. Untuk NIP, ketik ulang dari sumber asli agar digitnya utuh.`);
    }
    const nis_nip = String(number ?? '').trim();
    const nama = String(read('nama') ?? '').trim();
    const kelas_jabatan = String(read('kelas_jabatan') ?? '').trim();
    if (!/^[A-Za-z0-9_-]{1,50}$/.test(nis_nip) || (identity_type === 'nis' && !/^\d+$/.test(nis_nip)) || (identity_type === 'nip' && !/^\d{18}$/.test(nis_nip))) {
      throw new Error(`Baris ${i + 2}: nomor induk tidak sesuai jenis identitas.`);
    }
    if (!nama || nama.length > 100 || !kelas_jabatan || kelas_jabatan.length > 50 || !['siswa', 'guru', 'admin'].includes(role) || !['nis', 'nip', 'internal'].includes(identity_type)) {
      throw new Error(`Baris ${i + 2}: periksa nama, kelas/jabatan, peran, dan jenis identitas.`);
    }
    return [{ nis_nip, nama, kelas_jabatan, role, identity_type }];
  });
  if (!rows.length || rows.length > 200) throw new Error('File Excel harus berisi 1–200 akun.');
  if (new Set(rows.map(row => row.nis_nip.toLowerCase())).size !== rows.length) throw new Error('Terdapat nomor induk duplikat di file Excel.');
  return rows;
}
