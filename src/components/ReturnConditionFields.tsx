import { jumlahPengembalian, kondisiLabels, kondisiRusak, tanpaKerusakan, type JumlahKerusakan } from '../returnConditions';

interface ReturnConditionFieldsProps {
  nama: string;
  jumlah: number;
  kerusakan?: JumlahKerusakan;
  onChange: (value: JumlahKerusakan) => void;
}

export default function ReturnConditionFields({ nama, jumlah, kerusakan = tanpaKerusakan, onChange }: ReturnConditionFieldsProps) {
  const counts = jumlahPengembalian(jumlah, kerusakan);
  const inputClass = 'mt-1 min-h-11 w-full min-w-0 rounded-lg border border-[#D9DFE7] bg-white px-3 text-sm font-normal';
  return (
    <fieldset className="min-w-0 space-y-2">
      <legend className="mb-1 text-sm font-semibold text-[#172841]">{nama} <span className="sip-muted block font-normal">Jumlah dipinjam · {jumlah} unit</span></legend>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 md:grid-cols-4">
        <div className="text-sm font-medium text-[#172841]">
          <span>Baik (otomatis)</span>
          <output aria-label="Baik (otomatis)" className="mt-1 flex min-h-11 items-center px-3 text-base font-semibold tabular-nums">
            {counts?.baik ?? '—'}
          </output>
        </div>
        {kondisiRusak.map(key => (
          <label key={key} className="text-sm font-medium text-[#172841]">
            {kondisiLabels[key]}
            <input
              type="number"
              min={0}
              max={jumlah}
              step={1}
              value={kerusakan[key]}
              onChange={event => onChange({ ...kerusakan, [key]: Number(event.target.value) })}
              aria-invalid={!counts}
              className={inputClass}
            />
          </label>
        ))}
      </div>
      {!counts && <p className="text-sm text-red-700" role="alert">Masukkan bilangan bulat dari 0 dengan total maksimal {jumlah} unit.</p>}
    </fieldset>
  );
}
