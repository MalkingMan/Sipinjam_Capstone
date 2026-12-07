import React, { useEffect, useState } from "react";
import { getPeminjaman, getCurrentUser, reserveLetterNumber } from "../data/db";
import { Peminjaman } from "../types";
import { ArrowLeft, Printer } from "lucide-react";
import SchoolLetterhead from './SchoolLetterhead';
import { fmtShortDate } from '../utils';

export default function CetakSuratView({
  loanId,
  onBack,
}: {
  loanId: string;
  onBack: () => void;
}) {
  const [loan, setLoan] = useState<Peminjaman | null>(null);
  const [numberError, setNumberError] = useState<string | null>(null);
  const [isNumberLoading, setIsNumberLoading] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true;
    setLoan(null); setNumberError(null);
    const user = getCurrentUser();
    const data = getPeminjaman().find(l => l.id === loanId && (user?.role === 'admin' || l.peminjam_id === user?.id));
    if (!data) { setNumberError('Pengajuan tidak ditemukan atau tidak dapat diakses.'); return; }
    setLoan(data);
    if (data.status === 'kedaluwarsa') {
      setIsNumberLoading(false); setNumberError('Jadwal pengajuan sudah kedaluwarsa. Revisi pengajuan untuk mencetak surat baru.'); return;
    }
    if (!data.surat_nomor || !data.surat_snapshot) {
      setIsNumberLoading(true);
      reserveLetterNumber(loanId)
        .then(result => { if (active) setLoan({ ...data, ...result }); })
        .catch(error => { if (active) setNumberError(error.message); })
        .finally(() => { if (active) setIsNumberLoading(false); });
    } else setIsNumberLoading(false);
    return () => { active = false; };
  }, [loanId, retry]);

  if(isNumberLoading) return <div role="status" className="p-6 text-center">Menyiapkan nomor surat…</div>;
  if(numberError && loan) return <div className="p-6 space-y-3"><p role="alert" className="text-red-700">{numberError}</p><button type="button" onClick={()=>setRetry(n=>n+1)} className="min-h-11 rounded-lg border px-4">Coba Lagi</button><button type="button" onClick={onBack} className="min-h-11 rounded-lg border px-4">Kembali</button></div>;

  if (!loan || !loan.surat_snapshot)
    return (
      <div className="p-8 text-center text-slate-500">
        <p role="alert">{numberError || 'Memuat pengajuan…'}</p>
        <button type="button" onClick={onBack} className="mt-4 underline">Kembali ke daftar peminjaman</button>
      </div>
    );

  const getFormatDate = (dateString?: string) => {
    if (!dateString) return "-";
    try {
      const dates = dateString.split("-");
      if (dates.length !== 3) return dateString;
      const months = [
        "Januari",
        "Februari",
        "Maret",
        "April",
        "Mei",
        "Juni",
        "Juli",
        "Agustus",
        "September",
        "Oktober",
        "November",
        "Desember",
      ];
      return `${dates[2]} ${months[parseInt(dates[1]) - 1]} ${dates[0]}`;
    } catch {
      return dateString;
    }
  };

  const handlePrint = () => {
    if (isNumberLoading) return;
    const latest = getPeminjaman().find(item => item.id === loan.id);
    if (latest?.status === 'kedaluwarsa' || (latest && (latest.alur_harian?.revisi?.length || 0) !== (loan.alur_harian?.revisi?.length || 0))) {
      setNumberError('Surat ini sudah kedaluwarsa atau direvisi. Muat ulang pratinjau sebelum mencetak.');
      return;
    }
    if (!loan.surat_nomor) {
      setNumberError('Nomor surat belum tersedia. Sambungkan backend lalu buka ulang halaman ini.');
      return;
    }
    window.print();
  };

  const { isi: letter, penandatangan: settings, tanggal_terbit, tanggal_dicatat } = loan.surat_snapshot;
  const organizationName = letter.organisasi_nama ? `${letter.organisasi_nama} — SMAN 1 Sentolo` : letter.kategori_kegiatan === 'osis'
    ? 'OSIS SMAN 1 Sentolo'
    : letter.kategori_kegiatan === 'ekskul'
      ? `${letter.ekstra_nama || 'Ekstrakurikuler'} SMAN 1 Sentolo`
      : letter.peminjam_role === 'guru'
        ? 'Guru SMAN 1 Sentolo'
        : letter.peminjam_kelas || 'Peminjam SMAN 1 Sentolo';

  return (
    <div className="bg-[#E5E7EB] min-h-screen relative font-['Times_New_Roman',_Times,_serif] text-[#1a1a1a] pb-10">
      {/* Toolbar for Preview */}
      <div className="print:hidden sticky top-0 mx-2 sm:mx-4 mb-4 ml-auto w-fit max-w-[calc(100%-1rem)] flex-wrap bg-[#334155] text-white px-4 py-2.5 rounded-lg shadow-xl flex gap-3 items-center z-50 font-sans text-xs">
        <button
          onClick={onBack}
          className="flex items-center gap-1.5 hover:bg-white/10 px-2 py-1.5 rounded transition"
        >
          <ArrowLeft className="w-4 h-4" /> Kembali
        </button>
        <span className="opacity-50">|</span>
        <span className="font-bold">Pratinjau Surat SMAN 1 Sentolo</span>
        <button
          onClick={handlePrint}
          className="bg-white text-[#334155] hover:bg-slate-100 flex items-center gap-1.5 px-3 py-1.5 rounded shadow-sm transition font-bold"
        >
          <Printer className="w-4 h-4" /> Cetak / Simpan PDF
        </button>
      </div>

      {!tanggal_terbit && (
        <p className="mx-auto mb-4 max-w-3xl px-4 font-sans text-sm text-gray-700 print:hidden">
          Salinan surat lama dicatat pada {fmtShortDate(tanggal_dicatat)}. Tanggal terbit dan data penandatangan awal tidak tercatat dalam salinan ini.
        </p>
      )}

      <style>{`
        @media print {
          body { background: #FFFFFF; }
          .print-container { box-shadow: none !important; margin: 0 !important; width: 100% !important; padding: 1.5cm 2cm !important; }
        }
      `}</style>

      {isNumberLoading && <p role="status" className="print:hidden text-center">Menyiapkan nomor surat…</p>}
      {numberError && <div role="alert" className="print:hidden mx-auto mb-3 max-w-[21cm] rounded-lg border border-red-200 bg-red-50 p-3 font-sans text-sm text-red-700">{numberError}<button type="button" disabled={isNumberLoading} onClick={() => setRetry(n => n + 1)} className="ml-3 underline">Coba lagi</button></div>}

      {/* A4 Page Container */}
      <div className="print-container bg-white mx-auto my-4 sm:my-8 p-4 sm:p-10 w-full max-w-[21cm] min-h-[29.7cm] shadow-md relative text-[11.5pt] leading-[1.4]">
        {/* KOP SURAT */}
        <SchoolLetterhead />

        {/* META */}
        <div className="mb-5">
          <div className="grid grid-cols-[75px_10px_1fr] gap-1 mb-0.5">
            <span>Nomor</span>
            <span>:</span>
            <span>
              {loan.surat_nomor || 'Nomor belum tersedia'}
            </span>
          </div>
          <div className="grid grid-cols-[75px_10px_1fr] gap-1 mb-0.5">
            <span>Lampiran</span>
            <span>:</span>
            <span>—</span>
          </div>
          <div className="grid grid-cols-[75px_10px_1fr] gap-1 mb-0.5">
            <span>Hal</span>
            <span>:</span>
            <span>Permohonan Izin Peminjaman Barang</span>
          </div>
        </div>

        {/* ADDRESSEE */}
        <div className="mb-6">
          <div>Kepada Yth.</div>
          <div>Kepala Sekolah SMAN 1 Sentolo</div>
          <div>Di tempat</div>
        </div>

        {/* BODY */}
        <div className="text-justify mb-4">
          <p className="indent-7 mb-2">Dengan hormat,</p>
          <p>
            Sehubungan dengan kegiatan{" "}
            <strong>
              {letter.surat_nama_kegiatan?.toUpperCase() || letter.keperluan}
            </strong>{" "}
            yang akan kami laksanakan pada:
          </p>
        </div>

        <div className="ml-7 mb-4">
          <div className="grid grid-cols-[75px_10px_1fr] gap-1 mb-0.5">
            <span>Hari</span>
            <span>:</span>
            <span>{new Intl.DateTimeFormat('id-ID', { weekday: 'long', timeZone: 'Asia/Jakarta' }).format(new Date((letter.surat_tanggal_kegiatan || letter.tgl_mulai) + 'T12:00:00+07:00'))}</span>
          </div>
          <div className="grid grid-cols-[75px_10px_1fr] gap-1 mb-0.5">
            <span>Tanggal</span>
            <span>:</span>
            <span>
              {fmtShortDate(letter.surat_tanggal_kegiatan || letter.tgl_mulai)}
            </span>
          </div>
          <div className="grid grid-cols-[75px_10px_1fr] gap-1 mb-0.5">
            <span>Waktu</span>
            <span>:</span>
            <span>
              {letter.surat_waktu_mulai || "-"} WIB s.d.{" "}
              {letter.surat_waktu_selesai || "-"} WIB
            </span>
          </div>
          <div className="grid grid-cols-[75px_10px_1fr] gap-1 mb-0.5">
            <span>Tempat</span>
            <span>:</span>
            <span>{letter.surat_tempat || "SMAN 1 Sentolo"}</span>
          </div>
        </div>

        <div className="text-justify mb-3">
          <p>Maka dengan ini, {organizationName} bermaksud meminjam:</p>
        </div>

        {letter.jam_ambil && letter.jam_kembali && <div className="mb-3 text-[11pt]">
          <p>Pengambilan barang {fmtShortDate(letter.tgl_mulai)}, pukul {letter.jam_ambil} WIB.</p>
          <p>Pengembalian barang {fmtShortDate(letter.tgl_kembali_rencana)}, pukul {letter.jam_kembali} WIB.</p>
        </div>}

        {/* TABLE */}
        <table className="w-full border-collapse mb-6 text-[11pt]">
          <thead>
            <tr>
              <th className="border border-[#1a1a1a] p-1.5 text-center font-bold">
                No
              </th>
              <th className="border border-[#1a1a1a] p-1.5 text-center font-bold">
                Nama Barang
              </th>
              <th className="border border-[#1a1a1a] p-1.5 text-center font-bold w-[110px]">
                Jumlah Barang
              </th>
            </tr>
          </thead>
          <tbody>
            {letter.items.map((item, idx) => {
              return (
                <tr key={`item-${idx}`}>
                  <td className="border border-[#1a1a1a] p-1.5 text-center h-8">
                    {idx + 1}
                  </td>
                  <td className="border border-[#1a1a1a] p-1.5 h-8">
                    {item.barang_nama || 'Barang'}
                  </td>
                  <td className="border border-[#1a1a1a] p-1.5 text-center h-8">
                    {item.jumlah} unit
                  </td>
                </tr>
              );
            })}
            
            {/* Blank rows up to min 5 rows if items are fewer */}
            {Array.from({ length: Math.max(0, 5 - letter.items.length) }).map((_, idx) => (
              <tr key={`empty-${idx}`}>
                <td className="border border-[#1a1a1a] p-1.5 text-center h-8">
                  {letter.items.length + idx + 1}
                </td>
                <td className="border border-[#1a1a1a] p-1.5 h-8"></td>
                <td className="border border-[#1a1a1a] p-1.5 text-center h-8"></td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="text-justify mb-8">
          <p>
            Demikian surat permohonan ini kami sampaikan. Atas perhatian dan
            izin yang diberikan, kami ucapkan terima kasih.
          </p>
        </div>

        {/* SIGNOFF & SIGNATURES */}
        <div className="text-right mb-6 text-[11.5pt]">
          {tanggal_terbit ? `Sentolo, ${getFormatDate(tanggal_terbit)}` : 'Salinan arsip · tanggal terbit tidak tercatat'}
        </div>

        <div className="grid grid-cols-2 gap-x-8 gap-y-[90px] text-[11.5pt]">
          <div className="text-center">
            <div className="mb-[60px]">Waka Ur. Kesiswaan,</div>
            <div className="font-bold underline underline-offset-2">
              {settings.waka_kesiswaan_nama}
            </div>
            <div className="text-[10.5pt] mt-0.5">
              NIP {settings.waka_kesiswaan_nip}
            </div>
          </div>

          <div className="text-center">
            <div className="mb-[60px]">{letter.kategori_kegiatan === 'kelas' ? 'Guru Penanggung Jawab,' : letter.kategori_kegiatan === 'ekskul' ? 'Pembina / Pelatih,' : 'Penanggung Jawab Kegiatan,'}</div>
            <div className="font-bold underline underline-offset-2">
              {letter.surat_ketua_panitia || letter.peminjam_nama}
            </div>
            {letter.kategori_kegiatan !== 'osis' && <div className="text-[10.5pt] mt-0.5">
              {(letter.surat_identitas_jenis || (letter.peminjam_role === 'guru' ? 'nip' : 'nis')) === 'lainnya' ? letter.surat_nis_ketua || '' : `${(letter.surat_identitas_jenis || (letter.peminjam_role === 'guru' ? 'nip' : 'nis')).toUpperCase()} ${letter.surat_nis_ketua || '-'}`}
            </div>}
          </div>

          <div className="col-span-2 flex justify-center text-center mt-[-40px]">
            <div>
              <div className="mb-[60px]">Waka Ur. Sarpras,</div>
              <div className="font-bold underline underline-offset-2">
                {settings.waka_sarpras_nama}
              </div>
              <div className="text-[10.5pt] mt-0.5">
                NIP {settings.waka_sarpras_nip}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
