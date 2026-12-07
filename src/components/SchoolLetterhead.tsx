const regionalEmblem = new URL('../assets/letterhead/image1.png', import.meta.url).href;
const schoolEmblem = new URL('../assets/letterhead/image2.png', import.meta.url).href;
const javaneseLettering = new URL('../assets/letterhead/image3.jpeg', import.meta.url).href;

/** Kop resmi berdasarkan dokumen KOP SEKOLAH 2025 dari sekolah. */
export default function SchoolLetterhead() {
  return (
    <header className="school-letterhead">
      <div className="school-letterhead-main">
        <img src={regionalEmblem} alt="Lambang Daerah Istimewa Yogyakarta" className="school-letterhead-region" />
        <div className="school-letterhead-agencies">
          <p className="school-letterhead-government">PEMERINTAH DAERAH DAERAH ISTIMEWA YOGYAKARTA</p>
          <p className="school-letterhead-agency">DINAS PENDIDIKAN, PEMUDA DAN OLAHRAGA</p>
          <p className="school-letterhead-agency">BALAI PENDIDIKAN MENENGAH KAB. KULON PROGO</p>
          <p className="school-letterhead-name">SMAN 1 SENTOLO</p>
        </div>
        <img src={schoolEmblem} alt="Lambang SMAN 1 Sentolo" className="school-letterhead-school" />
      </div>
      <p className="school-letterhead-contact">Alamat : Jl. Sentolo – Muntilan Km 1, Sentolo, Kulon Progo, Kode Pos 55664 Telepon (0274) 7723569</p>
      <p className="school-letterhead-contact">Website : <span className="school-letterhead-link">https://smanegeri1sentolo.sch.id/</span> Email : <span className="school-letterhead-link">smasatusentolo@gmail.com</span></p>
      <img src={javaneseLettering} alt="Aksara Jawa pada kop surat sekolah" className="school-letterhead-javanese" />
    </header>
  );
}
