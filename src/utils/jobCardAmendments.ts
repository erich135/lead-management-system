import type { JobCardAmendmentField, OfficeReportPresentation } from '../lib/api';
import type { FieldValueEntry } from './fixedJobCardValues';

export interface AmendmentPart { rowId: string; quantity: string; description: string; partNumber: string | null; partNumberUnavailable: boolean }
export interface AmendmentParts { noPartsUsed: boolean; parts: AmendmentPart[] }
export function readAmendmentParts(value: unknown): AmendmentParts | null {
  if (!value || typeof value !== 'object') return null;
  const data = value as Partial<AmendmentParts>;
  if (typeof data.noPartsUsed !== 'boolean' || !Array.isArray(data.parts) || !data.parts.every(row => row && typeof row.rowId === 'string' && typeof row.quantity === 'string' && typeof row.description === 'string' && typeof row.partNumberUnavailable === 'boolean' && (typeof row.partNumber === 'string' || row.partNumber === null))) return null;
  return data as AmendmentParts;
}
export function amendmentValueText(value: unknown): string {
  if (value === undefined || value === null || value === '') return 'Unanswered';
  const parts = readAmendmentParts(value);
  if (parts) return parts.noPartsUsed ? 'No parts used' : parts.parts.map(row => `${row.quantity} × ${row.description} | ${row.partNumberUnavailable ? 'Part number not available' : row.partNumber ?? ''}`).join('\n');
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}
export function changedAmendmentAnswers(original: Record<string, unknown>, draft: Record<string, unknown>, fields: JobCardAmendmentField[]) {
  return fields.flatMap(field => {
    if (!Object.prototype.hasOwnProperty.call(draft, field.fieldId)) return [];
    let value = draft[field.fieldId];
    if (field.type === 'parts_used') {
      const parts = readAmendmentParts(value);
      if (parts) value = parts.noPartsUsed ? { noPartsUsed: true, parts: [] } : { noPartsUsed: false, parts: parts.parts.map(row => ({ ...row, partNumber: row.partNumberUnavailable ? null : row.partNumber })) };
    }
    return JSON.stringify(value) === JSON.stringify(original[field.fieldId]) ? [] : [{ fieldId: field.fieldId, value }];
  });
}
/** A fresh array; the original submission/evidence is never mutated. */
export function projectAmendmentAnswers(original: FieldValueEntry[], details?: OfficeReportPresentation): FieldValueEntry[] {
  const overrides = details?.answerOverrides || {};
  const result = original.map(entry => ({ ...entry, ...(Object.prototype.hasOwnProperty.call(overrides, entry.fieldId) ? { value: overrides[entry.fieldId] } : {}) }));
  for (const [fieldId, value] of Object.entries(overrides)) if (!result.some(entry => entry.fieldId === fieldId)) result.push({ fieldId, type: readAmendmentParts(value) ? 'parts_used' : typeof value === 'boolean' ? 'yesno' : 'text', value });
  return result;
}
export function amendmentPresentationAtRevision(details: OfficeReportPresentation | undefined, revision: number | null): OfficeReportPresentation | undefined {
  if (!details || revision === null) return details;
  const entries = (details.history || []).filter(entry => entry.revision <= revision).sort((a, b) => a.revision - b.revision);
  const noteEntries = entries.filter(entry => entry.notesOverride !== undefined);
  return { ...details, revision, overrides: entries[entries.length - 1]?.overrides || {}, fieldOverrides: {}, answerOverrides: Object.assign({}, ...entries.map(entry => entry.answerOverrides || {})), notesOverride: noteEntries[noteEntries.length - 1]?.notesOverride, history: entries.reverse() };
}
