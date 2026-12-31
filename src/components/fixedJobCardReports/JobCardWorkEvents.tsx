import type { JobCardTimingMilestone, JobCardTimingSummary, JobCardWorkEvent } from '../../lib/api';
import { formatOperationalSignOffTime } from './OperationalSignOffReference';

function recordedLocation(
  location: { lat?: number; lng?: number; accuracy?: number } | null | undefined,
  unavailableReason?: string | null,
) {
  const lat = location?.lat;
  const lng = location?.lng;
  if (typeof lat !== 'number' || typeof lng !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lng)
    || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    return unavailableReason?.trim() || 'Unavailable';
  }
  const acc = typeof location?.accuracy === 'number' && Number.isFinite(location.accuracy)
    ? ` (±${Math.round(location.accuracy)}m)`
    : '';
  return (
    <>
      <a href={`https://www.google.com/maps/search/?api=1&query=${lat},${lng}`} target="_blank" rel="noopener noreferrer">
        {lat.toFixed(6)}, {lng.toFixed(6)}
      </a>
      {acc}
    </>
  );
}

function milestoneStatusText(milestone: JobCardTimingMilestone): string {
  if (milestone.status === 'not_applicable') return 'Not applicable';
  if (milestone.status === 'not_signed') return 'Not signed';
  return 'Unavailable';
}

function renderAutomaticMilestoneRow(key: string, label: string, milestone: JobCardTimingMilestone) {
  const isEventPresent = milestone.status === 'recorded' || milestone.status === 'resumed';
  const fallback = milestoneStatusText(milestone);
  return (
    <tr key={key}>
      <td>
        {label}
        {milestone.note ? <div style={{ fontSize: '0.85em', opacity: 0.85 }}>{milestone.note}</div> : null}
      </td>
      <td>{isEventPresent ? (milestone.actorName || 'Unavailable') : fallback}</td>
      <td>{isEventPresent ? formatOperationalSignOffTime(milestone.deviceTime) : fallback}</td>
      <td>{isEventPresent ? formatOperationalSignOffTime(milestone.serverReceivedAt) : fallback}</td>
      <td>{isEventPresent ? recordedLocation(milestone.location, milestone.unavailableReason) : fallback}</td>
    </tr>
  );
}

/** Shows recorded automatic work timing & audit trail for newly instrumented reports, or legacy Start and Finish for historical reports. */
export function JobCardWorkEvents({
  events = [],
  timingSummary,
  submittedAt,
}: {
  events?: JobCardWorkEvent[];
  timingSummary?: JobCardTimingSummary;
  submittedAt?: string | null;
}) {
  if (timingSummary?.mode === 'automatic') {
    const hasCompletionHistory = timingSummary.completionTransitions.length > 1;
    const hasSignatureAuditChanges = timingSummary.signatureAudit.some(
      (entry) => entry.action === 'signature_replaced' || entry.action === 'signature_cleared',
    );
    const submissionAttempts = timingSummary.submissionAttempts || [];
    const hasPriorSubmissionAttempts = submissionAttempts.some((entry) => !entry.accepted);
    const legacyManualEvents = events.filter((e) => e.action === 'start' || e.action === 'finish');

    return (
      <div className="jcr-block jcr-keep" data-job-card-work-events="">
        <h2 className="jcr-section-title">Work Timing &amp; Submission Evidence</h2>
        <table>
          <thead>
            <tr>
              <th>Event</th>
              <th>Technician</th>
              <th>Device time (South Africa)</th>
              <th>Received by server (South Africa)</th>
              <th>Location</th>
            </tr>
          </thead>
          <tbody>
            {renderAutomaticMilestoneRow(
              'commenced',
              timingSummary.commenced.status === 'resumed' ? 'Work resumed (pre-update draft)' : 'Work commenced',
              timingSummary.commenced,
            )}
            {renderAutomaticMilestoneRow('tech-signed', 'Technician signed', timingSummary.technicianSigned)}
            {renderAutomaticMilestoneRow('cust-signed', 'Customer signed', timingSummary.customerSigned)}
            {timingSummary.supervisorSigned.status !== 'not_applicable' &&
              renderAutomaticMilestoneRow('sup-signed', 'Supervisor signed', timingSummary.supervisorSigned)}
            {renderAutomaticMilestoneRow('completed', 'Work completed', timingSummary.completed)}
            {renderAutomaticMilestoneRow('submitted', 'Report submitted', timingSummary.submitted)}
            <tr>
              <td>Server accepted submission</td>
              <td>{timingSummary.submitted.actorName || timingSummary.commenced.actorName || '—'}</td>
              <td>Not applicable (server event)</td>
              <td>{formatOperationalSignOffTime(timingSummary.serverAccepted.serverReceivedAt || submittedAt)}</td>
              <td>Not applicable (server event)</td>
            </tr>
          </tbody>
        </table>

        <p style={{ marginTop: 6 }}>
          <strong>Recorded elapsed time:</strong> {timingSummary.recordedElapsed.label}.{' '}
          {timingSummary.recordedElapsed.disclaimer}
        </p>

        {timingSummary.clockWarnings.length > 0 && (
          <div style={{ marginTop: 4 }}>
            {timingSummary.clockWarnings.map((warning, index) => (
              <p key={`timing-warn-${index}`}><strong>Clock notice:</strong> {warning}</p>
            ))}
          </div>
        )}

        {hasCompletionHistory && (
          <div style={{ marginTop: 8 }}>
            <div className="jcr-field-label">Completion revalidation history</div>
            <table>
              <thead>
                <tr>
                  <th>Transition</th>
                  <th>Device time (South Africa)</th>
                  <th>Received by server (South Africa)</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {timingSummary.completionTransitions.map((item, idx) => (
                  <tr key={item.eventId || `transition-${idx}`}>
                    <td>{item.action === 'completed' ? 'Work completed' : 'Returned to incomplete'}</td>
                    <td>{formatOperationalSignOffTime(item.deviceTime)}</td>
                    <td>{formatOperationalSignOffTime(item.serverReceivedAt)}</td>
                    <td>{item.effective ? 'Effective completion' : 'Retained for audit'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {hasSignatureAuditChanges && (
          <div style={{ marginTop: 8 }}>
            <div className="jcr-field-label">Signature audit history</div>
            <table>
              <thead>
                <tr>
                  <th>Action</th>
                  <th>Signer</th>
                  <th>Device time (South Africa)</th>
                  <th>Received by server (South Africa)</th>
                  <th>Evidence ref</th>
                </tr>
              </thead>
              <tbody>
                {timingSummary.signatureAudit.map((entry, idx) => (
                  <tr key={entry.eventId || `sig-audit-${idx}`}>
                    <td>
                      {entry.action === 'signature_captured'
                        ? 'Signature captured'
                        : entry.action === 'signature_replaced'
                          ? 'Signature replaced'
                          : 'Signature cleared'}
                    </td>
                    <td>{entry.signerCategory || 'Other'}</td>
                    <td>{formatOperationalSignOffTime(entry.deviceTime)}</td>
                    <td>{formatOperationalSignOffTime(entry.serverReceivedAt)}</td>
                    <td>{entry.signatureEvidenceRef || entry.previousSignatureEvidenceRef || 'Unavailable'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {hasPriorSubmissionAttempts && (
          <div style={{ marginTop: 8 }}>
            <div className="jcr-field-label">Submission attempt audit history</div>
            <table>
              <thead>
                <tr>
                  <th>Submission ref</th>
                  <th>Device time (South Africa)</th>
                  <th>Received by server (South Africa)</th>
                  <th>Outcome</th>
                </tr>
              </thead>
              <tbody>
                {submissionAttempts.map((attempt, idx) => (
                  <tr key={attempt.eventId || `sub-attempt-${idx}`}>
                    <td>{attempt.clientSubmissionId || 'Unreferenced attempt'}</td>
                    <td>{formatOperationalSignOffTime(attempt.deviceTime)}</td>
                    <td>{formatOperationalSignOffTime(attempt.serverReceivedAt)}</td>
                    <td>{attempt.accepted ? 'Accepted report submission' : 'Prior unsuccessful attempt (retained for audit)'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {legacyManualEvents.length > 0 && (
          <div style={{ marginTop: 8 }}>
            <div className="jcr-field-label">Retained manual work-visit events</div>
            <table>
              <thead>
                <tr>
                  <th>Event</th>
                  <th>Technician</th>
                  <th>Device time (South Africa)</th>
                  <th>Received by server (South Africa)</th>
                  <th>Location</th>
                </tr>
              </thead>
              <tbody>
                {legacyManualEvents.map((event, index) => {
                  const name = event.user && typeof event.user === 'object'
                    ? `${event.user.firstName || ''} ${event.user.lastName || ''}`.trim() : '';
                  return (
                    <tr key={event._id || `legacy-${event.action}-${index}`}>
                      <td>{event.action === 'start' ? 'Start Work (manual)' : 'Finish Work (manual)'}</td>
                      <td>{name || 'Unavailable'}</td>
                      <td>{formatOperationalSignOffTime(event.deviceTime)}</td>
                      <td>{formatOperationalSignOffTime(event.serverReceivedAt)}</td>
                      <td>{recordedLocation(event.location, event.unavailableReason)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    );
  }

  const recorded = events.filter(event => event.action === 'start' || event.action === 'finish');
  const rows: JobCardWorkEvent[] = [...recorded];
  if (!recorded.some(event => event.action === 'start')) rows.unshift({ action: 'start' });
  if (!recorded.some(event => event.action === 'finish')) rows.push({ action: 'finish' });
  const multiple = recorded.filter(event => event.action === 'start').length > 1
    || recorded.filter(event => event.action === 'finish').length > 1;
  return (
    <div className="jcr-block jcr-keep" data-job-card-work-events="">
      <h2 className="jcr-section-title">Start and Finish</h2>
      {multiple && <p>Multiple recorded events are shown separately; no visits have been combined.</p>}
      <table>
        <thead><tr><th>Event</th><th>Technician</th><th>Device time (South Africa)</th><th>Received by server (South Africa)</th><th>Location</th></tr></thead>
        <tbody>{rows.map((event, index) => {
          const name = event.user && typeof event.user === 'object'
            ? `${event.user.firstName || ''} ${event.user.lastName || ''}`.trim() : '';
          return <tr key={event._id || `missing-${event.action}-${index}`}>
            <td>{event.action === 'start' ? 'Start Work' : 'Finish Work'}</td>
            <td>{name || 'Unavailable'}</td>
            <td>{formatOperationalSignOffTime(event.deviceTime)}</td>
            <td>{formatOperationalSignOffTime(event.serverReceivedAt)}</td>
            <td>{recordedLocation(event.location)}</td>
          </tr>;
        })}</tbody>
      </table>
    </div>
  );
}
