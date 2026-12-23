import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import type { Party, PartyType } from '../types/models';
import type { PartyInput } from '../store/stateActions';

interface PartyModalProps {
  open: boolean;
  editingParty: Party | null;
  defaultType?: PartyType;
  onClose: () => void;
  onSave: (input: PartyInput) => void;
}

export function PartyModal({
  open,
  editingParty,
  defaultType = 'customer',
  onClose,
  onSave,
}: PartyModalProps) {
  const [type, setType] = useState<PartyType>(defaultType);
  const [accountNo, setAccountNo] = useState('');
  const [name, setName] = useState('');
  const [urduName, setUrduName] = useState('');
  const [contactPerson, setContactPerson] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [address, setAddress] = useState('');
  const [city, setCity] = useState('Gujranwala');
  const [openingBalance, setOpeningBalance] = useState('0');
  const [creditLimit, setCreditLimit] = useState('0');
  const [creditTermsDays, setCreditTermsDays] = useState('0');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    if (editingParty) {
      setType(editingParty.type);
      setAccountNo(editingParty.accountNo);
      setName(editingParty.name);
      setUrduName(editingParty.urduName);
      setContactPerson(editingParty.contactPerson ?? '');
      setPhone(editingParty.phone);
      setEmail(editingParty.email ?? '');
      setAddress(editingParty.address);
      setCity(editingParty.city);
      setOpeningBalance(String(editingParty.openingBalance));
      setCreditLimit(String(editingParty.creditLimit ?? 0));
      setCreditTermsDays(String(editingParty.creditTermsDays ?? 0));
      setNotes(editingParty.notes ?? '');
    } else {
      setType(defaultType);
      setAccountNo('');
      setName('');
      setUrduName('');
      setContactPerson('');
      setPhone('');
      setEmail('');
      setAddress('');
      setCity('Gujranwala');
      setOpeningBalance('0');
      setCreditLimit('0');
      setCreditTermsDays('0');
      setNotes('');
    }
    setError('');
  }, [open, editingParty, defaultType]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Enter the customer or supplier name.');
      return;
    }
    const parsedOpening = Number(openingBalance);
    if (!Number.isFinite(parsedOpening)) {
      setError('Opening balance must be a valid number.');
      return;
    }
    const parsedCreditLimit = creditLimit.trim() === '' ? 0 : Number(creditLimit);
    if (!Number.isFinite(parsedCreditLimit) || parsedCreditLimit < 0) {
      setError('Credit limit must be zero or a positive number.');
      return;
    }
    const parsedTerms = creditTermsDays.trim() === '' ? 0 : Number(creditTermsDays);
    if (!Number.isFinite(parsedTerms) || parsedTerms < 0) {
      setError('Default terms must be zero or a positive number of days.');
      return;
    }
    onSave({
      id: editingParty?.id,
      accountNo,
      type,
      name,
      urduName,
      contactPerson,
      phone,
      email,
      address,
      city,
      openingBalance: parsedOpening,
      creditLimit: parsedCreditLimit,
      creditTermsDays: parsedTerms,
      notes,
    });
  };

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 dark:bg-slate-950/75"
      role="dialog"
      aria-modal="true"
      aria-labelledby="party-modal-title"
    >
      <div className="flex max-h-[90vh] w-full max-w-lg flex-col rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="flex shrink-0 items-center justify-between border-b border-slate-200 px-6 py-4 dark:border-slate-800">
          <h2 id="party-modal-title" className="text-base font-semibold text-slate-900 dark:text-slate-100">
            {editingParty
              ? `Edit ${editingParty.type === 'customer' ? 'Customer' : 'Supplier'} Profile`
              : 'Add Customer / Supplier'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close account form"
            className="rounded-md p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 overflow-y-auto p-6" noValidate>
          {error && (
            <div
              role="alert"
              className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300"
            >
              {error}
            </div>
          )}

          <div>
            <span className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
              Account Type
            </span>
            <div className="grid grid-cols-2 gap-2">
              {(['customer', 'supplier'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setType(t)}
                  className={`rounded-md border px-3 py-2 text-sm font-medium capitalize transition-colors ${
                    type === t
                      ? 'border-slate-900 bg-slate-900 text-white dark:border-slate-100 dark:bg-slate-100 dark:text-slate-900'
                      : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300 dark:hover:bg-slate-800'
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label
                htmlFor="party-name"
                className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Business / Party Name
              </label>
              <input
                id="party-name"
                type="text"
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Raees Treaders"
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-blue-500 dark:focus:ring-blue-500/20"
              />
            </div>
            <div>
              <label
                htmlFor="party-account-no"
                className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Account No.
              </label>
              <input
                id="party-account-no"
                type="text"
                value={accountNo}
                onChange={(e) => setAccountNo(e.target.value)}
                placeholder="Auto"
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-blue-500 dark:focus:ring-blue-500/20"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="party-urdu"
                className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Urdu Name (Optional)
              </label>
              <input
                id="party-urdu"
                type="text"
                dir="rtl"
                lang="ur"
                value={urduName}
                onChange={(e) => setUrduName(e.target.value)}
                placeholder="مثال: رئیس ٹریڈرز"
                className="font-urdu w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-blue-500 dark:focus:ring-blue-500/20"
              />
            </div>
            <div>
              <label
                htmlFor="party-contact-person"
                className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Contact Person / Owner
              </label>
              <input
                id="party-contact-person"
                type="text"
                value={contactPerson}
                onChange={(e) => setContactPerson(e.target.value)}
                placeholder="e.g. Haji Raees Ahmed"
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-blue-500 dark:focus:ring-blue-500/20"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="party-phone"
                className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Phone / WhatsApp
              </label>
              <input
                id="party-phone"
                type="text"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="0300-0000000"
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-blue-500 dark:focus:ring-blue-500/20"
              />
            </div>
            <div>
              <label
                htmlFor="party-city"
                className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                City
              </label>
              <input
                id="party-city"
                type="text"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-blue-500 dark:focus:ring-blue-500/20"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="party-email"
              className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Email Address (Optional — for direct PDF email)
            </label>
            <input
              id="party-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="e.g. accounts@customer.pk"
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-blue-500 dark:focus:ring-blue-500/20"
            />
          </div>

          <div>
            <label
              htmlFor="party-address"
              className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Address
            </label>
            <input
              id="party-address"
              type="text"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="Shop / Market address"
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-blue-500 dark:focus:ring-blue-500/20"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label
                htmlFor="party-opening"
                className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Opening Balance (Rs.)
              </label>
              <input
                id="party-opening"
                type="number"
                step="any"
                value={openingBalance}
                onChange={(e) => setOpeningBalance(e.target.value)}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 tabular-nums focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-blue-500 dark:focus:ring-blue-500/20"
              />
            </div>
            <div>
              <label
                htmlFor="party-credit-limit"
                className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Credit Limit (Rs.)
              </label>
              <input
                id="party-credit-limit"
                type="number"
                min="0"
                step="any"
                value={creditLimit}
                onChange={(e) => setCreditLimit(e.target.value)}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 tabular-nums focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-blue-500 dark:focus:ring-blue-500/20"
              />
            </div>
            <div>
              <label
                htmlFor="party-terms"
                className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Default Terms (Days)
              </label>
              <input
                id="party-terms"
                type="number"
                min="0"
                step="1"
                value={creditTermsDays}
                onChange={(e) => setCreditTermsDays(e.target.value)}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 tabular-nums focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-blue-500 dark:focus:ring-blue-500/20"
              />
            </div>
          </div>
          <p className="-mt-2 text-xs text-slate-500 dark:text-slate-400">
            {type === 'customer'
              ? 'Opening: positive = receivable. Set Credit Limit to 0 for no limit.'
              : 'Opening: positive = payable to supplier. Terms are used as reference.'}
          </p>

          <div>
            <label
              htmlFor="party-notes"
              className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Profile Notes (Optional)
            </label>
            <textarea
              id="party-notes"
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Delivery preferences, payment schedule, or special rates..."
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
              className="rounded-md bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500"
            >
              {editingParty ? 'Save Changes' : 'Save Account'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
