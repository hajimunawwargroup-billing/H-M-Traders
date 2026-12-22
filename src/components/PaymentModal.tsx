import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import type { Party, PaymentMode } from '../types/models';
import type { PaymentInput } from '../store/stateActions';
import { formatCurrency, getTodayIso } from '../utils/calculations';

interface PaymentModalProps {
  open: boolean;
  parties: Party[];
  balancesById: Record<string, number>;
  initialPartyId?: string | null;
  onClose: () => void;
  onSave: (input: PaymentInput) => void;
}

const MODES: PaymentMode[] = ['Cash', 'Bank Transfer', 'Cheque'];

export function PaymentModal({
  open,
  parties,
  balancesById,
  initialPartyId,
  onClose,
  onSave,
}: PaymentModalProps) {
  const [partyId, setPartyId] = useState('');
  const [date, setDate] = useState(getTodayIso());
  const [amount, setAmount] = useState('');
  const [mode, setMode] = useState<PaymentMode>('Cash');
  const [reference, setReference] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setPartyId(initialPartyId || parties[0]?.id || '');
    setDate(getTodayIso());
    setAmount('');
    setMode('Cash');
    setReference('');
    setNotes('');
    setError('');
  }, [open, initialPartyId, parties]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const selectedParty = parties.find((p) => p.id === partyId);
  const currentBalance = partyId ? balancesById[partyId] ?? 0 : 0;
  const isReceipt = selectedParty?.type !== 'supplier';

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!partyId) {
      setError('Please select a customer or supplier.');
      return;
    }
    const parsedAmount = Number(amount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setError('Enter a valid amount greater than zero.');
      return;
    }
    onSave({
      partyId,
      date,
      amount: parsedAmount,
      mode,
      reference,
      notes,
    });
  };

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 dark:bg-slate-950/75"
      role="dialog"
      aria-modal="true"
      aria-labelledby="payment-modal-title"
    >
      <div className="w-full max-w-md rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 dark:border-slate-800">
          <h2 id="payment-modal-title" className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Record Payment / Receipt
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close payment modal"
            className="rounded-md p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-6" noValidate>
          {error && (
            <div
              role="alert"
              className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300"
            >
              {error}
            </div>
          )}

          <div>
            <label
              htmlFor="pay-party"
              className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Account (Customer / Supplier)
            </label>
            <select
              id="pay-party"
              value={partyId}
              onChange={(e) => setPartyId(e.target.value)}
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-blue-500 dark:focus:ring-blue-500/20"
            >
              <option value="">Select account...</option>
              {parties.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.type === 'customer' ? 'Customer' : 'Supplier'})
                </option>
              ))}
            </select>
            {selectedParty && (
              <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-400">
                Current {isReceipt ? 'receivable' : 'payable'}:{' '}
                <span className="font-mono font-semibold text-slate-900 tabular-nums dark:text-slate-100">
                  {formatCurrency(currentBalance)}
                </span>
              </p>
            )}
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="pay-amount"
                className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Amount (Rs.)
              </label>
              <input
                id="pay-amount"
                type="number"
                min="0"
                step="any"
                autoFocus
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0"
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 tabular-nums placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-blue-500 dark:focus:ring-blue-500/20"
              />
            </div>

            <div>
              <label
                htmlFor="pay-date"
                className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Date
              </label>
              <input
                id="pay-date"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-blue-500 dark:focus:ring-blue-500/20"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="pay-mode"
                className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Mode
              </label>
              <select
                id="pay-mode"
                value={mode}
                onChange={(e) => setMode(e.target.value as PaymentMode)}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-blue-500 dark:focus:ring-blue-500/20"
              >
                {MODES.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="pay-ref"
                className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Reference / Slip No.
              </label>
              <input
                id="pay-ref"
                type="text"
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                placeholder="Optional"
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-blue-500 dark:focus:ring-blue-500/20"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="pay-notes"
              className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Notes
            </label>
            <input
              id="pay-notes"
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={isReceipt ? 'e.g. Received against invoice' : 'e.g. Paid via Meezan Bank'}
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-blue-500 dark:focus:ring-blue-500/20"
            />
          </div>

          <div className="flex items-center justify-end gap-3 border-t border-slate-200 pt-4 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-md bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800 whitespace-nowrap dark:bg-blue-600 dark:hover:bg-blue-500"
            >
              {isReceipt ? 'Save Receipt' : 'Save Payment'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
