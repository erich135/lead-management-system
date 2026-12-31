import type { JobCardTimingMilestone, JobCardTimingSummary } from '../../lib/api';

/** Shared formatting; the caller supplies the source, with no timestamp fallback. */
export function formatOperationalSignOffTime(value?: string | null): string {
  const date = value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime())
    ? new Intl.DateTimeFormat('en-ZA', {
        timeZone: 'Africa/Johannesburg', year: 'numeric', month: 'short', day: '2-digit',
        hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
      }).format(date)
    : 'Unavailable';
}

export function operationalSignOffLabel(identity: string): string {
  const signer = /tech|serviced by/i.test(identity) ? 'Technician '
    : /cust|client/i.test(identity) ? 'Customer '
    : /supervisor|super_date/i.test(identity) ? 'Supervisor ' : '';
  return `${signer}sign-off reference (Finish Work — device time)`;
}

function milestoneSignOffValue(milestone?: JobCardTimingMilestone | null): string {
  if (!milestone) return 'Unavailable';
  if (milestone.status === 'recorded') return formatOperationalSignOffTime(milestone.deviceTime);
  if (milestone.status === 'not_signed') return 'Not signed';
  if (milestone.status === 'not_applicable') return 'Not applicable';
  return 'Unavailable';
}

/**
 * Uses actual independently captured signature timestamps for newly instrumented reports,
 * while preserving the legacy Finish Work sign-off reference for historical reports.
 */
export function resolveSignatureSignOffDisplay(input: {
  identity: string;
  signatureFieldId?: string;
  timingSummary?: JobCardTimingSummary;
  finishWorkDeviceTime?: string | null;
}): { label: string; value: string } {
  const { identity, signatureFieldId, timingSummary, finishWorkDeviceTime } = input;
  if (timingSummary?.mode === 'automatic') {
    const isTech = /tech|serviced by/i.test(identity);
    const isCust = /cust|client/i.test(identity);
    const isSup = /supervisor|super_date|super_sig/i.test(identity);
    const signerLabel = isTech ? 'Technician' : isCust ? 'Customer' : isSup ? 'Supervisor' : 'Sign-off';
    const byField = signatureFieldId ? timingSummary.signaturesByFieldId?.[signatureFieldId] : undefined;
    const byCategory = isTech
      ? timingSummary.technicianSigned
      : isCust
        ? timingSummary.customerSigned
        : isSup
          ? timingSummary.supervisorSigned
          : undefined;
    const milestone = byField ?? byCategory;
    return {
      label: `${signerLabel} signed (device time)`,
      value: milestoneSignOffValue(milestone),
    };
  }
  return {
    label: operationalSignOffLabel(identity),
    value: formatOperationalSignOffTime(finishWorkDeviceTime),
  };
}

/** The same document reference may appear at each signature on legacy reports; automatic reports use actual signature capture times. */
export function OperationalSignOffReference({ submittedAt, finishWorkClockWarning, timingSummary }: {
  submittedAt?: string | null;
  finishWorkClockWarning?: boolean;
  timingSummary?: JobCardTimingSummary;
}) {
  if (timingSummary?.mode === 'automatic') {
    return (
      <div className="jcr-block jcr-keep" data-automatic-sign-off-reference="">
        <div className="jcr-field-label">Server accepted submission</div>
        <div className="jcr-field-value">{formatOperationalSignOffTime(submittedAt)}</div>
        {timingSummary.submitted.status === 'recorded' && (
          <>
            <div className="jcr-field-label">Report submitted (device time)</div>
            <div className="jcr-field-value">{formatOperationalSignOffTime(timingSummary.submitted.deviceTime)}</div>
          </>
        )}
        <div className="jcr-field-label">Recorded elapsed time</div>
        <div className="jcr-field-value">{timingSummary.recordedElapsed.label}</div>
        <p>{timingSummary.recordedElapsed.disclaimer}</p>
        <p>Each signature timestamp reflects the independently captured device time (South Africa) when that signature was recorded, not a shared Finish Work approximation.</p>
        {timingSummary.clockWarnings.map((warning, idx) => (
          <p key={`clock-warning-${idx}`}>{warning}</p>
        ))}
      </div>
    );
  }
  return (
    <div className="jcr-block jcr-keep">
      <div className="jcr-field-label">Server accepted submission</div>
      <div className="jcr-field-value">{formatOperationalSignOffTime(submittedAt)}</div>
      <p>Each sign-off reference uses the same recorded Finish Work device time (South Africa) as an operational approximation, not an independently verified signature capture time.</p>
      {finishWorkClockWarning && <p>Finish Work device time is later than its event server receipt. Device/server clocks may differ; the recorded values have not been adjusted.</p>}
    </div>
  );
}
