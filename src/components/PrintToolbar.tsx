import { ArrowLeft, Printer } from 'lucide-react';
import SchoolIdentity from './SchoolIdentity';

export default function PrintToolbar({ title, onBack, onPrint }: {
  title: string;
  onBack: () => void;
  onPrint: () => void;
}) {
  return (
    <>
      <header className="sip-auth-header font-sans print:hidden">
        <div className="sip-masthead-inner"><SchoolIdentity /></div>
      </header>
      <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-2 px-4 pt-5 font-sans print:hidden">
        <button type="button" onClick={onBack} className="sip-button-link"><ArrowLeft size={17} aria-hidden="true" /> Kembali</button>
        <h1 className="order-first w-full text-xl font-bold sm:order-none sm:w-auto">{title}</h1>
        <button type="button" onClick={onPrint} className="sip-button"><Printer size={17} aria-hidden="true" /> Cetak / Simpan PDF</button>
      </div>
    </>
  );
}
