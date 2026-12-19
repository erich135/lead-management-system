import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect } from 'vitest';
import { build } from 'esbuild';
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';
import { JobCardCorrectionHistoryView } from './fixedJobCardReports/JobCardAmendmentSummary';
import { FixedJobCardPrintView } from './FixedJobCardPrintView';

describe('Stage 4 accountable Office correction interface (checkpoints C/D)', () => {
  it('opens the real correction dialog, retains failed drafts/request identity, and sends typed Parts Used', async () => {
    const built = await build({ write: false, bundle: true, format: 'iife', platform: 'browser', jsx: 'automatic',
      stdin: { resolveDir: process.cwd(), loader: 'tsx', contents: `import React from'react';import{createRoot}from'react-dom/client';import{MemoryRouter}from'react-router-dom';import{JobCardSubmissions}from'./src/components/JobCardSubmissions';createRoot(document.getElementById('root')).render(<MemoryRouter><JobCardSubmissions/></MemoryRouter>);` },
      plugins: [{ name: 'isolated-capture-api', setup(b) {
        b.onLoad({ filter: /lib[\\/]api\.ts$/ }, () => ({ loader: 'ts', contents: `
          export const OFFICE_REPORT_FIELDS={make:'Machine make'};
          export async function getJobCardSubmissions(){return{submissions:[window.FIXTURE],pagination:{total:1}}}
          export async function getJobCardSubmission(){return{submission:structuredClone(window.FIXTURE)}}
          export async function getJobCardMachineAssociation(){return null}
          export async function getOfficeReportDetails(){return structuredClone(window.DETAILS)}
          export async function saveJobCardAmendment(id,body){window.SENT.push(structuredClone(body));if(window.FAIL)throw Error('Synthetic conflict');const d=window.DETAILS;d.revision++;const changes=(body.fieldValues||[]).map(update=>{const original=d.originalFieldValues.find(f=>f.fieldId===update.fieldId),previous=d.effectiveFieldValues.find(f=>f.fieldId===update.fieldId);const field=d.fields.find(f=>f.fieldId===update.fieldId);const change={...field,originalPresent:!!original,previousPresent:!!previous,originalValue:original?.value,previousValue:previous?.value,newValue:update.value};if(previous)previous.value=update.value;d.answerOverrides[update.fieldId]=update.value;return change;});d.history.unshift({revision:d.revision,administrator:{id:'synthetic-admin',name:'Synthetic Administrator',adminCodes:['SYN']},createdAt:'2026-12-01T09:00Z',reason:body.reason,changes:[],answerChanges:changes});return structuredClone(d)}
          export async function saveOfficeReportDetails(){throw Error('Wrong scalar correction path')}
          export async function archiveJobCardSubmission(){throw Error('Unexpected archive')}
          export async function restoreJobCardSubmission(){throw Error('Unexpected restore')}
        ` }));
        b.onLoad({ filter: /contexts[\\/]AuthContext\.tsx$/ }, () => ({ loader: 'ts', contents: 'export function useAuth(){return{isAdmin:window.IS_ADMIN}}' }));
        b.onLoad({ filter: /(?:FixedJobCardPrintView|InspectionReports|DeliveryNotes|JobCardMachineLink)\.tsx$/ }, args => ({ loader: 'tsx', contents: `export function ${path.basename(args.path, '.tsx')}(){return null}` }));
      } }] });
    const req = createRequire(path.resolve('../../tmp/erich08-api-release/package.json'));
    const browser = await req('puppeteer').launch({ headless: true, pipe: true, executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', args: ['--no-sandbox', '--disable-background-networking', '--disable-extensions', '--disable-sync'] });
    const results: unknown[] = [];
    try {
      for (const admin of [true, false]) {
        const page = await browser.newPage(), requests: string[] = [], errors: string[] = [];
        await page.setViewport({ width: 1280, height: 1000 });
        await page.setRequestInterception(true); page.on('request', (r: any) => { requests.push(r.url()); r.abort(); }); page.on('pageerror', (e: Error) => errors.push(e.message));
        await page.setContent('<html><body><div id="root"></div></body></html>');
        if (process.env.ARS_STAGE4_OFFICE_CSS) await page.addStyleTag({ content: fs.readFileSync(process.env.ARS_STAGE4_OFFICE_CSS, 'utf8') });
        await page.evaluate(isAdmin => {
          const w = window as any; w.IS_ADMIN = isAdmin; w.SENT = []; w.FAIL = true;
          if (!crypto.randomUUID) Object.defineProperty(crypto, 'randomUUID', { value: () => Array.from(crypto.getRandomValues(new Uint8Array(16))).map(x => x.toString(16).padStart(2, '0')).join('') });
          const parts = { noPartsUsed: false, parts: [{ rowId: 'original', quantity: '0.5', description: 'Seal', partNumber: '0001-Az', partNumberUnavailable: false }] };
          w.FIXTURE = { _id: 'synthetic-stage4', reportNumber: '2087', submittedAt: '2026-12-01Z', job: { jobNumber: '2087' }, template: { name: 'Synthetic report' }, fieldValues: [{ fieldId: 'hours', type: 'number', value: '1411' }, { fieldId: 'parts', type: 'parts_used', value: parts }] };
          w.DETAILS = { reference: '2087', revision: 0, effective: { make: 'Original' }, original: { make: 'Original' }, overrides: {}, fieldOverrides: {}, answerOverrides: {}, originalSnapshotAvailable: true, history: [], originalFieldValues: structuredClone(w.FIXTURE.fieldValues), effectiveFieldValues: structuredClone(w.FIXTURE.fieldValues), fields: [{ fieldId: 'hours', label: 'Hours', type: 'number', required: true }, { fieldId: 'parts', label: 'Parts Used', type: 'parts_used', required: true }], impact: { machine: { id: 'machine-id', hours: 1411, nextServiceHours: 1500 }, jobId: 'job-id', customerId: 'customer-id', readingIds: ['reading-id'], rsrIds: ['rsr-id'], warning: 'Machine GA90 still shows 1411 hours. Related records are not reconciled.' } };
        }, admin);
        await page.addScriptTag({ content: built.outputFiles[0].text });
        const click = (label: string) => page.evaluate(text => { const b = [...document.querySelectorAll('button')].find(e => e.textContent?.trim() === text); if (!b) throw Error('Missing ' + text); b.click(); }, label);
        await page.waitForFunction(() => [...document.querySelectorAll('button')].some(e => e.textContent === 'Job Card Submissions'));
        await click('Job Card Submissions'); await page.waitForFunction(() => document.body.textContent?.includes('2087'));
        if (!admin) { expect(await page.evaluate(() => [...document.querySelectorAll('button')].some(e => e.textContent?.trim() === 'Edit'))).toBe(false); await page.close(); continue; }
        await click('Edit'); await page.waitForSelector('[aria-label="Hours"]');
        expect(await page.$eval('[aria-label="Hours"]', (e: HTMLInputElement) => e.value)).toBe('1411');
        expect(await page.evaluate(() => document.body.textContent?.includes('Machine GA90 still shows 1411'))).toBe(true);
        await page.click('[aria-label="Hours"]', { clickCount: 3 }); await page.keyboard.press('Backspace'); await page.type('[aria-label="Hours"]', '1141');
        await click('Save correction'); await page.waitForFunction(() => document.body.textContent?.includes('A reason for the correction is required.'));
        expect(await page.evaluate(() => (window as any).SENT.length)).toBe(0);
        await page.evaluate(() => { const label = [...document.querySelectorAll('label')].find(e => e.textContent?.startsWith('Reason for correction')); (label?.querySelector('textarea') as HTMLElement).setAttribute('data-reason', ''); });
        await page.type('textarea[data-reason]', 'Transposed hours and corrected parts quantity');
        await page.click('[aria-label="Part 1 quantity"]', { clickCount: 3 }); await page.keyboard.press('Backspace'); await page.type('[aria-label="Part 1 quantity"]', '1.25');
        // No-parts toggle must retain local rows and restore them.
        const toggle = (label: string) => page.evaluate(text => { const el = [...document.querySelectorAll('label')].find(e => e.textContent?.trim() === text); (el?.querySelector('input') as HTMLInputElement).click(); }, label);
        await toggle('No parts used'); await toggle('No parts used');
        expect(await page.$eval('[aria-label="Part 1 quantity"]', (e: HTMLInputElement) => e.value)).toBe('1.25');
        await click('Save correction'); await page.waitForFunction(() => (window as any).SENT.length === 1);
        await page.waitForFunction(() => document.body.textContent?.includes('Your unsaved correction is retained.'));
        expect(await page.$eval('[aria-label="Hours"]', (e: HTMLInputElement) => e.value)).toBe('1141');
        await page.$eval('[role="dialog"]', (e: HTMLElement) => { e.scrollTop = 0; });
        await page.screenshot({ path: path.join(process.env.ARS_STAGE3_OUTPUT!, 'office-correction-error-retained.png'), fullPage: true });
        await page.evaluate(() => { (window as any).FAIL = false; }); await click('Save correction'); await page.waitForFunction(() => (window as any).SENT.length === 2);
        const evidence = await page.evaluate(() => ({ sent: (window as any).SENT, original: (window as any).FIXTURE.fieldValues }));
        expect(evidence.sent[0]).toEqual(evidence.sent[1]); expect(evidence.sent[0].fieldValues).toEqual([{ fieldId: 'hours', value: '1141' }, { fieldId: 'parts', value: { noPartsUsed: false, parts: [{ rowId: 'original', quantity: '1.25', description: 'Seal', partNumber: '0001-Az', partNumberUnavailable: false }] } }]);
        expect(evidence.original[0].value).toBe('1411'); expect(evidence.original[1].value.parts[0].quantity).toBe('0.5'); expect(errors).toEqual([]); expect(requests).toEqual([]);
        await page.waitForFunction(() => document.body.textContent?.includes('Hours — corrected'));
        await page.$eval('[role="dialog"]', (e: HTMLElement) => { e.scrollTop = 0; });
        await page.screenshot({ path: path.join(process.env.ARS_STAGE3_OUTPUT!, 'office-correction-interface.png'), fullPage: true });
        results.push(evidence); await page.close();
      }
    } finally { await browser.close(); }
    fs.writeFileSync(path.join(process.env.ARS_STAGE3_OUTPUT!, 'OFFICE-CORRECTION-UI.json'), JSON.stringify(results, null, 2));
  }, 60000);
  it('shows accountable original/previous/new values and original-signature limits', () => {
    const html = renderToStaticMarkup(<JobCardCorrectionHistoryView history={[{ revision: 2, createdAt: '2026-12-01T09:00Z', administrator: { id: 'admin', name: 'Actual Admin', adminCodes: ['SYN'] }, reason: 'Transposed hours', changes: [], answerChanges: [{ fieldId: 'hours', label: 'Hours', type: 'number', originalPresent: true, previousPresent: true, originalValue: '1411', previousValue: '1141', newValue: '1150' }] }]} />);
    for (const value of ['1411', '1141', '1150', 'Actual Admin', 'SYN', 'Transposed hours', 'Revision 2']) expect(html).toContain(value);
  });
  it('uses effective headers without mutating originals and blocks pending-photo exports', () => {
    const original = [{ fieldId: 'hours', type: 'number', value: '1411' }];
    const html = renderToStaticMarkup(<FixedJobCardPrintView submissionId="synthetic-report" completionState="pending_photos" template={{ name: 'Report', sections: [{ id: 'header', title: 'Header', type: 'header', fields: [{ id: 'hours', label: 'Hours', type: 'machineField', machineFieldKey: 'machineHours' }] }] }} fieldValues={original} machine={{ machineHours: 1411 }} officeDetails={{ revision: 1, overrides: {}, fieldOverrides: {}, answerOverrides: { hours: '1141' } }} onClose={() => undefined} />);
    expect(html).toContain('1141'); expect(html).toContain('Signatures apply to the original submission only.'); expect(html).not.toContain('1141 †'); expect(html).toContain('Export unavailable'); expect(original[0].value).toBe('1411');
  });
});
