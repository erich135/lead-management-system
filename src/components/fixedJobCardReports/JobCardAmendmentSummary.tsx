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
  if (originalView || !details?.revision) return null;
  return <p className="jcr-note" style={{ breakInside: 'avoid' }}>
    Revision {details.revision}. Signatures apply to the original submission only.
  </p>;
}
