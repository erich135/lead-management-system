import { describe, it, expect } from 'vitest';
import { changedAmendmentAnswers, projectAmendmentAnswers, amendmentValueText, amendmentPresentationAtRevision } from './jobCardAmendments';

describe('Stage 4 Office typed correction helpers', () => {
  const parts = { noPartsUsed: false, parts: [{ rowId: 'one', quantity: '0.5', description: 'Seal', partNumber: '0001-Az', partNumberUnavailable: false }] };
  it('retains original rows while canonicalising unavailable/no-parts declarations', () => {
    const fields = [{ fieldId: 'parts', type: 'parts_used', label: 'Parts', required: true }];
    const draft = { ...parts, parts: [{ ...parts.parts[0], partNumberUnavailable: true }] };
    expect(changedAmendmentAnswers({ parts }, { parts: draft }, fields)[0].value).toEqual({ ...draft, parts: [{ ...draft.parts[0], partNumber: null }] });
    expect(changedAmendmentAnswers({ parts }, { parts: { ...parts, noPartsUsed: true } }, fields)[0].value).toEqual({ noPartsUsed: true, parts: [] });
    expect(parts.parts[0].partNumber).toBe('0001-Az'); expect(draft.parts[0].partNumber).toBe('0001-Az');
  });
  it('projects current answers without changing original signatures or structured parts', () => {
    const original = [{ fieldId: 'hours', type: 'number', value: '1411' }, { fieldId: 'parts', type: 'parts_used', value: parts }, { fieldId: 'sig', type: 'signature', value: '', signatureData: 'original' }];
    const next = projectAmendmentAnswers(original, { revision: 1, overrides: {}, fieldOverrides: {}, answerOverrides: { hours: '1141' } });
    expect(next[0].value).toBe('1141'); expect(original[0].value).toBe('1411'); expect(next[1]).toEqual(original[1]); expect(next[2]).toEqual(original[2]);
    expect(amendmentValueText(parts)).toContain('0001-Az'); expect(amendmentValueText(parts)).not.toContain('[object Object]'); expect(amendmentValueText(false)).toBe('No'); expect(amendmentValueText(0)).toBe('0');
  });
  it('reconstructs each revision and the original without leaking later overrides', () => {
    const base = { createdAt: '2026-12-01Z', administrator: { id: 'admin', name: 'Admin' }, reason: 'Correction', changes: [] };
    const details = { revision: 2, overrides: { make: 'Later' }, fieldOverrides: {}, answerOverrides: { hours: '1150' }, history: [{ ...base, revision: 2, overrides: { make: 'Later' }, answerOverrides: { hours: '1150' } }, { ...base, revision: 1, overrides: {}, answerOverrides: { hours: '1141' } }] };
    expect(amendmentPresentationAtRevision(details, 0)?.answerOverrides).toEqual({}); expect(amendmentPresentationAtRevision(details, 1)?.answerOverrides).toEqual({ hours: '1141' }); expect(amendmentPresentationAtRevision(details, 1)?.overrides).toEqual({}); expect(details.history).toHaveLength(2);
  });
});
