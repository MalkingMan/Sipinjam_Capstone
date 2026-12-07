import { AlertTriangle } from 'lucide-react';
import { useCallback, useRef, useState } from 'react';
import { useAccessibleDialog } from '../useAccessibleDialog';

interface ConfirmDialogProps {
  isOpen: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  destructive?: boolean;
  error?: string;
  onCancel: () => void;
  onConfirm: () => void | Promise<unknown>;
}

export default function ConfirmDialog({ isOpen, title, description, confirmLabel, destructive = false, error, onCancel, onConfirm }: ConfirmDialogProps) {
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const closeDialog = useCallback(() => { if (!inFlight.current) onCancel(); }, [onCancel]);
  const dialogRef = useAccessibleDialog<HTMLDivElement>(isOpen, closeDialog);
  if (!isOpen) return null;
  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-gray-900/50 p-4" onMouseDown={(event) => event.target === event.currentTarget && closeDialog()}>
      <div ref={dialogRef} tabIndex={-1} className="w-full max-w-sm rounded-2xl border border-gray-200 bg-white p-5 shadow-xl" role="dialog" aria-modal="true" aria-labelledby="confirm-dialog-title" aria-describedby="confirm-dialog-description">
        <div className="flex gap-3">
          <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${destructive ? 'bg-red-50 text-red-600' : 'bg-amber-50 text-amber-700'}`}>
            <AlertTriangle className="h-4 w-4" />
          </div>
          <div>
            <h2 id="confirm-dialog-title" className="text-sm font-semibold text-gray-900">{title}</h2>
            <p id="confirm-dialog-description" className="mt-1 text-xs leading-relaxed text-gray-600">{description}</p>
          </div>
        </div>
        {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <button type="button" disabled={busy} onClick={closeDialog} className="min-h-11 rounded-lg border border-gray-200 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50">Batal</button>
          <button disabled={busy} onClick={async () => { if (inFlight.current) return; inFlight.current = true; setBusy(true); try { await onConfirm(); } finally { inFlight.current = false; setBusy(false); } }} className={`min-h-11 rounded-lg px-4 py-2 text-sm font-medium text-white ${destructive ? 'bg-red-600 hover:bg-red-700' : 'bg-[#334155] hover:bg-[#1E293B]'}`}>{busy ? 'Menyimpan…' : confirmLabel}</button>
        </div>
      </div>
    </div>
  );
}
