import { useEffect, useRef, useState } from 'react';
import { getOfficeReportDetails, saveOfficeReportDetails, saveJobCardAmendment, OFFICE_REPORT_FIELDS, type JobCardAmendmentRequest, type OfficeReportDetails, type OfficeReportKind, type OfficeReportValues, type OfficeReportPresentation } from '../lib/api';
import { changedAmendmentAnswers } from '../utils/jobCardAmendments';
import { JobCardAmendmentFields } from './JobCardAmendmentFields';
import { JobCardCorrectionHistoryView } from './fixedJobCardReports/JobCardAmendmentSummary';

export function OfficeReportDetailsSummary({ details }: { details?: OfficeReportPresentation }) {
  if (!details?.revision) return null;
  return <section className="jcr-block jcr-keep" data-office-corrections="">
    <div className="jcr-section-title">Office report details corrected</div>
    <table><tbody>{Object.entries(details.overrides).map(([key, value]) => <tr key={key}><td>{OFFICE_REPORT_FIELDS[key as keyof OfficeReportValues]}</td><td>{value || 'Unavailable'}</td></tr>)}</tbody></table>
    <p className="jcr-note">Original technician submission retained.</p>
  </section>;
}

export function officeReportCorrectionCommit(
  effective: OfficeReportValues,
  values: OfficeReportValues,
  reason: string,
): { requested: false; error: string } | { requested: true; changed: OfficeReportValues; reason: string; error?: never } {
  const trimmedReason = reason.trim();
  if (!trimmedReason) return { requested: false, error: 'A reason for the correction is required.' };
  const changed = Object.fromEntries(Object.entries(values).filter(([key, value]) => value !== effective[key as keyof OfficeReportValues])) as OfficeReportValues;
  if (Object.keys(changed).length === 0) return { requested: false, error: 'No report details changed.' };
  return { requested: true, changed, reason: trimmedReason };
}

export function EditReportDetails({ kind, id, onClose, onSaved }: { kind: OfficeReportKind; id: string; onClose: () => void; onSaved: () => void | Promise<void> }) {
  const [details, setDetails] = useState<OfficeReportDetails | null>(null);
  const [values, setValues] = useState<OfficeReportValues>({});
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [answerDraft, setAnswerDraft] = useState<Record<string, unknown>>({});
  const [notes, setNotes] = useState('');
  const [latest, setLatest] = useState<OfficeReportDetails | null>(null);
  const pending = useRef<{ fingerprint: string; request: JobCardAmendmentRequest } | null>(null);
  useEffect(() => { let active = true; getOfficeReportDetails(kind, id).then(data => { if (active) { setDetails(data); setValues(data.effective); setNotes(data.effectiveNotes || ''); } }).catch(err => { if (active) setError(err.message); }); return () => { active = false; }; }, [kind, id]);
  async function save() {
    if (!details) return;
    const commit = officeReportCorrectionCommit(details.effective, values, reason);
    if (kind !== 'job-card') {
      if (!commit.requested) { setError(commit.error); return; }
    }
    if (!reason.trim()) { setError('A reason for the correction is required.'); return; }
    const currentAnswers = Object.fromEntries((details.effectiveFieldValues || []).map(field => [field.fieldId, field.value]));
    const fieldValues = changedAmendmentAnswers(currentAnswers, answerDraft, details.fields || []);
    const changed = Object.fromEntries(Object.entries(values).filter(([key, value]) => value !== details.effective[key as keyof OfficeReportValues]));
    const noteChanged = notes !== (details.effectiveNotes || '');
    if (kind === 'job-card' && !fieldValues.length && !Object.keys(changed).length && !noteChanged) { setError('No report answers or details changed.'); return; }
    setSaving(true); setError('');
    try {
      let updated: OfficeReportDetails;
      if (kind === 'job-card') {
        const candidate = { revision: details.revision, reason: reason.trim(), ...(fieldValues.length ? { fieldValues } : {}), ...(Object.keys(changed).length ? { values: changed } : {}), ...(noteChanged ? { notes } : {}) };
        const fingerprint = JSON.stringify(candidate);
        if (pending.current?.fingerprint !== fingerprint) pending.current = { fingerprint, request: { ...candidate, requestId: crypto.randomUUID() } };
        updated = await saveJobCardAmendment(id, pending.current.request);
      } else {
        if (commit.requested === false) return;
        updated = await saveOfficeReportDetails(kind, id, details.revision, commit.changed, commit.reason);
      }
      setDetails(updated); setValues(updated.effective); setReason(''); setAnswerDraft({}); setNotes(updated.effectiveNotes || ''); pending.current = null; setLatest(null);
      await onSaved();
    } catch (err) { setError((err instanceof Error ? err.message : 'Correction could not be saved') + ' Your unsaved correction is retained.'); }
    finally { setSaving(false); }
  }
  return <div className="fixed inset-0 z-[60] bg-black/60 flex items-center justify-center p-4 print:hidden">
    <div role="dialog" aria-modal="true" aria-label="Edit Report Details" className="bg-white rounded-xl p-6 w-full max-w-3xl max-h-[90vh] overflow-auto">
      <h2 className="text-xl font-bold">Edit Report Details{details ? ` — ${details.reference}` : ''}</h2>
      <p className="text-sm text-gray-600 my-3">Corrections apply to this report only. Original submissions, signatures and machine/customer records are retained.</p>
      {error && <p role="alert" className="text-red-700 my-2">{error}</p>}
      {!details && !error && <p>Loading report details…</p>}
      {details && <form noValidate onSubmit={event => { event.preventDefault(); void save(); }}>
        {kind === 'job-card' && <>
          {details.impact && <section className="border border-amber-500 p-3" aria-label="Linked record impact"><p>{details.impact.warning}</p><p>Machine ID: {details.impact.machine?.id || 'Unresolved'}; Job ID: {details.impact.jobId || 'Unavailable'}; Customer ID: {details.impact.customerId || 'Unavailable'}</p><p>Meter-reading records: {details.impact.readingIds.join(', ') || 'None found'}{details.impact.additionalReadings ? ' (additional records exist)' : ''}</p><p>Job RSR records: {details.impact.rsrIds.join(', ') || 'None found'}{details.impact.additionalRsrs ? ' (additional records exist)' : ''}</p><p>Service schedule remains at {details.impact.machine?.nextServiceHours ?? 'unavailable'} hours. Parts corrections do not update stock or purchasing. Related corrections need separate approval.</p></section>}
          <p>Revision {details.revision}. Original values below are the retained submission values; any earlier silent overwrites cannot be reconstructed.</p>
          <button type="button" disabled={saving} onClick={() => { void getOfficeReportDetails(kind, id).then(setLatest).catch(err => setError(err instanceof Error ? err.message : 'Could not load latest revision')); }}>Compare latest saved revision</button>
          {latest && <section className="border p-3"><p>Latest saved revision: {latest.revision}. Your unsaved draft has not changed.</p><JobCardCorrectionHistoryView history={latest.history} /><button type="button" onClick={() => {
            const changedMetadata = Object.fromEntries(Object.entries(values).filter(([key, value]) => value !== details.effective[key as keyof OfficeReportValues]));
            setValues({ ...latest.effective, ...changedMetadata });
            if (notes === (details.effectiveNotes || '')) setNotes(latest.effectiveNotes || '');
            setDetails(latest); setLatest(null); pending.current = null; setError('Latest saved values loaded. Your proposed edits are retained. Compare each current saved answer before submitting a new correction.');
          }}>Use latest baseline and keep my proposed edits</button></section>}
          <JobCardAmendmentFields fields={details.fields || []} original={Object.fromEntries((details.originalFieldValues || []).map(field => [field.fieldId, field.value]))} effective={Object.fromEntries((details.effectiveFieldValues || []).map(field => [field.fieldId, field.value]))} draft={answerDraft} corrected={Object.keys(details.answerOverrides || {})} onChange={(fieldId, value) => setAnswerDraft(current => ({ ...current, [fieldId]: value }))} />
          <label>Report notes<textarea className="block border p-2 w-full" maxLength={10000} value={notes} onChange={e => setNotes(e.target.value)} /></label>
          {!details.originalSnapshotAvailable && <p>Captured machine snapshot unavailable. Header details may use current linked records; these are not verified historical originals.</p>}
        </>}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">{Object.entries(OFFICE_REPORT_FIELDS).map(([key, label]) => <label key={key} className="text-sm">{label}<input className="block border rounded p-2 w-full" maxLength={500} value={values[key as keyof OfficeReportValues] || ''} onChange={event => setValues(current => ({ ...current, [key]: event.target.value }))} /></label>)}</div>
        <label className="block text-sm mt-3">Reason for correction<textarea required maxLength={1000} className="block border rounded p-2 w-full" value={reason} onChange={event => setReason(event.target.value)} /></label>
        <div className="flex gap-3 mt-4"><button disabled={saving} className="bg-amber-400 rounded px-4 py-2 disabled:opacity-50">{saving ? 'Saving…' : 'Save correction'}</button><button type="button" disabled={saving} onClick={onClose} className="border rounded px-4 py-2">Close</button></div>
        <h3 className="font-semibold mt-6">Correction history</h3>
        {!details.history.length && <p className="text-sm">No office corrections recorded.</p>}
        <JobCardCorrectionHistoryView history={details.history} />
      </form>}
      {!details && <button onClick={onClose} className="border rounded px-4 py-2 mt-4">Close</button>}
    </div>
  </div>;
}
