import type { JobCardAmendmentField } from '../lib/api';
import { amendmentValueText, readAmendmentParts, type AmendmentParts } from '../utils/jobCardAmendments';

function PartsCorrection({ value, onChange }: { value: unknown; onChange: (value: AmendmentParts) => void }) {
  const draft = value === undefined ? { noPartsUsed: false, parts: [] } : readAmendmentParts(value);
  if (!draft) return <div role="alert">Original structured value cannot be read. It has been retained.<button type="button" onClick={() => onChange({ noPartsUsed: false, parts: [] })}>Start an explicit structured correction</button></div>;
  return <div>
    <label><input type="checkbox" checked={draft.noPartsUsed} onChange={e => onChange({ ...draft, noPartsUsed: e.target.checked })} /> No parts used</label>
    {draft.noPartsUsed ? <p>Entered draft rows are retained until this dialog closes. Uncheck to restore them. Saving records a new no-parts declaration.</p> : <>
      {draft.parts.map((row, index) => {
        const change = (patch: Partial<typeof row>) => onChange({ ...draft, parts: draft.parts.map(p => p.rowId === row.rowId ? { ...p, ...patch } : p) });
        return <fieldset key={row.rowId} className="grid grid-cols-1 md:grid-cols-2 gap-3 border rounded p-3 my-2"><legend>Part {index + 1}</legend>
          <label className="block text-sm">Quantity<input className="block border rounded p-2 w-full" aria-label={`Part ${index + 1} quantity`} inputMode="decimal" value={row.quantity} onChange={e => change({ quantity: e.target.value })} /></label>
          <label className="block text-sm">Description<textarea className="block border rounded p-2 w-full" aria-label={`Part ${index + 1} description`} maxLength={2000} value={row.description} onChange={e => change({ description: e.target.value })} /></label>
          <label className="block text-sm">Part Number<input className="block border rounded p-2 w-full" aria-label={`Part ${index + 1} number`} maxLength={200} disabled={row.partNumberUnavailable} value={row.partNumber ?? ''} onChange={e => change({ partNumber: e.target.value })} /></label>
          <label><input type="checkbox" checked={row.partNumberUnavailable} onChange={e => change({ partNumberUnavailable: e.target.checked })} /> Part number not available</label>
          <button type="button" onClick={() => onChange({ ...draft, parts: draft.parts.filter(p => p.rowId !== row.rowId) })}>Remove part {index + 1}</button>
        </fieldset>;
      })}
      <button type="button" disabled={draft.parts.length >= 100} onClick={() => onChange({ ...draft, parts: [...draft.parts, { rowId: crypto.randomUUID(), quantity: '', description: '', partNumber: '', partNumberUnavailable: false }] })}>Add part</button>
    </>}
  </div>;
}

export function JobCardAmendmentFields({ fields, original, effective, draft, corrected, onChange }: {
  fields: JobCardAmendmentField[]; original: Record<string, unknown>; effective: Record<string, unknown>; draft: Record<string, unknown>; corrected: string[];
  onChange: (fieldId: string, value: unknown) => void;
}) {
  return <div>{fields.map(field => {
    const value = Object.prototype.hasOwnProperty.call(draft, field.fieldId) ? draft[field.fieldId] : effective[field.fieldId];
    const scalar = typeof value === 'string' || typeof value === 'number' ? String(value) : '';
    const props = { id: `amend-${field.fieldId}`, 'aria-label': field.label, className: 'block border rounded p-2 w-full' };
    let input;
    if (field.type === 'parts_used') input = <PartsCorrection value={value} onChange={next => onChange(field.fieldId, next)} />;
    else if (['yesno', 'checkbox', 'pass_fail', 'select'].includes(field.type)) {
      const options = field.type === 'pass_fail' ? ['pass', 'fail', 'na'] : ['yesno', 'checkbox'].includes(field.type) ? ['true', 'false'] : field.options || [];
      input = <select {...props} value={typeof value === 'boolean' ? String(value) : scalar} onChange={e => onChange(field.fieldId, e.target.value === '' ? '' : ['yesno', 'checkbox'].includes(field.type) ? e.target.value === 'true' : e.target.value)}><option value="">Unanswered</option>{options.map(option => <option key={option} value={option}>{option === 'true' ? 'Yes' : option === 'false' ? 'No' : option}</option>)}</select>;
    } else if (field.type === 'textarea') input = <textarea {...props} maxLength={10000} value={scalar} onChange={e => onChange(field.fieldId, e.target.value)} />;
    else input = <input {...props} type={field.type === 'number' ? 'number' : field.type === 'date' ? 'date' : 'text'} step={field.type === 'number' ? 'any' : undefined} maxLength={10000} value={scalar} onChange={e => onChange(field.fieldId, e.target.value)} />;
    return <section key={field.fieldId} className="border-t py-3"><label htmlFor={props.id} className="font-medium">{field.label}{corrected.includes(field.fieldId) ? ' — corrected' : ''}</label>{input}<details><summary>Current saved answer</summary><pre className="whitespace-pre-wrap">{amendmentValueText(effective[field.fieldId])}</pre></details><details><summary>Original submitted answer</summary><pre className="whitespace-pre-wrap">{amendmentValueText(original[field.fieldId])}</pre></details></section>;
  })}</div>;
}
