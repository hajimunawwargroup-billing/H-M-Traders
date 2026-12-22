import { useEffect, useState } from 'react';
import { RotateCcw, Upload, X } from 'lucide-react';
import type { CompanyProfile } from '../types/models';
import { DEFAULT_LETTERHEAD_PATH } from '../store/seedData';
import { BrandLogo } from './BrandLogo';

interface SettingsModalProps {
  open: boolean;
  company: CompanyProfile;
  onClose: () => void;
  onSave: (company: CompanyProfile) => void;
  onRequestReset: () => void;
}

const MAX_IMAGE_BYTES = 1024 * 1024; // 1 MB to keep localStorage fast & reliable

export function SettingsModal({
  open,
  company,
  onClose,
  onSave,
  onRequestReset,
}: SettingsModalProps) {
  const [form, setForm] = useState<CompanyProfile>(company);
  const [uploadError, setUploadError] = useState('');

  useEffect(() => {
    if (open) {
      setForm(company);
      setUploadError('');
    }
  }, [open, company]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const handleImageUpload = (
    e: React.ChangeEvent<HTMLInputElement>,
    field: 'logoDataUrl' | 'letterheadDataUrl',
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setUploadError('Please select a valid image file (PNG, JPG, or WebP).');
      e.target.value = '';
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      setUploadError('Image must be under 1 MB so browser storage remains fast and reliable.');
      e.target.value = '';
      return;
    }
    setUploadError('');
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setForm((prev) => ({ ...prev, [field]: reader.result as string }));
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave(form);
  };

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 dark:bg-slate-950/75"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
    >
      <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 dark:border-slate-800">
          <h2 id="settings-modal-title" className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Company &amp; Invoice Settings
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="rounded-md p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-6">
          {uploadError && (
            <div
              role="alert"
              className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300"
            >
              {uploadError}
            </div>
          )}

          {/* Invoice Letterhead Banner */}
          <div className="space-y-2 rounded-md border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-800/50">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                Invoice Letterhead Banner
              </span>
              <div className="flex items-center gap-2">
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800">
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  Replace Banner
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => handleImageUpload(e, 'letterheadDataUrl')}
                    className="sr-only"
                  />
                </label>
                {form.letterheadDataUrl !== DEFAULT_LETTERHEAD_PATH && (
                  <button
                    type="button"
                    onClick={() =>
                      setForm((prev) => ({ ...prev, letterheadDataUrl: DEFAULT_LETTERHEAD_PATH }))
                    }
                    className="text-xs font-medium text-blue-700 hover:underline dark:text-blue-400"
                  >
                    Use Default
                  </button>
                )}
              </div>
            </div>
            {form.letterheadDataUrl && (
              <img
                src={form.letterheadDataUrl}
                alt="Invoice letterhead preview"
                referrerPolicy="no-referrer"
                className="w-full rounded border border-slate-200 bg-white p-1 dark:border-slate-700"
              />
            )}
          </div>

          {/* Sidebar Logo */}
          <div className="flex items-center gap-4">
            <BrandLogo logoDataUrl={form.logoDataUrl} size="md" />
            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800">
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                Upload Sidebar Logo
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => handleImageUpload(e, 'logoDataUrl')}
                  className="sr-only"
                />
              </label>
              {form.logoDataUrl && (
                <button
                  type="button"
                  onClick={() => setForm((prev) => ({ ...prev, logoDataUrl: null }))}
                  className="text-xs font-medium text-red-700 hover:underline dark:text-red-400"
                >
                  Remove
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="co-name"
                className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Business Name
              </label>
              <input
                id="co-name"
                type="text"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-blue-500 dark:focus:ring-blue-500/20"
              />
            </div>
            <div>
              <label
                htmlFor="co-tagline"
                className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Tagline / Dealership
              </label>
              <input
                id="co-tagline"
                type="text"
                value={form.tagline}
                onChange={(e) => setForm({ ...form, tagline: e.target.value })}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-blue-500 dark:focus:ring-blue-500/20"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="co-phones"
                className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Contact Numbers
              </label>
              <input
                id="co-phones"
                type="text"
                value={form.phones}
                onChange={(e) => setForm({ ...form, phones: e.target.value })}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-blue-500 dark:focus:ring-blue-500/20"
              />
            </div>
            <div>
              <label
                htmlFor="co-address"
                className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Head Office Address
              </label>
              <input
                id="co-address"
                type="text"
                value={form.address}
                onChange={(e) => setForm({ ...form, address: e.target.value })}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-blue-500 dark:focus:ring-blue-500/20"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="co-prep-name"
                className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Prepared By Name (Above Line)
              </label>
              <input
                id="co-prep-name"
                type="text"
                value={form.preparedByName}
                onChange={(e) => setForm({ ...form, preparedByName: e.target.value })}
                placeholder="e.g. MIAN ANAS SHAHBAZ MUNAWAR"
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-blue-500 dark:focus:ring-blue-500/20"
              />
            </div>
            <div>
              <label
                htmlFor="co-appr-name"
                className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Approved By Name (Optional)
              </label>
              <input
                id="co-appr-name"
                type="text"
                value={form.approvedByName}
                onChange={(e) => setForm({ ...form, approvedByName: e.target.value })}
                placeholder="Blank by default"
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-blue-500 dark:focus:ring-blue-500/20"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label
                htmlFor="co-terms"
                className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Default Term Days
              </label>
              <input
                id="co-terms"
                type="number"
                min="0"
                value={form.defaultTermsDays}
                onChange={(e) =>
                  setForm({ ...form, defaultTermsDays: Number(e.target.value) || 0 })
                }
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 tabular-nums focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-blue-500 dark:focus:ring-blue-500/20"
              />
            </div>
            <div>
              <label
                htmlFor="co-prep"
                className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Left Signature Label
              </label>
              <input
                id="co-prep"
                type="text"
                value={form.preparedByLabel}
                onChange={(e) => setForm({ ...form, preparedByLabel: e.target.value })}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-blue-500 dark:focus:ring-blue-500/20"
              />
            </div>
            <div>
              <label
                htmlFor="co-appr"
                className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Right Signature Label
              </label>
              <input
                id="co-appr"
                type="text"
                value={form.approvedByLabel}
                onChange={(e) => setForm({ ...form, approvedByLabel: e.target.value })}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-blue-500 dark:focus:ring-blue-500/20"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4 dark:border-slate-800">
            <button
              type="button"
              onClick={onRequestReset}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-red-700 dark:text-slate-400 dark:hover:text-red-400"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Reset Sample Data
            </button>
            <div className="flex items-center gap-2">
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
                Save Settings
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
