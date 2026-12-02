import type { JobCardCorrectionHistory, OfficeReportPresentation } from '../../lib/api';
import { amendmentValueText } from '../../utils/jobCardAmendments';

export function JobCardCorrectionHistoryView({ history }: { history: JobCardCorrectionHistory[] }) {
  return <>{history.map(entry => <article key={entry.revision} className="jcr-amendment-entry border-t py-3">
    <p><strong>Revision {entry.revision}</strong> — {entry.administrator.name}{entry.administrator.adminCodes?.length ? ` (${entry.administrator.adminCodes.join(', ')})` : ''} — {new Date(entry.createdAt).toLocaleString('en-ZA', { timeZone: 'Africa/Johannesburg' })} (South Africa)</p>
    <p>Reason: {entry.reason}</p>
    {entry.changes.map(change => <p key={change.field}>{change.field} — Original: {change.originalValue || 'Unavailable'}; Previous: {change.previousValue || 'Unavailable'}; Corrected: {change.newValue || 'Unavailable'}</p>)}
    {(entry.answerChanges || []).map(change => <div key={change.fieldId}><strong>{change.label}</strong><p>Original submitted answer{!change.originalPresent ? ' (not supplied)' : ''}:</p><pre className="whitespace-pre-wrap">{amendmentValueText(change.originalValue)}</pre><p>Previous effective answer:</p><pre className="whitespace-pre-wrap">{amendmentValueText(change.previousValue)}</pre><p>Corrected answer:</p><pre className="whitespace-pre-wrap">{amendmentValueText(change.newValue)}</pre></div>)}
    {entry.notesChange && <p>Notes — Original: {entry.notesChange.originalValue || 'Unanswered'}; Previous: {entry.notesChange.previousValue || 'Unanswered'}; Corrected: {entry.notesChange.newValue || 'Unanswered'}</p>}
  </article>)}</>;
}

export function JobCardAmendmentSummary({ details, originalView }: { details?: OfficeReportPresentation; originalView: boolean }) {
  if (!details?.revision) return null;
  return <section className="jcr-block jcr-amendment-summary" data-job-card-amendment="">
    <h2>{originalView ? 'Rendering of retained original submission' : `Amended Job Card — revision ${details.revision}`}</h2>
    <p>This is a newly rendered copy, not the original issued PDF. Original signatures and photographs are retained evidence; the signatures do not attest to administrator amendments.</p>
    {!originalView && <>
      <p>† marks a corrected displayed answer. Structured Parts Used and checklist amendments are identified in the history below.</p>
      <p>Corrected fields: {[...Object.keys(details.overrides || {}), ...Object.keys(details.answerOverrides || {}), ...(details.notesOverride !== undefined ? ['Notes'] : [])].join(', ')}</p>
      {details.history ? <JobCardCorrectionHistoryView history={details.history} /> : <p>Complete correction history, administrator and reasons are available to authorised Office administrators.</p>}
    </>}
  </section>;
}
