import { jumlahPengembalian, kondisiLabels, kondisiRusak, tanpaKerusakan, type JumlahKerusakan } from '../returnConditions';

interface ReturnConditionFieldsProps {
  nama: string;
  jumlah: number;
  kerusakan?: JumlahKerusakan;
  onChange: (value: JumlahKerusakan) => void;
}

export default function ReturnConditionFields({ nama, jumlah, kerusakan = tanpaKerusakan, onChange }: ReturnConditionFieldsProps) {
  const counts = jumlahPengembalian(jumlah, kerusakan);
  return (
    <fieldset className="min-w-0 space-y-2">
      <legend className="text-sm font-semibold text-gray-800">{nama} <span className="font-normal text-gray-500">×{jumlah} unit</span></legend>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        {kondisiRusak.map(key => (
          <label key={key} className="text-xs font-medium text-gray-700">
            {kondisiLabels[key]}
            <input
              type="number"
              min={0}
              max={jumlah}
              step={1}
              value={kerusakan[key]}
              onChange={event => onChange({ ...kerusakan, [key]: Number(event.target.value) })}
              aria-invalid={!counts}
              className="mt-1 min-h-11 w-full rounded-lg border border-gray-300 bg-white px-2 text-sm"
            />
          </label>
        ))}
      </div>
      {counts
        ? <p className="text-xs text-gray-600">Baik {counts.baik} unit. Rusak berat dan hilang mengurangi stok.</p>
        : <p className="text-xs text-red-700" role="alert">Masukkan bilangan bulat dari 0 dengan total maksimal {jumlah} unit.</p>}
    </fieldset>
  );
}
