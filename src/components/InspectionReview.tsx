import { useEffect, useRef, useState } from 'react';
import {
  getAuthToken, getInspectionReview, openInspectionPrint, releaseInspection,
  type InspectionListItem, type InspectionReviewSummary,
} from '../lib/api';

interface Props {
  inspection: InspectionListItem;
  onClose: () => void;
  onReleased: (reference: string) => void;
}

function validSummary(value: InspectionReviewSummary, reference?: string) {
  return !!reference && value?.referenceNumber === reference && Array.isArray(value.blockers)
    && value.blockers.every(b => typeof b === 'string' && b.trim())
    && typeof value.reason === 'string' && typeof value.templateName === 'string'
    && (value.templateVersion == null || ['number', 'string'].includes(typeof value.templateVersion))
    && Number.isInteger(value.answerCount) && value.answerCount >= 0
    && Number.isInteger(value.photoCount) && value.photoCount >= 0
    && (value.blockers.length > 0 || (value.templateName.trim() && String(value.templateVersion ?? '').trim()
      && typeof value.token === 'string' && value.token.trim()));
}

export function InspectionReview({ inspection, onClose, onReleased }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const session = useRef(getAuthToken());
  const attempt = useRef(0);
  const lock = useRef(false);
  const [summary, setSummary] = useState<InspectionReviewSummary | null>(null);
  const [error, setError] = useState('');
  const [reason, setReason] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [ready, setReady] = useState(false);
  const [opened, setOpened] = useState(false);
  const [saving, setSaving] = useState(false);
  const [expired, setExpired] = useState(false);
  const { _id: id, referenceNumber } = inspection;
  const sessionMatches = () => !!session.current && session.current === getAuthToken();

  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    let active = true;
    getInspectionReview(id).then(result => {
      if (!active) return;
      if (!session.current || session.current !== getAuthToken() || !validSummary(result, referenceNumber)) {
        setError('The review could not be verified. Close and reopen the inspection.');
        return;
      }
      setSummary(result);
    }).catch(err => {
      if (active) setError(err instanceof Error ? err.message : 'Unable to load this review.');
    });
    return () => { active = false; attempt.current++; element.close(); };
  }, [id, referenceNumber]);

  function view() {
    const current = ++attempt.current;
    setReady(false);
    setConfirmed(false);
    setOpened(false);
    setError('');
    if (!sessionMatches()) {
      setError('Your session changed. Close this review and sign in again.');
      return;
    }
    setOpened(true);
    void openInspectionPrint(id, (photos, legacy) => {
      if (current !== attempt.current) return;
      if (!sessionMatches() || photos !== summary?.photoCount || legacy) {
        setError('The photographs could not be verified against this review. Close and reopen the inspection.');
        return;
      }
      setReady(true);
    }).catch(err => {
      if (current !== attempt.current) return;
      setOpened(false);
      setError(err instanceof Error ? err.message : 'The inspection could not be opened.');
    });
  }

  const note = reason.trim();
  const eligible = !!summary && !summary.blockers.length && !expired;
  const canRelease = eligible && ready && confirmed && note.length >= 10 && note.length <= 1000 && !saving;

  async function release() {
    if (!summary || !canRelease || lock.current) return;
    if (!sessionMatches()) {
      setError('Your session changed. Close this review and sign in again.');
      return;
    }
    lock.current = true;
    setSaving(true);
    setError('');
    try {
      const result = await releaseInspection(id, summary.token, note);
      if (result?.reviewState !== 'accepted' || result.referenceNumber !== referenceNumber || !sessionMatches()) {
        throw new Error('The release could not be confirmed.');
      }
      onReleased(result.referenceNumber);
    } catch (err) {
      setExpired(true);
      setConfirmed(false);
      setError((err instanceof Error ? err.message : 'Release unconfirmed.') + ' Close and check the refreshed list before trying again.');
    } finally {
      lock.current = false;
      setSaving(false);
    }
  }

  return (
    <dialog ref={dialog} aria-labelledby="inspection-review-title" aria-describedby="inspection-review-reference"
      onCancel={event => { event.preventDefault(); if (!lock.current) onClose(); }}
      className="m-auto w-[calc(100%-1.5rem)] max-w-xl rounded-xl bg-white p-0 text-slate-900 shadow-2xl backdrop:bg-black/50 print:hidden">
      <div className="flex max-h-[88dvh] flex-col text-sm">
        <header className="border-b border-slate-200 px-5 py-4">
          <h2 id="inspection-review-title" className="text-lg font-bold">Review &amp; Release</h2>
          <p id="inspection-review-reference" className="mt-1 break-words text-slate-600">
            {referenceNumber} &middot; {inspection.siteLabel || 'Inspection'}
          </p>
        </header>
        <div className="space-y-4 overflow-y-auto px-5 py-4">
          {!summary && !error && <p role="status">Checking the inspection and original template...</p>}
          {summary && <>
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-950">
              <p className="font-semibold">Customer release on hold</p>
              <p className="mt-1">{summary.reason}</p>
            </div>
            <div>
              <p className="break-words font-semibold">{summary.templateName || 'Template unavailable'}{summary.templateVersion ? ' · Version ' + summary.templateVersion : ''}</p>
              <p className="text-slate-600">{summary.answerCount} recorded answers &middot; {summary.photoCount} photos</p>
            </div>
            {summary.blockers.length > 0 && <div role="alert" className="text-red-800">
              <p className="font-semibold">This inspection cannot be released yet.</p>
              <ul className="mt-1 list-disc space-y-1 pl-5">{summary.blockers.map((item, i) => <li key={i}>{item}</li>)}</ul>
            </div>}
            {!expired && <>
              <button type="button" disabled={saving} onClick={view} className="rounded-md border border-[#0969a9] px-3 py-2 font-semibold text-[#075a8f]">
                Open report and photos in a new tab
              </button>
              {opened && <p role="status" className="text-slate-600">
                {ready ? 'Report loaded. Check the answers and open each photo before confirming.' : 'Waiting for the full report. Check the report tab for missing photos or errors.'}
              </p>}
              <p className="text-slate-600">If anything is wrong, close this review. Use Edit Report Details, Correct Customer / Machine or Add photos where applicable. Refer unresolved checklist or safety issues to the supervisor.</p>
            </>}
            {eligible && <>
              <label className="block">
                <span className="font-semibold">Internal review note</span>
                <span className="mt-1 block text-xs text-slate-600">Record what you checked and why release is appropriate. At least 10 characters.</span>
                <textarea rows={3} maxLength={1000} disabled={saving} value={reason} onChange={e => setReason(e.target.value)}
                  className="mt-2 block w-full rounded-md border border-slate-400 p-2" />
              </label>
              <label className="flex items-start gap-2">
                <input type="checkbox" className="mt-1 shrink-0" checked={confirmed} disabled={!ready || saving} onChange={e => setConfirmed(e.target.checked)} />
                <span>I checked the template version, customer, machine, answers and photos. I approve this inspection for customer issue.</span>
              </label>
            </>}
          </>}
        </div>
        <footer className="border-t border-slate-200 px-5 py-3">
          {error && <p role="alert" className="mb-3 max-h-24 overflow-y-auto break-words text-red-800">{error}</p>}
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" onClick={() => { if (!lock.current) onClose(); }} disabled={saving}
              className="rounded-md border border-slate-300 px-4 py-2">Close</button>
            {eligible && <button type="button" onClick={() => void release()} disabled={!canRelease}
              className="rounded-md bg-[#0969a9] px-4 py-2 font-semibold text-white disabled:bg-slate-200 disabled:text-slate-500">
              {saving ? 'Releasing...' : 'Approve & Release'}
            </button>}
          </div>
        </footer>
      </div>
    </dialog>
  );
}
