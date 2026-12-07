/** Ubah 'YYYY-MM-DD' → 'DD-MM-YYYY'. Nilai kosong dikembalikan '—'. */
export function fmtTgl(iso?: string | null): string {
  if (!iso) return '—';
  const parts = iso.split('-');
  if (parts.length !== 3) return iso;
  const [y, m, d] = parts;
  return `${d}-${m}-${y}`;
}

/** Format a calendar date as DD/MM/YY without timezone conversion. */
export function fmtShortDate(iso?: string | null): string {
  if (!iso) return '—';
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return match ? `${match[3]}/${match[2]}/${match[1].slice(-2)}` : iso;
}
