const schoolLogoUrl = new URL('../../Logo.png', import.meta.url).href;

export default function SchoolIdentity() {
  return (
    <span className="sip-identity">
      <img src={schoolLogoUrl} alt="" width={36} height={36} />
      <span>
        <strong>SiPinjam</strong>
        <small>SMAN 1 Sentolo</small>
      </span>
    </span>
  );
}
