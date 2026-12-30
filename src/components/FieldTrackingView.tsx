import { useMemo, useState } from 'react';
import {
  Clock,
  ExternalLink,
  Eye,
  Loader2,
  MapPin,
  MessageSquarePlus,
  Navigation,
  Users,
} from 'lucide-react';
import type {
  AuditActor,
  FieldVisit,
  Party,
  UserProfile,
  UserRole,
} from '../types/models';
import {
  buildFieldVisitPayload,
  buildGoogleMapsUrl,
  captureOptionalGpsPosition,
} from '../utils/fieldOps';
import { RolePill } from './ApprovalBadge';

export interface FieldTrackingViewProps {
  visits: FieldVisit[];
  customers: Party[];
  workspaceUsers: UserProfile[];
  currentActor?: AuditActor;
  userRole: UserRole;
  readOnly?: boolean;
  onCreateVisit?: (visit: FieldVisit) => Promise<void>;
  onMentionVisit?: (visit: FieldVisit) => void;
  onToast?: (message: string, tone?: 'success' | 'error') => void;
}

function formatVisitTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-PK', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function FieldTrackingView({
  visits,
  customers,
  workspaceUsers,
  currentActor,
  userRole,
  readOnly = false,
  onCreateVisit,
  onMentionVisit,
  onToast,
}: FieldTrackingViewProps) {
  const isReadOnly = readOnly || userRole === 'ceo';
  const canCheckIn = !isReadOnly && Boolean(currentActor) && Boolean(onCreateVisit);
  const isOversight = userRole === 'admin' || userRole === 'ceo';

  const [city, setCity] = useState('Gujranwala');
  const [areaNote, setAreaNote] = useState('');
  const [selectedPartyId, setSelectedPartyId] = useState('');
  const [checkInBusy, setCheckInBusy] = useState(false);
  const [gpsNotice, setGpsNotice] = useState('');

  const [staffFilter, setStaffFilter] = useState('all');
  const [cityFilter, setCityFilter] = useState('all');

  const handleQuickCheckIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canCheckIn || !currentActor || !onCreateVisit) return;
    const cleanCity = city.trim();
    if (!cleanCity) {
      onToast?.('Enter a city name for check-in.', 'error');
      return;
    }

    setCheckInBusy(true);
    setGpsNotice('');
    try {
      const gps = await captureOptionalGpsPosition(5000);
      if (!gps) {
        setGpsNotice('GPS unavailable or denied — saved using manual city & area note.');
      }
      const selectedParty = customers.find((c) => c.id === selectedPartyId);
      const visit = buildFieldVisitPayload({
        actor: currentActor,
        partyId: selectedParty?.id,
        partyName: selectedParty?.name ?? '',
        city: cleanCity,
        areaNote: areaNote.trim(),
        gps,
      });
      await onCreateVisit(visit);
      setAreaNote('');
      setSelectedPartyId('');
      onToast?.(
        gps
          ? `GPS Visit Check-in saved (${cleanCity})`
          : `Manual Visit Check-in saved (${cleanCity})`,
      );
    } catch (err) {
      onToast?.(
        err instanceof Error ? err.message : 'Could not save visit check-in.',
        'error',
      );
    } finally {
      setCheckInBusy(false);
    }
  };

  const marketEmployees = useMemo(() => {
    const byUid = new Map<
      string,
      {
        uid: string;
        name: string;
        role: UserRole;
        active: boolean;
        latestVisit: FieldVisit | null;
        todayCount: number;
        totalCount: number;
      }
    >();

    for (const u of workspaceUsers) {
      if (u.role === 'market' || u.role === 'shop' || u.role === 'office') {
        byUid.set(u.uid, {
          uid: u.uid,
          name: u.name,
          role: u.role,
          active: u.active,
          latestVisit: null,
          todayCount: 0,
          totalCount: 0,
        });
      }
    }

    const todayPrefix = new Date().toISOString().slice(0, 10);
    for (const v of visits) {
      let row = byUid.get(v.uid);
      if (!row) {
        row = {
          uid: v.uid,
          name: v.staffName,
          role: v.role,
          active: true,
          latestVisit: null,
          todayCount: 0,
          totalCount: 0,
        };
        byUid.set(v.uid, row);
      }
      row.totalCount += 1;
      if (v.timestamp.startsWith(todayPrefix)) row.todayCount += 1;
      if (!row.latestVisit || v.timestamp > row.latestVisit.timestamp) {
        row.latestVisit = v;
      }
    }

    return Array.from(byUid.values())
      .filter((r) => r.role === 'market' || r.totalCount > 0)
      .sort((a, b) => {
        const at = a.latestVisit?.timestamp ?? '';
        const bt = b.latestVisit?.timestamp ?? '';
        if (at !== bt) return bt.localeCompare(at);
        return a.name.localeCompare(b.name);
      });
  }, [workspaceUsers, visits]);

  const distinctCities = useMemo(() => {
    const set = new Set<string>();
    for (const v of visits) {
      if (v.city.trim()) set.add(v.city.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [visits]);

  const filteredVisits = useMemo(() => {
    return visits.filter((v) => {
      if (staffFilter !== 'all' && v.uid !== staffFilter) return false;
      if (cityFilter !== 'all' && v.city.trim() !== cityFilter) return false;
      return true;
    });
  }, [visits, staffFilter, cityFilter]);

  return (
    <div className="space-y-5" data-testid="field-tracking-view">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
              Field Visit Check-in &amp; City Tracking
            </h2>
            {isReadOnly && (
              <span className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[10px] font-bold uppercase text-indigo-700 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300">
                <Eye className="h-3 w-3" aria-hidden="true" />
                Read-Only Watch
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            1-tap GPS check-ins with automatic manual city/area fallback for offline or denied GPS.
          </p>
        </div>
      </div>

      {/* 1-Tap Check-in Form (Staff & Admin only; strictly hidden for CEO) */}
      {canCheckIn && (
        <form
          onSubmit={(e) => void handleQuickCheckIn(e)}
          className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-slate-100">
              <Navigation className="h-4 w-4 text-purple-600 dark:text-purple-400" aria-hidden="true" />
              <span>Quick Visit Check-in</span>
            </div>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              Works offline · syncs automatically
            </span>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label htmlFor="visit-city" className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                City *
              </label>
              <input
                id="visit-city"
                type="text"
                required
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="e.g. Gujranwala, Sialkot, Wazirabad"
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-purple-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div>
              <label htmlFor="visit-party" className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                Visited Client (Optional)
              </label>
              <select
                id="visit-party"
                value={selectedPartyId}
                onChange={(e) => {
                  const id = e.target.value;
                  setSelectedPartyId(id);
                  const found = customers.find((c) => c.id === id);
                  if (found?.city) setCity(found.city);
                }}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-purple-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="">General Market Visit / Walk-in</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} {c.city ? `(${c.city})` : ''}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="visit-area" className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                Area / Market Note
              </label>
              <input
                id="visit-area"
                type="text"
                value={areaNote}
                onChange={(e) => setAreaNote(e.target.value)}
                placeholder="e.g. Gondlanwala Road Sanitary Market"
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-purple-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
          </div>

          {gpsNotice && (
            <p className="mt-2 text-xs text-amber-700 dark:text-amber-400">{gpsNotice}</p>
          )}

          <div className="mt-3 flex justify-end">
            <button
              type="submit"
              disabled={checkInBusy}
              data-testid="visit-checkin-submit-btn"
              className="inline-flex items-center gap-2 rounded-lg bg-purple-700 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-purple-800 disabled:opacity-60 dark:bg-purple-600 dark:hover:bg-purple-500"
            >
              {checkInBusy ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{checkInBusy ? 'Capturing GPS & Saving…' : 'Visit Check-in'}</span>
            </button>
          </div>
        </form>
      )}

      {/* Latest Check-in Cards per Market Staff (Admin & CEO Oversight) */}
      {isOversight && (
        <section className="space-y-2.5">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            <Users className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Field Team Latest Locations ({marketEmployees.length})</span>
          </div>

          {marketEmployees.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white p-5 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900">
              No Market staff check-ins recorded yet.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
              {marketEmployees.map((emp) => {
                const mapsUrl = emp.latestVisit
                  ? buildGoogleMapsUrl(emp.latestVisit.lat, emp.latestVisit.lng)
                  : null;
                return (
                  <div
                    key={emp.uid}
                    className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-1.5">
                          <span className="text-sm font-bold text-slate-900 dark:text-slate-100">
                            {emp.name}
                          </span>
                          <RolePill role={emp.role} />
                        </div>
                        <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                          Today: <strong className="text-slate-700 dark:text-slate-200">{emp.todayCount}</strong> · Total: {emp.totalCount} visits
                        </p>
                      </div>
                      {mapsUrl && (
                        <a
                          href={mapsUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 rounded-md border border-blue-200 bg-blue-50 px-2 py-1 text-[11px] font-semibold text-blue-700 hover:bg-blue-100 dark:border-blue-800 dark:bg-blue-950/60 dark:text-blue-300"
                        >
                          <MapPin className="h-3 w-3" aria-hidden="true" />
                          Maps
                          <ExternalLink className="h-2.5 w-2.5" aria-hidden="true" />
                        </a>
                      )}
                    </div>

                    {emp.latestVisit ? (
                      <div className="mt-3 rounded-lg bg-slate-50 p-2.5 text-xs dark:bg-slate-800/50">
                        <div className="font-semibold text-slate-800 dark:text-slate-100">
                          {emp.latestVisit.city}
                          {emp.latestVisit.partyName ? ` · ${emp.latestVisit.partyName}` : ''}
                        </div>
                        {emp.latestVisit.areaNote && (
                          <div className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-300">
                            {emp.latestVisit.areaNote}
                          </div>
                        )}
                        <div className="mt-1 flex items-center gap-1 text-[10px] text-slate-400">
                          <Clock className="h-3 w-3" aria-hidden="true" />
                          {formatVisitTime(emp.latestVisit.timestamp)}
                        </div>
                      </div>
                    ) : (
                      <p className="mt-3 text-xs text-slate-400">No check-in recorded yet.</p>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Daily Visited Clients Timeline */}
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/80 px-4 py-3 dark:border-slate-800 dark:bg-slate-800/40">
          <h3 className="text-xs font-bold uppercase tracking-wide text-slate-700 dark:text-slate-200">
            Visited Clients Timeline ({filteredVisits.length})
          </h3>
          <div className="flex flex-wrap items-center gap-2">
            {isOversight && marketEmployees.length > 0 && (
              <select
                aria-label="Filter visits by staff"
                value={staffFilter}
                onChange={(e) => setStaffFilter(e.target.value)}
                className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                <option value="all">All Staff</option>
                {marketEmployees.map((emp) => (
                  <option key={emp.uid} value={emp.uid}>
                    {emp.name}
                  </option>
                ))}
              </select>
            )}
            {distinctCities.length > 0 && (
              <select
                aria-label="Filter visits by city"
                value={cityFilter}
                onChange={(e) => setCityFilter(e.target.value)}
                className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                <option value="all">All Cities</option>
                {distinctCities.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>

        {filteredVisits.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
            No field visits match the selected filter.
          </div>
        ) : (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {filteredVisits.slice(0, 60).map((v) => {
              const mapsUrl = buildGoogleMapsUrl(v.lat, v.lng);
              return (
                <li
                  key={v.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-slate-900 dark:text-slate-100">
                        {v.staffName}
                      </span>
                      <RolePill role={v.role} />
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                        {v.city}
                      </span>
                      {v.partyName && (
                        <span className="font-medium text-blue-700 dark:text-blue-400">
                          {v.partyName}
                        </span>
                      )}
                    </div>
                    {v.areaNote && (
                      <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-300">
                        {v.areaNote}
                      </p>
                    )}
                    <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[10px] text-slate-400">
                      <span>{formatVisitTime(v.timestamp)}</span>
                      {typeof v.accuracyMeters === 'number' && (
                        <span>· GPS ±{v.accuracyMeters}m</span>
                      )}
                      {v.linkedInvoiceId && <span>· Linked Bill</span>}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {mapsUrl ? (
                      <a
                        href={mapsUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-md border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-blue-700 hover:bg-blue-100 dark:border-blue-800 dark:bg-blue-950/60 dark:text-blue-300"
                      >
                        <MapPin className="h-3 w-3" aria-hidden="true" />
                        Google Maps
                        <ExternalLink className="h-2.5 w-2.5" aria-hidden="true" />
                      </a>
                    ) : (
                      <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                        Manual City
                      </span>
                    )}
                    {userRole === 'ceo' && onMentionVisit && (
                      <button
                        type="button"
                        onClick={() => onMentionVisit(v)}
                        className="inline-flex items-center gap-1 rounded-md border border-indigo-200 bg-indigo-50 px-2 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300"
                      >
                        <MessageSquarePlus className="h-3 w-3" aria-hidden="true" />
                        Mention
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
