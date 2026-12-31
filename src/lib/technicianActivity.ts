export interface AppDeviceObservation {
  _id: string; user: string; installationId: string; nativeVersion: string | null; nativeBuild: number | null;
  deviceModel: string | null; manufacturer: string | null; androidVersion: string | null;
  otaUpdateId: string | null; otaRuntimeVersion: string | null; otaChannel: string | null;
  firstReceivedAt: string; lastReceivedAt: string;
}
export interface TechnicianActivityRow {
  id: string; name: string; active: boolean; accountIds: string[];
  lastLoginAt: string | null; lastAppLoginAt: string | null; lastAuditAt: string | null;
  assigned: number; started: number; outstanding: number; submitted: number;
  lastSubmission: { at: string; reportNumber?: string } | null;
  lastWorkEvent: { receivedAt: string; deviceTime: string; action: string; subjectType: string } | null;
  deliveryAssigned: number; deliveryCompleted: number; lastDeliveryAt: string | null;
  documentNotes?: Array<{documentType:'delivery'|'collection'|'return';label:string;assigned:number;completed:number;lastCompletedAt:string|null;legacyCount:number;lastLegacyReceivedAt:string|null}>;
  legacyDeliveryCount: number; lastLegacyDeliveryReceivedAt: string | null;
  devices: AppDeviceObservation[];
  /** Routine APK compliance only. The technician remains visible and assignable. */
  complianceExcluded?: boolean;
}
export interface TechnicianActivityResult {
  generatedAt: string; technicians: TechnicianActivityRow[]; unmappedDevices: AppDeviceObservation[];
  /** Reported OTA ids are compared with this value. Null never implies an OTA is current. */
  publishedOtaUpdateId?: string | null;
}
/** Freshness describes the observation, never current connectivity or an installation claim. */
export function observationFreshness(receivedAt: string | null | undefined, referenceAt: string): string {
  const received = receivedAt ? Date.parse(receivedAt) : NaN;
  const reference = Date.parse(referenceAt);
  if (!Number.isFinite(received) || !Number.isFinite(reference)) return 'Unknown observation time';
  return reference - received > 24 * 60 * 60 * 1000 ? 'Stale observation (over 24 hours)' : 'Reported within 24 hours';
}
export function activityDate(value?: string | null): string {
  if (!value || Number.isNaN(Date.parse(value))) return 'Unknown';
  return new Intl.DateTimeFormat('en-ZA', { timeZone: 'Africa/Johannesburg', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
}

export type VersionState = 'current' | 'outdated' | 'mixed' | 'unknown';
export type ActivitySort = 'name-asc' | 'name-desc' | 'activity-desc' | 'activity-asc' | 'outstanding-desc' | 'outstanding-asc';
export interface RecordedActivity { at: string; source: string; detail?: string }
const DAY = 24 * 60 * 60 * 1000;

function observedTime(value: string | null | undefined, referenceAt: string): number | null {
  const time = value ? Date.parse(value) : NaN;
  const reference = Date.parse(referenceAt);
  return Number.isFinite(time) && Number.isFinite(reference) && time <= reference ? time : null;
}

export function formatWorkEventActivityDetail(event: { action: string; subjectType: string }): string {
  const actionMap: Record<string, string> = {
    start: 'Started',
    finish: 'Finished',
    commenced: 'Work commenced',
    completed: 'Work completed',
    incomplete: 'Returned to incomplete',
    signature_captured: 'Signature captured',
    signature_replaced: 'Signature replaced',
    signature_cleared: 'Signature cleared',
    submitted: 'Report submitted',
  };
  const subjectMap: Record<string, string> = {
    job_assignment: 'Job Card',
    inspection: 'Inspection',
    visit: 'Work Visit',
  };
  const actionLabel = actionMap[event.action] || event.action;
  const subjectLabel = subjectMap[event.subjectType] || event.subjectType;
  return `${actionLabel} · ${subjectLabel}`;
}

/** Use server receipt times for delayed work uploads, with the source named explicitly. */
export function recordedActivities(row: TechnicianActivityRow, referenceAt: string): RecordedActivity[] {
  const candidates: Array<RecordedActivity | null> = [
    ...(row.documentNotes || []).filter(n => n.documentType !== 'delivery').flatMap(n => [
      n.lastCompletedAt ? {at:n.lastCompletedAt,source:n.label + ' completion'} : null,
      n.lastLegacyReceivedAt ? {at:n.lastLegacyReceivedAt,source:n.label + ' received'} : null,
    ]),
    row.lastLoginAt ? { at: row.lastLoginAt, source: 'Account login' } : null,
    row.lastAppLoginAt ? { at: row.lastAppLoginAt, source: 'App login' } : null,
    row.lastWorkEvent ? { at: row.lastWorkEvent.receivedAt, source: 'Work event received', detail: formatWorkEventActivityDetail(row.lastWorkEvent) } : null,
    row.lastSubmission ? { at: row.lastSubmission.at, source: 'Job Card accepted', detail: row.lastSubmission.reportNumber } : null,
    row.lastDeliveryAt ? { at: row.lastDeliveryAt, source: 'Delivery completed' } : null,
    row.lastLegacyDeliveryReceivedAt ? { at: row.lastLegacyDeliveryReceivedAt, source: 'Legacy delivery received' } : null,
  ];
  return candidates.filter((a): a is RecordedActivity => !!a && observedTime(a.at, referenceAt) !== null)
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

export function deviceVersionKnown(device: AppDeviceObservation, referenceAt: string): boolean {
  return Number.isSafeInteger(device.nativeBuild) && (device.nativeBuild ?? 0) > 0 &&
    !!device.nativeVersion?.trim() && observedTime(device.lastReceivedAt, referenceAt) !== null;
}

/** Compare each installation to the offered APK. A support login cannot identify the primary phone. */
export function technicianVersion(row: TechnicianActivityRow, targetBuild: number | null, referenceAt: string) {
  const known = row.devices.filter(d => deviceVersionKnown(d, referenceAt));
  const older = targetBuild ? known.filter(d => d.nativeBuild! < targetBuild) : [];
  const unknown = row.devices.length - known.length;
  let state: VersionState = 'unknown';
  if (targetBuild && known.length) {
    if (older.length) state = older.length === known.length ? 'outdated' : 'mixed';
    else if (!unknown) state = 'current';
  }
  const versions = [...new Set(known.map(d => `${d.nativeVersion} (${d.nativeBuild})`))];
  return { state, known, older, unknown, versions };
}

export function reportingContact(row: TechnicianActivityRow, referenceAt: string) {
  const dates = row.devices.map(d => d.lastReceivedAt).filter(d => observedTime(d, referenceAt) !== null)
    .sort((a, b) => Date.parse(b) - Date.parse(a));
  const at = dates[0] || null;
  const status = !at ? 'No report' : Date.parse(referenceAt) - Date.parse(at) > DAY ? 'Stale' : 'Recently contacted';
  return { at, status };
}

/** A reported OTA id is current only when it matches the published id. A missing id is Unknown. */
export function otaVersion(row: TechnicianActivityRow, publishedOtaId: string | null | undefined, referenceAt: string) {
  const target = publishedOtaId?.trim() || null;
  const fresh = row.devices.filter(d => observedTime(d.lastReceivedAt, referenceAt) !== null);
  const reported = fresh.filter(d => !!d.otaUpdateId?.trim());
  const older = target ? reported.filter(d => d.otaUpdateId !== target) : [];
  const state: VersionState = !target || !reported.length ? 'unknown' : older.length ? 'outdated' : fresh.length === reported.length ? 'current' : 'unknown';
  return { state, reported, older };
}

export function technicianSummary(rows: TechnicianActivityRow[], targetBuild: number | null, referenceAt: string) {
  const active = rows.filter(t => t.active);
  const compliance = active.filter(t => !t.complianceExcluded);
  const isRecent = (t: TechnicianActivityRow) => {
    const last = recordedActivities(t, referenceAt)[0];
    return !!last && Date.parse(referenceAt) - Date.parse(last.at) <= 7 * DAY;
  };
  const reports = compliance.map(t => technicianVersion(t, targetBuild, referenceAt));
  return { active: active.length, inactive: rows.length - active.length,
    recentlyActive: active.filter(isRecent).length,
    needUpdate: reports.filter(r => r.state === 'outdated').length,
    mixed: reports.filter(r => r.state === 'mixed').length,
    unknown: reports.filter(r => targetBuild ? r.state === 'unknown' : !r.known.length || r.unknown > 0).length };
}

export function filterTechnicians(rows: TechnicianActivityRow[], options: {
  query: string; active: 'all' | 'active' | 'inactive'; version: 'all' | VersionState;
  sort: ActivitySort; targetBuild: number | null; referenceAt: string;
}) {
  const normal = (v: string) => v.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const filtered = rows.filter(t => normal(t.name).includes(normal(options.query.trim())) &&
    (options.active === 'all' || t.active === (options.active === 'active')) &&
    (options.version === 'all' || technicianVersion(t, options.targetBuild, options.referenceAt).state === options.version));
  return filtered.sort((a,b) => {
    const byName = a.name.localeCompare(b.name, 'en', { sensitivity: 'base' });
    if (options.sort.startsWith('name')) return options.sort === 'name-asc' ? byName : -byName;
    if (options.sort.startsWith('outstanding')) return (options.sort === 'outstanding-desc' ? b.outstanding - a.outstanding : a.outstanding - b.outstanding) || byName;
    const at = recordedActivities(a, options.referenceAt)[0], bt = recordedActivities(b, options.referenceAt)[0];
    if (!at || !bt) return at ? -1 : bt ? 1 : byName; // Unknown activity always stays last.
    return (options.sort === 'activity-desc' ? Date.parse(bt.at) - Date.parse(at.at) : Date.parse(at.at) - Date.parse(bt.at)) || byName;
  });
}
