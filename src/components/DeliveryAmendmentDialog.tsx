import { noteDocuments, type NoteDocumentType } from '../lib/noteDocuments';
import { useEffect, useRef, useState } from 'react';
import { getDeliveryAmendments, saveDeliveryAmendment, type DeliveryAmendments, type DeliveryCorrectionValues } from '../lib/api';

const labels = { orderReference: 'Order / reference', comments: 'Comments' };
const input = 'block mt-1 w-full rounded-lg border border-slate-300 p-2 font-normal';
export function DeliveryAmendmentDialog({ id, onClose, onSaved, documentType = 'delivery' }: {
  documentType?: NoteDocumentType; id: string; onClose: () => void; onSaved: (reference: string, revision: number) => void;
}) {
  const wording = noteDocuments[documentType];
  const [data, setData] = useState<DeliveryAmendments | null>(null);
  const [values, setValues] = useState<DeliveryCorrectionValues>({ orderReference: '', comments: '' });
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const lock = useRef(false);
  useEffect(() => {
    let active = true;
    getDeliveryAmendments(id, documentType).then(result => {
      if (active) { setData(result); setValues(result.effective); }
    }).catch(e => { if (active) setError(e.message || `Could not load this ${wording.noun}.`); });
    return () => { active = false; };
  }, [id, documentType]);
  const changed: Partial<DeliveryCorrectionValues> = {};
  if (data) for (const field of Object.keys(labels) as (keyof DeliveryCorrectionValues)[]) {
    if (values[field] !== data.effective[field]) changed[field] = values[field];
  }
  async function save() {
    if (!data || lock.current || !reason.trim() || !Object.keys(changed).length) return;
    lock.current = true;
    setSaving(true);
    setError('');
    try {
      const result = await saveDeliveryAmendment(id, data.revision, changed, reason.trim(), documentType);
      onSaved(data.reference, result.revision);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not confirm the save. Check the history before retrying.');
    } finally { lock.current = false; setSaving(false); }
  }
  return <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3 print:hidden">
    <section role="dialog" aria-modal="true" aria-labelledby="edit-delivery-title" className="max-h-[90vh] w-full max-w-xl overflow-auto rounded-xl bg-white p-5 text-sm">
      <h2 id="edit-delivery-title" className="text-xl font-bold">Edit {wording.label.toLowerCase()} {data?.reference}</h2>
      <p className="my-3 text-slate-600">View &amp; Print shows the latest saved details. The signed original and correction history stay in Office.</p>
      {!data && !error && <p role="status">Loading {wording.noun} details…</p>}
      {data && <fieldset className="space-y-3" disabled={saving}>
        <details><summary className="cursor-pointer text-[#0969a9]">Signed details and correction history ({data.revision})</summary>
          <div className="mt-2 space-y-2 whitespace-pre-wrap break-words rounded bg-slate-50 p-3">
            <p>Original order / reference · {data.original.orderReference || '—'}</p>
            <p>Original comments · {data.original.comments || '—'}</p>
            {data.history.map(h => <div key={h.revision} className="border-t pt-2">
              <strong>Revision {h.revision} · {h.administrator.name}</strong>
              <p>{new Date(h.createdAt).toLocaleString('en-ZA', { timeZone: 'Africa/Johannesburg' })} SAST</p>
              {h.changes.map(c => <p key={c.field}>{labels[c.field]} · {c.previousValue || '—'} → {c.newValue || '—'}</p>)}
              <p>Reason · {h.reason}</p>
            </div>)}
          </div>
        </details>
        <label className="block font-semibold">Order / reference<input className={input} maxLength={200} value={values.orderReference} onChange={e => setValues({ ...values, orderReference: e.target.value })}/></label>
        <label className="block font-semibold">Comments<textarea className={input} rows={3} maxLength={2000} value={values.comments} onChange={e => setValues({ ...values, comments: e.target.value })}/></label>
        <label className="block font-semibold">Reason for correction (required)<textarea className={input} required rows={2} maxLength={1000} value={reason} onChange={e => setReason(e.target.value)}/></label>
      </fieldset>}
      {error && <p role="alert" className="mt-3 text-red-700">{error}</p>}
      <div className="mt-4 flex justify-end gap-3">
        <button disabled={saving} onClick={onClose} className="rounded border px-4 py-2">Cancel</button>
        <button disabled={!data || saving || !reason.trim() || !Object.keys(changed).length} onClick={() => void save()}
          className="rounded bg-[#0969a9] px-4 py-2 font-semibold text-white disabled:opacity-50">{saving ? 'Saving…' : 'Save correction'}</button>
      </div>
    </section>
  </div>;
}
