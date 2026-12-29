import { useCallback, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertTriangle,
  BookOpen,
  Database,
  Download,
  FileSpreadsheet,
  Globe,
  HelpCircle,
  KeyRound,
  Loader2,
  Lock,
  Percent,
  Phone,
  Server,
  ShieldAlert,
  Trash2,
  Upload,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type { AppState, CompanyProfile, StaffDepartmentRole, UserProfile } from '../types/models';
import { HOSTING_METADATA } from '../firebase';
import { DEFAULT_LETTERHEAD_PATH, DEFAULT_LOGO_PATH } from '../store/seedData';
import {
  createStaffAccount,
  hasPasswordProvider,
  listWorkspaceUsers,
  reauthenticateCurrentUser,
  sendPasswordReset,
  setStaffActiveStatus,
  setStaffDepartmentRole,
  setStaffViewAllPermission,
} from '../store/firebaseUsers';
import {
  exportFullFirestoreBackup,
} from '../store/firestoreAdminOps';
import {
  isValidPin,
  normalizeMaxStaffDiscount,
  verifyOwnerPin,
} from '../utils/accessControl';
import { isStaffRole } from '../utils/adminWhitelist';
import { RolePill } from './ApprovalBadge';
import {
  validateFirestoreBackupJson,
  type ValidatedBackupResult,
} from '../utils/firestoreBackupCodec';
import { getTodayIso } from '../utils/calculations';
import type { UsePWAInstallResult } from '../hooks/usePWAInstall';
import { BrandLogo } from './BrandLogo';
import { PWAInstallButton } from './PWAInstallButton';

interface SettingsModalProps {
  open: boolean;
  company: CompanyProfile;
  appState: AppState;
  pwa: UsePWAInstallResult;
  cloudUser: User | null;
  userProfile: UserProfile | null;
  activeWorkspaceId: string | null;
  onClose: () => void;
  onSave: (company: CompanyProfile) => void;
  onRestoreValidatedBackup: (validated: Extract<ValidatedBackupResult, { ok: true }>) => Promise<void>;
  onWipeDemoData: () => Promise<void>;
  onClearAllProducts?: () => void;
  onRequestReset?: () => void;
  onOpenQuickStartGuide: () => void;
  onToast: (message: string, tone?: 'success' | 'error') => void;
}

type SettingsTab = 'company' | 'users' | 'backup' | 'support';

const MAX_IMAGE_BYTES = 1024 * 1024; // 1 MB to keep localStorage fast & reliable

export function SettingsModal({
  open,
  company,
  appState,
  pwa,
  cloudUser,
  userProfile,
  activeWorkspaceId,
  onClose,
  onSave,
  onRestoreValidatedBackup,
  onWipeDemoData,
  onClearAllProducts,
  onOpenQuickStartGuide,
  onToast,
}: SettingsModalProps) {
  const [activeTab, setActiveTab] = useState<SettingsTab>('company');
  const [form, setForm] = useState<CompanyProfile>(company);
  const [uploadError, setUploadError] = useState('');

  // Staff Management state
  const [workspaceUsers, setWorkspaceUsers] = useState<UserProfile[]>([]);
  const [usersLoading, setUsersLoading] = useState(false);
  const [staffName, setStaffName] = useState('');
  const [staffEmail, setStaffEmail] = useState('');
  const [staffPassword, setStaffPassword] = useState('');
  const [staffRole, setStaffRole] = useState<StaffDepartmentRole>('shop');
  const [staffBusy, setStaffBusy] = useState(false);
  const [staffActionUid, setStaffActionUid] = useState<string | null>(null);
  const [staffMessage, setStaffMessage] = useState('');

  // Backup & Restore state
  const [backupBusy, setBackupBusy] = useState(false);
  const [pendingRestore, setPendingRestore] = useState<Extract<ValidatedBackupResult, { ok: true }> | null>(null);
  const [restoreConfirmText, setRestoreConfirmText] = useState('');

  // Wipe Demo Data state (requires Admin Firebase re-auth + double confirmation)
  const [wipeStep, setWipeStep] = useState<'idle' | 'confirm'>('idle');
  const [wipePassword, setWipePassword] = useState('');
  const [wipeConfirmText, setWipeConfirmText] = useState('');
  const [wipeBusy, setWipeBusy] = useState(false);

  // Clear All Products protected confirmation (requires typing DELETE + 4-digit Owner PIN)
  const [clearProductsOpen, setClearProductsOpen] = useState(false);
  const [clearProductsText, setClearProductsText] = useState('');
  const [clearProductsPin, setClearProductsPin] = useState('');

  const isCloudAdmin = Boolean(cloudUser && activeWorkspaceId && userProfile?.role === 'admin');
  const needsPasswordForReauth = hasPasswordProvider(cloudUser);

  const loadUsers = useCallback(async () => {
    if (!activeWorkspaceId || !cloudUser) return;
    setUsersLoading(true);
    try {
      const list = await listWorkspaceUsers(activeWorkspaceId);
      setWorkspaceUsers(list);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Could not load staff accounts.');
    } finally {
      setUsersLoading(false);
    }
  }, [activeWorkspaceId, cloudUser]);

  useEffect(() => {
    if (open) {
      setForm({
        ...company,
        maxStaffDiscountPercent: normalizeMaxStaffDiscount(company.maxStaffDiscountPercent),
      });
      setUploadError('');
      setStaffMessage('');
      setPendingRestore(null);
      setRestoreConfirmText('');
      setWipeStep('idle');
      setWipePassword('');
      setWipeConfirmText('');
      setClearProductsOpen(false);
      setClearProductsText('');
      setClearProductsPin('');
    }
  }, [open, company]);

  useEffect(() => {
    if (open && activeTab === 'users' && isCloudAdmin) {
      void loadUsers();
    }
  }, [open, activeTab, isCloudAdmin, loadUsers]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !wipeBusy && !backupBusy && !staffBusy) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose, wipeBusy, backupBusy, staffBusy]);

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

  const handleDownloadFullBackup = async () => {
    setUploadError('');
    setBackupBusy(true);
    try {
      const result = await exportFullFirestoreBackup(activeWorkspaceId, appState);
      onToast(
        `Backup downloaded: ${result.filename} (${result.totalDocs} records · ${
          result.source === 'firestore' ? 'Cloud Firestore' : 'Local'
        })`,
      );
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Could not export backup.');
    } finally {
      setBackupBusy(false);
    }
  };

  const handleSelectRestoreFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      const result = validateFirestoreBackupJson(text);
      if (!result.ok) {
        setUploadError(result.error);
        setPendingRestore(null);
        return;
      }
      setUploadError('');
      setPendingRestore(result);
      setRestoreConfirmText('');
    };
    reader.onerror = () => {
      setUploadError('Could not read the selected backup file.');
    };
    reader.readAsText(file);
  };

  const handleConfirmRestore = async () => {
    if (!pendingRestore) return;
    if (restoreConfirmText.trim().toUpperCase() !== 'RESTORE') {
      setUploadError('Type RESTORE in the confirmation box to proceed.');
      return;
    }
    setUploadError('');
    setBackupBusy(true);
    try {
      await onRestoreValidatedBackup(pendingRestore);
      setPendingRestore(null);
      setRestoreConfirmText('');
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Backup restore failed.');
    } finally {
      setBackupBusy(false);
    }
  };

  const handleExecuteWipeDemoData = async () => {
    setUploadError('');
    if (wipeConfirmText.trim().toUpperCase() !== 'WIPE') {
      setUploadError('Type WIPE in uppercase to confirm permanent data deletion.');
      return;
    }

    setWipeBusy(true);
    try {
      // Require Firebase re-authentication when signed into Cloud Sync
      if (cloudUser) {
        await reauthenticateCurrentUser(needsPasswordForReauth ? wipePassword : undefined);
      }
      await onWipeDemoData();
      setWipeStep('idle');
      setWipePassword('');
      setWipeConfirmText('');
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Could not wipe demo data.');
    } finally {
      setWipeBusy(false);
    }
  };

  const handleCreateStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWorkspaceId) {
      setUploadError('Sign in with your Admin Cloud Sync account before creating Staff accounts.');
      return;
    }
    setUploadError('');
    setStaffMessage('');
    setStaffBusy(true);
    try {
      const created = await createStaffAccount({
        name: staffName,
        email: staffEmail,
        password: staffPassword,
        role: staffRole,
        workspaceId: activeWorkspaceId,
      });
      setStaffName('');
      setStaffEmail('');
      setStaffPassword('');
      setStaffRole('shop');
      setStaffMessage(`Staff account created for ${created.name} (${created.email}) as ${created.role.toUpperCase()}. Your Admin session stayed signed in.`);
      onToast(`Created Staff account: ${created.email}`);
      await loadUsers();
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Could not create Staff account.');
    } finally {
      setStaffBusy(false);
    }
  };

  const handleChangeStaffRole = async (target: UserProfile, nextRole: StaffDepartmentRole) => {
    if (target.role === 'admin' || target.role === nextRole) return;
    setUploadError('');
    setStaffActionUid(target.uid);
    try {
      await setStaffDepartmentRole(target.uid, nextRole);
      onToast(`${target.name} moved to ${nextRole.toUpperCase()} department`);
      await loadUsers();
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Could not update staff department.');
    } finally {
      setStaffActionUid(null);
    }
  };

  const handleToggleStaffActive = async (target: UserProfile) => {
    if (target.role === 'admin') return;
    setUploadError('');
    setStaffActionUid(target.uid);
    try {
      await setStaffActiveStatus(target.uid, !target.active);
      onToast(`${target.name} ${!target.active ? 'activated' : 'deactivated'}`);
      await loadUsers();
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Could not update staff status.');
    } finally {
      setStaffActionUid(null);
    }
  };

  const handleToggleStaffViewAll = async (target: UserProfile) => {
    if (target.role === 'admin') return;
    setUploadError('');
    setStaffActionUid(target.uid);
    const nextValue = !target.canViewAllRecords;
    try {
      await setStaffViewAllPermission(target.uid, nextValue);
      onToast(
        `${target.name}: ${nextValue ? 'View All Billing enabled' : 'Restricted to Own Records Only'}`,
      );
      await loadUsers();
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Could not update staff data scope.');
    } finally {
      setStaffActionUid(null);
    }
  };

  const handleSendStaffPasswordReset = async (target: UserProfile) => {
    if (!target.email) {
      setUploadError('This staff account does not have an email address.');
      return;
    }
    setUploadError('');
    setStaffActionUid(target.uid);
    try {
      await sendPasswordReset(target.email);
      setStaffMessage(`Password reset email sent to ${target.email}.`);
      onToast(`Reset email sent to ${target.email}`);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Could not send password reset email.');
    } finally {
      setStaffActionUid(null);
    }
  };

  const handleDownloadFullExcel = async () => {
    try {
      const { buildFullBusinessWorkbook, downloadWorkbook } = await import(
        '../utils/excelExport'
      );
      const today = getTodayIso();
      const wb = buildFullBusinessWorkbook(appState, today);
      downloadWorkbook(wb, `hm-traders-full-business-report-${today}.xlsx`);
    } catch (err) {
      onToast(
        err instanceof Error ? err.message : 'Failed to export full business Excel report.',
        'error',
      );
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValidPin(form.ownerPin || '')) {
      setUploadError('Owner PIN must be exactly 4 numeric digits (e.g. 1234).');
      return;
    }
    setUploadError('');
    onSave({
      ...form,
      ownerPin: form.ownerPin.trim(),
      maxStaffDiscountPercent: normalizeMaxStaffDiscount(form.maxStaffDiscountPercent),
    });
  };

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 dark:bg-slate-950/75"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
    >
      <div className="flex max-h-[92dvh] w-full max-w-2xl flex-col rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 dark:border-slate-800">
          <div>
            <h2 id="settings-modal-title" className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Admin Settings &amp; System Controls
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Company profile, staff access control, Firestore backup/wipe, and hosting details
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="rounded-md p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Settings Tab Bar */}
        <div
          className="flex flex-wrap gap-1 border-b border-slate-200 bg-slate-50/80 px-6 py-2 dark:border-slate-800 dark:bg-slate-950/60"
          role="tablist"
          aria-label="Settings sections"
        >
          {(
            [
              { id: 'company', label: 'Company & Billing' },
              { id: 'users', label: 'Users & Staff' },
              { id: 'backup', label: 'Backup, Wipe & Hosting' },
              { id: 'support', label: 'About / Support' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={activeTab === t.id}
              data-testid={`settings-tab-${t.id}`}
              onClick={() => {
                setActiveTab(t.id);
                setUploadError('');
              }}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                activeTab === t.id
                  ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                  : 'text-slate-600 hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-6">
          {uploadError && (
            <div
              role="alert"
              className="mb-4 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300"
            >
              {uploadError}
            </div>
          )}

          {/* TAB 1: COMPANY & BILLING */}
          {activeTab === 'company' && (
            <form onSubmit={handleSubmit} className="space-y-4">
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
                <BrandLogo logoDataUrl={form.logoDataUrl} size="lg" />
                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800">
                    <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                    Replace Logo
                    <input
                      type="file"
                      accept="image/*"
                      onChange={(e) => handleImageUpload(e, 'logoDataUrl')}
                      className="sr-only"
                    />
                  </label>
                  {form.logoDataUrl !== DEFAULT_LOGO_PATH && (
                    <button
                      type="button"
                      onClick={() => setForm((prev) => ({ ...prev, logoDataUrl: DEFAULT_LOGO_PATH }))}
                      className="text-xs font-medium text-blue-700 hover:underline dark:text-blue-400"
                    >
                      Use Default
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="co-name" className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Business Name
                  </label>
                  <input
                    id="co-name"
                    type="text"
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label htmlFor="co-tagline" className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Tagline / Dealership
                  </label>
                  <input
                    id="co-tagline"
                    type="text"
                    value={form.tagline}
                    onChange={(e) => setForm({ ...form, tagline: e.target.value })}
                    className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="co-phones" className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Contact Numbers
                  </label>
                  <input
                    id="co-phones"
                    type="text"
                    value={form.phones}
                    onChange={(e) => setForm({ ...form, phones: e.target.value })}
                    className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 focus:border-blue-700 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label htmlFor="co-address" className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Head Office Address
                  </label>
                  <input
                    id="co-address"
                    type="text"
                    value={form.address}
                    onChange={(e) => setForm({ ...form, address: e.target.value })}
                    className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="co-prep-name" className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Prepared By Name (Above Line)
                  </label>
                  <input
                    id="co-prep-name"
                    type="text"
                    value={form.preparedByName}
                    onChange={(e) => setForm({ ...form, preparedByName: e.target.value })}
                    placeholder="e.g. MIAN ANAS SHAHBAZ MUNAWAR"
                    className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label htmlFor="co-appr-name" className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Approved By Name (Optional)
                  </label>
                  <input
                    id="co-appr-name"
                    type="text"
                    value={form.approvedByName}
                    onChange={(e) => setForm({ ...form, approvedByName: e.target.value })}
                    placeholder="Blank by default"
                    className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <label htmlFor="co-terms" className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Default Terms (Days)
                  </label>
                  <input
                    id="co-terms"
                    type="number"
                    min="0"
                    value={form.defaultTermsDays}
                    onChange={(e) =>
                      setForm({ ...form, defaultTermsDays: Number(e.target.value) || 0 })
                    }
                    className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 tabular-nums focus:border-blue-700 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label htmlFor="co-opening-cash" className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Opening Cash (Rs.)
                  </label>
                  <input
                    id="co-opening-cash"
                    type="number"
                    step="any"
                    value={form.openingCashBalance ?? 0}
                    onChange={(e) =>
                      setForm({ ...form, openingCashBalance: Number(e.target.value) || 0 })
                    }
                    className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 tabular-nums focus:border-blue-700 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label
                    htmlFor="co-max-staff-disc"
                    className="mb-1.5 flex items-center gap-1 text-xs font-medium text-slate-700 dark:text-slate-300"
                  >
                    <Percent className="h-3 w-3 text-slate-500" aria-hidden="true" />
                    Max Staff Disc %
                  </label>
                  <input
                    id="co-max-staff-disc"
                    type="number"
                    min="0"
                    max="100"
                    step="any"
                    value={form.maxStaffDiscountPercent ?? 10}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        maxStaffDiscountPercent: normalizeMaxStaffDiscount(Number(e.target.value)),
                      })
                    }
                    className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 tabular-nums focus:border-blue-700 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label
                    htmlFor="co-owner-pin"
                    className="mb-1.5 flex items-center gap-1 text-xs font-medium text-slate-700 dark:text-slate-300"
                  >
                    <Lock className="h-3 w-3 text-slate-500" aria-hidden="true" />
                    Owner PIN
                  </label>
                  <input
                    id="co-owner-pin"
                    type="text"
                    inputMode="numeric"
                    maxLength={4}
                    value={form.ownerPin ?? '1234'}
                    onChange={(e) => {
                      const digits = e.target.value.replace(/\D/g, '').slice(0, 4);
                      setForm({ ...form, ownerPin: digits });
                    }}
                    placeholder="1234"
                    className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-sm tracking-widest text-slate-900 focus:border-blue-700 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="co-prep" className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Left Signature Label
                  </label>
                  <input
                    id="co-prep"
                    type="text"
                    value={form.preparedByLabel}
                    onChange={(e) => setForm({ ...form, preparedByLabel: e.target.value })}
                    className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label htmlFor="co-appr" className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Right Signature Label
                  </label>
                  <input
                    id="co-appr"
                    type="text"
                    value={form.approvedByLabel}
                    onChange={(e) => setForm({ ...form, approvedByLabel: e.target.value })}
                    className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
              </div>

              <PWAInstallButton pwa={pwa} variant="settings" />

              <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 pt-4 dark:border-slate-800">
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
            </form>
          )}

          {/* TAB 2: USERS & STAFF (ADMIN ONLY) */}
          {activeTab === 'users' && (
            <div className="space-y-5">
              <div className="rounded-md border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-800/40">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
                  <Users className="h-4 w-4 text-blue-700 dark:text-blue-400" aria-hidden="true" />
                  Role-Based Access Control (Firebase Auth + Firestore Rules)
                </div>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                  Assign every staff login to <strong>Market</strong>, <strong>Office</strong>, or{' '}
                  <strong>Shop</strong>. Entries submitted by staff wait in the Admin{' '}
                  <strong>Pending Approvals Queue</strong>. Maximum billing discount for staff is{' '}
                  <strong className="text-slate-900 dark:text-slate-200">
                    {normalizeMaxStaffDiscount(company.maxStaffDiscountPercent)}%
                  </strong>
                  . Deleting any record is strictly <strong>Admin-only</strong> (enforced in UI and
                  Firestore Security Rules).
                </p>
              </div>

              {!isCloudAdmin ? (
                <div className="rounded-md border border-amber-200 bg-amber-50/80 p-4 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
                  Sign in with your <strong>Admin Cloud Sync</strong> account (sidebar) to create and
                  manage individual Staff accounts in Firebase Authentication.
                </div>
              ) : (
                <>
                  {staffMessage && (
                    <div
                      role="status"
                      className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/50 dark:text-emerald-300"
                    >
                      {staffMessage}
                    </div>
                  )}

                  {/* Create Staff Account (Secondary App — never logs out Admin) */}
                  <form
                    onSubmit={handleCreateStaff}
                    className="space-y-3 rounded-md border border-slate-200 p-4 dark:border-slate-800"
                    noValidate
                  >
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                      <UserPlus className="h-4 w-4 text-blue-700 dark:text-blue-400" aria-hidden="true" />
                      Create New Staff Account (Admin stays logged in)
                    </div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                      <div>
                        <label htmlFor="staff-name" className="mb-1 block text-xs text-slate-600 dark:text-slate-400">
                          Full Name
                        </label>
                        <input
                          id="staff-name"
                          type="text"
                          value={staffName}
                          onChange={(e) => setStaffName(e.target.value)}
                          placeholder="e.g. Bilal Ahmed"
                          className="w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 focus:border-blue-700 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                        />
                      </div>
                      <div>
                        <label htmlFor="staff-role" className="mb-1 block text-xs text-slate-600 dark:text-slate-400">
                          Department Role
                        </label>
                        <select
                          id="staff-role"
                          value={staffRole}
                          onChange={(e) => setStaffRole(e.target.value as StaffDepartmentRole)}
                          className="w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 focus:border-blue-700 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                        >
                          <option value="shop">Shop Staff (Counter)</option>
                          <option value="market">Market Staff (Field)</option>
                          <option value="office">Office Staff (Back Office)</option>
                        </select>
                      </div>
                      <div>
                        <label htmlFor="staff-email" className="mb-1 block text-xs text-slate-600 dark:text-slate-400">
                          Staff Email
                        </label>
                        <input
                          id="staff-email"
                          type="email"
                          value={staffEmail}
                          onChange={(e) => setStaffEmail(e.target.value)}
                          placeholder="counter1@hmtraders.pk"
                          className="w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 focus:border-blue-700 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                        />
                      </div>
                      <div>
                        <label htmlFor="staff-pw" className="mb-1 block text-xs text-slate-600 dark:text-slate-400">
                          Initial Password
                        </label>
                        <input
                          id="staff-pw"
                          type="password"
                          value={staffPassword}
                          onChange={(e) => setStaffPassword(e.target.value)}
                          placeholder="Min 6 characters"
                          className="w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 focus:border-blue-700 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                        />
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Uses an isolated secondary Firebase session — your Admin login is never interrupted.
                      </p>
                      <button
                        type="submit"
                        disabled={staffBusy}
                        className="inline-flex items-center gap-1.5 rounded-md bg-blue-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-60 dark:bg-blue-600 dark:hover:bg-blue-500"
                      >
                        {staffBusy ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                        ) : (
                          <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        Create Staff Account
                      </button>
                    </div>
                  </form>

                  {/* Workspace User List */}
                  <div className="overflow-hidden rounded-md border border-slate-200 dark:border-slate-800">
                    <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-2.5 dark:border-slate-800 dark:bg-slate-800/50">
                      <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                        Workspace Accounts ({workspaceUsers.length})
                      </span>
                      <button
                        type="button"
                        onClick={() => void loadUsers()}
                        disabled={usersLoading}
                        className="text-xs font-medium text-blue-700 hover:underline dark:text-blue-400"
                      >
                        {usersLoading ? 'Refreshing…' : 'Refresh'}
                      </button>
                    </div>
                    {usersLoading && workspaceUsers.length === 0 ? (
                      <div className="p-6 text-center text-xs text-slate-500">Loading accounts…</div>
                    ) : workspaceUsers.length === 0 ? (
                      <div className="p-6 text-center text-xs text-slate-500">
                        No accounts found yet.
                      </div>
                    ) : (
                      <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                        {workspaceUsers.map((u) => {
                          const rowBusy = staffActionUid === u.uid;
                          const canViewAll = u.canViewAllRecords === true;
                          return (
                            <li
                              key={u.uid}
                              className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs"
                            >
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-semibold text-slate-900 dark:text-slate-100">
                                    {u.name}
                                  </span>
                                  <RolePill role={u.role} />
                                  {isStaffRole(u.role) && (
                                    <span
                                      className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                                        canViewAll
                                          ? 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950/70 dark:text-indigo-300'
                                          : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                                      }`}
                                    >
                                      {canViewAll ? 'View All Billing' : 'Own Records Only'}
                                    </span>
                                  )}
                                  {!u.active && (
                                    <span className="rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-red-800 dark:bg-red-950/70 dark:text-red-300">
                                      Disabled
                                    </span>
                                  )}
                                </div>
                                <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                                  {u.email}
                                </div>
                              </div>
                              {isStaffRole(u.role) && (
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <select
                                    aria-label={`Change department for ${u.name}`}
                                    disabled={rowBusy}
                                    value={u.role === 'staff' ? 'shop' : u.role}
                                    onChange={(e) =>
                                      void handleChangeStaffRole(
                                        u,
                                        e.target.value as StaffDepartmentRole,
                                      )
                                    }
                                    className="rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                                  >
                                    <option value="shop">Shop</option>
                                    <option value="market">Market</option>
                                    <option value="office">Office</option>
                                  </select>
                                  <button
                                    type="button"
                                    disabled={rowBusy}
                                    onClick={() => void handleToggleStaffViewAll(u)}
                                    title="Toggle whether this staff user can view all invoices/returns/payments/cheques or only their own"
                                    className={`rounded-md border px-2.5 py-1 text-[11px] font-semibold disabled:opacity-60 ${
                                      canViewAll
                                        ? 'border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 dark:border-indigo-900/60 dark:bg-indigo-950/40 dark:text-indigo-300'
                                        : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
                                    }`}
                                  >
                                    {canViewAll ? 'Set Own Only' : 'Allow View All'}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={rowBusy}
                                    onClick={() => void handleSendStaffPasswordReset(u)}
                                    title={`Send password reset link to ${u.email}`}
                                    className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                                  >
                                    <KeyRound className="h-3 w-3" aria-hidden="true" />
                                    Reset Email
                                  </button>
                                  <button
                                    type="button"
                                    disabled={rowBusy}
                                    onClick={() => void handleToggleStaffActive(u)}
                                    className={`rounded-md border px-2.5 py-1 text-[11px] font-semibold disabled:opacity-60 ${
                                      u.active
                                        ? 'border-red-200 bg-red-50 text-red-700 hover:bg-red-100 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300'
                                        : 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300'
                                    }`}
                                  >
                                    {u.active ? 'Deactivate' : 'Activate'}
                                  </button>
                                </div>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                </>
              )}
            </div>
          )}

          {/* TAB 3: BACKUP, WIPE DEMO DATA & HOSTING INFO */}
          {activeTab === 'backup' && (
            <div className="space-y-5">
              {/* Firestore Full Backup & Verified Restore */}
              <div className="space-y-3 rounded-md border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-800/40">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
                  <Database className="h-4 w-4 text-blue-700 dark:text-blue-400" aria-hidden="true" />
                  Firestore Full Backup &amp; Verified Restore (Admin Only)
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  Exports all core collections (Products, Parties, Sales Invoices, Returns,
                  Purchases, Payments, Expenses, Cheques &amp; Settings) with Timestamp preservation
                  into a single timestamped <span className="font-mono">.json</span> file.
                </p>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={backupBusy}
                    onClick={() => void handleDownloadFullBackup()}
                    data-testid="settings-full-backup-btn"
                    className="inline-flex items-center gap-1.5 rounded-md bg-blue-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-60 whitespace-nowrap dark:bg-blue-600 dark:hover:bg-blue-500"
                  >
                    {backupBusy ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    One-Click Full Backup (.json)
                  </button>

                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800">
                    <Upload className="h-3.5 w-3.5 text-slate-600 dark:text-slate-400" aria-hidden="true" />
                    Verify &amp; Restore Backup (.json)
                    <input
                      type="file"
                      accept="application/json,.json"
                      onChange={handleSelectRestoreFile}
                      className="sr-only"
                    />
                  </label>

                  <button
                    type="button"
                    onClick={handleDownloadFullExcel}
                    className="inline-flex items-center gap-1.5 rounded-md border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 whitespace-nowrap dark:border-emerald-800/80 dark:bg-emerald-950/60 dark:text-emerald-300 dark:hover:bg-emerald-950"
                  >
                    <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" />
                    Export Excel Report (.xlsx)
                  </button>
                </div>

                {/* Verified Restore Double-Confirmation Box */}
                {pendingRestore && (
                  <div className="mt-3 space-y-3 rounded-md border border-amber-300 bg-amber-50/90 p-3.5 dark:border-amber-800 dark:bg-amber-950/50">
                    <div className="flex items-start gap-2">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700 dark:text-amber-400" />
                      <div className="text-xs text-amber-950 dark:text-amber-200">
                        <p className="font-semibold">
                          Backup Verified ({pendingRestore.totalDocs} total records ·{' '}
                          {pendingRestore.kind === 'firestore' ? 'Firestore Format' : 'Standard JSON'})
                        </p>
                        <p className="mt-1 font-mono text-[11px]">
                          Products: {pendingRestore.counts.products} · Accounts:{' '}
                          {pendingRestore.counts.parties} · Invoices:{' '}
                          {pendingRestore.counts.invoices} · Returns:{' '}
                          {pendingRestore.counts.salesReturns} · Purchases:{' '}
                          {pendingRestore.counts.purchases} · Payments:{' '}
                          {pendingRestore.counts.payments} · Expenses:{' '}
                          {pendingRestore.counts.expenses} · Cheques:{' '}
                          {pendingRestore.counts.cheques}
                        </p>
                        <p className="mt-1">
                          Restoring will overwrite current operational data. Type{' '}
                          <strong className="font-mono">RESTORE</strong> below to confirm:
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        value={restoreConfirmText}
                        onChange={(e) => setRestoreConfirmText(e.target.value)}
                        placeholder="Type RESTORE"
                        aria-label="Type RESTORE to confirm overwrite"
                        className="w-40 rounded-md border border-amber-400 bg-white px-3 py-1.5 font-mono text-xs uppercase text-slate-900 dark:border-amber-700 dark:bg-slate-950 dark:text-slate-100"
                      />
                      <button
                        type="button"
                        disabled={backupBusy || restoreConfirmText.trim().toUpperCase() !== 'RESTORE'}
                        onClick={() => void handleConfirmRestore()}
                        className="rounded-md bg-amber-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-amber-800 disabled:opacity-50"
                      >
                        {backupBusy ? 'Restoring…' : 'Confirm Overwrite & Restore'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPendingRestore(null);
                          setRestoreConfirmText('');
                        }}
                        className="text-xs font-medium text-slate-600 hover:underline dark:text-slate-300"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Protected Clear All Products (moved out of Inventory toolbar for safety) */}
              {onClearAllProducts && appState.products.length > 0 && (
                <div className="space-y-3 rounded-md border border-amber-200 bg-amber-50/60 p-4 dark:border-amber-900/60 dark:bg-amber-950/30">
                  <div className="flex items-center gap-2 text-xs font-semibold text-amber-900 dark:text-amber-300">
                    <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                    Clear All Products ({appState.products.length} items)
                  </div>
                  <p className="text-xs text-amber-800/90 dark:text-amber-200/90">
                    Removes all products from your inventory catalog. Requires typing{' '}
                    <strong className="font-mono">DELETE</strong> and entering your 4-digit Owner PIN.
                    Existing saved invoices keep their item names.
                  </p>
                  {!clearProductsOpen ? (
                    <button
                      type="button"
                      data-testid="settings-open-clear-products-btn"
                      onClick={() => {
                        setClearProductsOpen(true);
                        setClearProductsText('');
                        setClearProductsPin('');
                        setUploadError('');
                      }}
                      className="inline-flex items-center gap-1.5 rounded-md border border-amber-300 bg-white px-3.5 py-2 text-xs font-semibold text-amber-800 hover:bg-amber-100 dark:border-amber-800 dark:bg-slate-900 dark:text-amber-300"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      Clear All Products…
                    </button>
                  ) : (
                    <div className="space-y-2.5 rounded-md border border-amber-300 bg-white p-3.5 dark:border-amber-800 dark:bg-slate-900">
                      <div className="flex flex-wrap items-end gap-2">
                        <div>
                          <label
                            htmlFor="clear-products-word"
                            className="mb-1 block text-[11px] font-medium text-slate-700 dark:text-slate-300"
                          >
                            Type DELETE
                          </label>
                          <input
                            id="clear-products-word"
                            type="text"
                            value={clearProductsText}
                            onChange={(e) => setClearProductsText(e.target.value)}
                            placeholder="DELETE"
                            className="w-32 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs uppercase text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                          />
                        </div>
                        <div>
                          <label
                            htmlFor="clear-products-pin"
                            className="mb-1 block text-[11px] font-medium text-slate-700 dark:text-slate-300"
                          >
                            Owner PIN
                          </label>
                          <input
                            id="clear-products-pin"
                            type="password"
                            inputMode="numeric"
                            maxLength={4}
                            value={clearProductsPin}
                            onChange={(e) =>
                              setClearProductsPin(e.target.value.replace(/\D/g, '').slice(0, 4))
                            }
                            placeholder="4 digits"
                            className="w-24 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs tracking-widest text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            if (clearProductsText.trim().toUpperCase() !== 'DELETE') {
                              setUploadError('Type DELETE in uppercase to clear all products.');
                              return;
                            }
                            if (!verifyOwnerPin(clearProductsPin, company.ownerPin)) {
                              setUploadError('Incorrect Owner PIN.');
                              return;
                            }
                            setUploadError('');
                            setClearProductsOpen(false);
                            setClearProductsText('');
                            setClearProductsPin('');
                            onClose();
                            onClearAllProducts();
                          }}
                          className="rounded-md bg-red-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-800"
                        >
                          Confirm Clear Products
                        </button>
                        <button
                          type="button"
                          onClick={() => setClearProductsOpen(false)}
                          className="px-2 py-1.5 text-xs font-medium text-slate-600 hover:underline dark:text-slate-300"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Admin-Only Wipe Demo Data Tool */}
              <div
                data-testid="wipe-demo-data-section"
                className="space-y-3 rounded-md border border-red-200 bg-red-50/60 p-4 dark:border-red-900/60 dark:bg-red-950/30"
              >
                <div className="flex items-center gap-2 text-xs font-semibold text-red-900 dark:text-red-300">
                  <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
                  Wipe Demo Data — Production Go-Live Tool (Admin Only)
                </div>
                <p className="text-xs text-red-800/90 dark:text-red-300/90">
                  Permanently wipes all products, customers, suppliers, invoices, returns,
                  purchases, payments, expenses, and cheques in chunked Firestore batches so H.M
                  TRADERS starts 100% clean. Your <strong>Admin account</strong> and{' '}
                  <strong>Company Settings</strong> are preserved.
                </p>

                {wipeStep === 'idle' ? (
                  <button
                    type="button"
                    data-testid="open-wipe-demo-btn"
                    onClick={() => {
                      setWipeStep('confirm');
                      setWipePassword('');
                      setWipeConfirmText('');
                      setUploadError('');
                    }}
                    className="inline-flex items-center gap-1.5 rounded-md border border-red-300 bg-white px-3.5 py-2 text-xs font-semibold text-red-700 hover:bg-red-100 dark:border-red-800 dark:bg-slate-900 dark:text-red-300 dark:hover:bg-red-950/60"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Wipe All Operational / Demo Data…
                  </button>
                ) : (
                  <div className="space-y-3 rounded-md border border-red-300 bg-white p-3.5 dark:border-red-800 dark:bg-slate-900">
                    <p className="text-xs font-semibold text-red-800 dark:text-red-300">
                      Double Confirmation Required
                    </p>
                    {cloudUser && needsPasswordForReauth && (
                      <div>
                        <label
                          htmlFor="wipe-admin-pw"
                          className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300"
                        >
                          1. Re-enter Admin Password ({cloudUser.email})
                        </label>
                        <input
                          id="wipe-admin-pw"
                          type="password"
                          value={wipePassword}
                          onChange={(e) => setWipePassword(e.target.value)}
                          placeholder="Admin password"
                          className="w-full max-w-xs rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                        />
                      </div>
                    )}
                    {cloudUser && !needsPasswordForReauth && (
                      <p className="text-xs text-slate-600 dark:text-slate-400">
                        1. Clicking confirm will ask you to re-verify your Google Admin account ({cloudUser.email}).
                      </p>
                    )}
                    <div>
                      <label
                        htmlFor="wipe-confirm-word"
                        className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300"
                      >
                        {cloudUser ? '2.' : '1.'} Type <strong className="font-mono">WIPE</strong> to confirm permanent deletion
                      </label>
                      <input
                        id="wipe-confirm-word"
                        type="text"
                        value={wipeConfirmText}
                        onChange={(e) => setWipeConfirmText(e.target.value)}
                        placeholder="Type WIPE"
                        className="w-40 rounded-md border border-red-300 bg-white px-3 py-1.5 font-mono text-xs uppercase text-slate-900 dark:border-red-800 dark:bg-slate-950 dark:text-slate-100"
                      />
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={wipeBusy || wipeConfirmText.trim().toUpperCase() !== 'WIPE'}
                        onClick={() => void handleExecuteWipeDemoData()}
                        className="inline-flex items-center gap-1.5 rounded-md bg-red-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-red-800 disabled:opacity-50"
                      >
                        {wipeBusy ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                        ) : (
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        {wipeBusy ? 'Wiping Data…' : 'Verify & Wipe Operational Data'}
                      </button>
                      <button
                        type="button"
                        disabled={wipeBusy}
                        onClick={() => {
                          setWipeStep('idle');
                          setWipePassword('');
                          setWipeConfirmText('');
                        }}
                        className="rounded-md px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* System & Hosting Info (Read-Only Ownership Card) */}
              <div
                data-testid="system-hosting-info-card"
                className="space-y-2.5 rounded-md border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-800/40"
              >
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
                  <Server className="h-4 w-4 text-slate-600 dark:text-slate-400" aria-hidden="true" />
                  System &amp; Hosting Info (Read-Only)
                </div>
                <dl className="grid grid-cols-1 gap-2.5 text-xs sm:grid-cols-2">
                  <div className="rounded border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-900">
                    <dt className="text-[11px] text-slate-500 dark:text-slate-400">Live Production URL</dt>
                    <dd className="mt-0.5 flex items-center gap-1.5 font-mono font-medium text-blue-700 dark:text-blue-400">
                      <Globe className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span className="truncate">{HOSTING_METADATA.liveUrl}</span>
                    </dd>
                  </div>
                  <div className="rounded border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-900">
                    <dt className="text-[11px] text-slate-500 dark:text-slate-400">Hosting Platform</dt>
                    <dd className="mt-0.5 font-semibold text-slate-900 dark:text-slate-100">
                      {HOSTING_METADATA.hostingPlatform}
                    </dd>
                  </div>
                  <div className="rounded border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-900">
                    <dt className="text-[11px] text-slate-500 dark:text-slate-400">Connected Firebase Project ID</dt>
                    <dd className="mt-0.5 truncate font-mono font-medium text-slate-900 dark:text-slate-100">
                      {HOSTING_METADATA.firebaseProjectId}
                    </dd>
                  </div>
                  <div className="rounded border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-900">
                    <dt className="text-[11px] text-slate-500 dark:text-slate-400">Cloud Firestore Database ID</dt>
                    <dd className="mt-0.5 truncate font-mono text-[11px] text-slate-800 dark:text-slate-200">
                      {HOSTING_METADATA.firestoreDatabaseId}
                    </dd>
                  </div>
                </dl>
              </div>
            </div>
          )}

          {/* TAB 4: ABOUT / SUPPORT & WARRANTY */}
          {activeTab === 'support' && (
            <div className="space-y-5" data-testid="about-support-section">
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-5 dark:border-slate-800 dark:bg-slate-800/40">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-blue-700 dark:text-blue-400">
                      Software Partner &amp; Technical Support
                    </p>
                    <h3 className="mt-1 text-lg font-bold text-slate-900 dark:text-slate-100">
                      {HOSTING_METADATA.supportAgency}
                    </h3>
                    <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                      Official development, deployment, and post-handover support for H.M TRADERS Inventory &amp; Billing Software.
                    </p>
                  </div>
                  <HelpCircle className="h-8 w-8 shrink-0 text-blue-700/80 dark:text-blue-400/80" aria-hidden="true" />
                </div>

                <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="rounded-md border border-slate-200 bg-white p-3.5 dark:border-slate-700 dark:bg-slate-900">
                    <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      <Phone className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                      Support Contact / WhatsApp
                    </div>
                    <div className="mt-1 font-mono text-base font-bold text-slate-900 dark:text-slate-100">
                      {HOSTING_METADATA.supportPhone}
                    </div>
                  </div>
                  <div className="rounded-md border border-slate-200 bg-white p-3.5 dark:border-slate-700 dark:bg-slate-900">
                    <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      Support Hours &amp; Warranty Coverage
                    </div>
                    <div className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {HOSTING_METADATA.supportHours}
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-blue-200 bg-blue-50/70 p-4 dark:border-blue-900/60 dark:bg-blue-950/40">
                <div>
                  <h4 className="text-sm font-semibold text-blue-950 dark:text-blue-200">
                    1-Page Printable Shop Quick-Start Guide
                  </h4>
                  <p className="mt-0.5 text-xs text-blue-800/90 dark:text-blue-300/90">
                    Step-by-step daily billing, closing, backup/restore, and troubleshooting sheet for your counter desk.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenQuickStartGuide();
                  }}
                  className="inline-flex items-center gap-1.5 rounded-md bg-blue-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-800 whitespace-nowrap dark:bg-blue-600 dark:hover:bg-blue-500"
                >
                  <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                  Open &amp; Print Guide
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
