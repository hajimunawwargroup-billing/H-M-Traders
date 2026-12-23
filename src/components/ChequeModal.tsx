import React, { useEffect, useMemo, useState } from 'react';
import { Landmark, X } from 'lucide-react';
import type { ChequeDirection, Party } from '../types/models';
import type { ChequeInput } from '../store/stateActions';
import { calculateDueDate, getTodayIso } from '../utils/calculations';

interface ChequeModalProps {
  parties: Party[];
  defaultPartyId?: string;
  defaultDirection?: ChequeDirection;
  onSave: (input: ChequeInput) => void;
  onClose: () => void;
}

const COMMON_BANKS = [
  'Meezan Bank',
  'HBL (Habib Bank)',
  'UBL (United Bank)',
  'MCB Bank',
  'Allied Bank (ABL)',
  'Bank Alfalah',
  'Faysal Bank',
  'Bank Al-Habib',
  'Askari Bank',
  'NBP',
];

export const ChequeModal: React.FC<ChequeModalProps> = ({
  parties,
  defaultPartyId,
  defaultDirection = 'received',
  onSave,
  onClose,
}) => {
  const initialParty = parties.find((p) => p.id === defaultPartyId);
  const [direction, setDirection] = useState<ChequeDirection>(
    initialParty ? (initialParty.type === 'supplier' ? 'issued' : 'received') : defaultDirection,
  );
  const filteredParties = useMemo(
    () =>
      parties.filter((p) =>
        direction === 'received' ? p.type === 'customer' : p.type === 'supplier',
      ),
    [parties, direction],
  );

  const [partyId, setPartyId] = useState(
    defaultPartyId || filteredParties[0]?.id || parties[0]?.id || '',
  );
  const [chequeNo, setChequeNo] = useState('');
  const [bankName, setBankName] = useState('Meezan Bank');
  const [amount, setAmount] = useState('');
  const [issueDate, setIssueDate] = useState(getTodayIso());
  const [dueDate, setDueDate] = useState(calculateDueDate(getTodayIso(), 7));
  const [remarks, setRemarks] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!filteredParties.some((p) => p.id === partyId)) {
      setPartyId(filteredParties[0]?.id ?? '');
    }
  }, [filteredParties, partyId]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const numericAmount = Number(amount);
    if (!partyId) {
      setError('Select a customer or supplier.');
      return;
    }
    if (!chequeNo.trim()) {
      setError('Enter the cheque number.');
      return;
    }
    if (!bankName.trim()) {
      setError('Enter the bank name.');
      return;
    }
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      setError('Enter a valid cheque amount greater than 0.');
      return;
    }

    onSave({
      chequeNo: chequeNo.trim(),
      bankName: bankName.trim(),
      partyId,
      direction,
      amount: numericAmount,
      issueDate,
      dueDate: dueDate || issueDate,
      remarks: remarks.trim(),
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cheque-modal-title"
    >
      <div className="flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#6D1B18]/10 text-[#6D1B18] dark:bg-amber-500/15 dark:text-amber-300">
              <Landmark className="h-4.5 w-4.5" />
            </div>
            <div>
              <h2
                id="cheque-modal-title"
                className="text-base font-bold text-slate-900 dark:text-slate-100"
              >
                Record Post-Dated Cheque (PDC)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Tracked as Pending until cleared in bank
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close cheque modal"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 overflow-y-auto p-5">
          {/* Direction toggle */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setDirection('received')}
              className={`rounded-lg border px-3 py-2 text-xs font-semibold transition-colors ${
                direction === 'received'
                  ? 'border-emerald-600 bg-emerald-50 text-emerald-800 dark:border-emerald-500 dark:bg-emerald-950/50 dark:text-emerald-300'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-400'
              }`}
            >
              Received (Customer)
            </button>
            <button
              type="button"
              onClick={() => setDirection('issued')}
              className={`rounded-lg border px-3 py-2 text-xs font-semibold transition-colors ${
                direction === 'issued'
                  ? 'border-amber-600 bg-amber-50 text-amber-800 dark:border-amber-500 dark:bg-amber-950/50 dark:text-amber-300'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-400'
              }`}
            >
              Issued (Supplier)
            </button>
          </div>

          {/* Party select */}
          <div>
            <label
              htmlFor="cheque-party"
              className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300"
            >
              {direction === 'received' ? 'Customer' : 'Supplier'}
            </label>
            <select
              id="cheque-party"
              value={partyId}
              onChange={(e) => setPartyId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#6D1B18] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            >
              {filteredParties.length === 0 ? (
                <option value="">No matching accounts</option>
              ) : (
                filteredParties.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} {p.accountNo ? `(#${p.accountNo})` : ''}
                  </option>
                ))
              )}
            </select>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="cheque-number"
                className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                Cheque No.
              </label>
              <input
                id="cheque-number"
                type="text"
                placeholder="e.g. 884512"
                value={chequeNo}
                onChange={(e) => setChequeNo(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 focus:border-[#6D1B18] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div>
              <label
                htmlFor="cheque-bank"
                className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                Bank Name
              </label>
              <input
                id="cheque-bank"
                type="text"
                list="pk-banks-list"
                placeholder="e.g. Meezan Bank"
                value={bankName}
                onChange={(e) => setBankName(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#6D1B18] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
              <datalist id="pk-banks-list">
                {COMMON_BANKS.map((bank) => (
                  <option key={bank} value={bank} />
                ))}
              </datalist>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label
                htmlFor="cheque-amount"
                className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                Amount (Rs.)
              </label>
              <input
                id="cheque-amount"
                type="number"
                min="1"
                step="0.01"
                placeholder="0.00"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 focus:border-[#6D1B18] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
            <div>
              <label
                htmlFor="cheque-issue-date"
                className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                {direction === 'received' ? 'Received Date' : 'Issue Date'}
              </label>
              <input
                id="cheque-issue-date"
                type="date"
                value={issueDate}
                onChange={(e) => setIssueDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-[#6D1B18] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
            <div>
              <label
                htmlFor="cheque-due-date"
                className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                Clearing / Due Date
              </label>
              <input
                id="cheque-due-date"
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-[#6D1B18] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="cheque-remarks"
              className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300"
            >
              Remarks (Optional)
            </label>
            <input
              id="cheque-remarks"
              type="text"
              placeholder="e.g. Against Inv #11"
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#6D1B18] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>

          {error && (
            <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
              {error}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-lg bg-[#6D1B18] px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-[#581512]"
            >
              Save Pending Cheque
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
