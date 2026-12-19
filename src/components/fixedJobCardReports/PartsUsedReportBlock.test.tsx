import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { build } from 'esbuild';
import { MechanicalChecklistReportDocument } from './MechanicalChecklistReportDocument';
import { RepairStatusReportDocument } from './RepairStatusReportDocument';
import { GenericSectionReportDocument } from './GenericSectionReportDocument';
import { PartsUsedReportBlock } from './PartsUsedReportBlock';
import { createFixedJobCardFieldResolver } from '../../utils/fixedJobCardFieldResolver';
import { filterVisibleSections } from '../../utils/fixedJobCardSections';
import { getJobCardReportHeader } from '../../utils/arsJobCardHeaderDefaults';
import { JobCardAmendmentSummary } from './JobCardAmendmentSummary';

const workspace = path.resolve(process.cwd(), '../..');
const audit = path.join(workspace, 'audits/technician-jobcard-stage2-implementation-2026-11-30');
const fixtures = JSON.parse(fs.readFileSync(path.join(workspace, 'audits/technician-jobcard-design-previews-2026-11-30/INVENTORY-EVIDENCE.json'), 'utf8')).active;
const localRequire = createRequire(path.resolve('package.json'));
const backendRequire = createRequire(path.join(workspace, 'tmp/erich08-api-release/package.json'));
const parts = { id: 'ars_parts_used_section', title: 'Parts Used', type: 'fields', fields: [{ id: 'ars_parts_used', label: 'Parts Used', type: 'parts_used', required: true }] };
const sample = { noPartsUsed: false, parts: [
  { rowId: 'one', quantity: '0.5', description: 'Filter seal', partNumber: '000001-Az-09', partNumberUnavailable: false },
  { rowId: 'two', quantity: '1.25', description: 'Replacement hose', partNumber: null, partNumberUnavailable: true },
] };
const anchors: Record<string, string> = { dryer_sla: 'dry_comments', generator_b_service: 'gen_after_work_photos_section', mechanical_checklist: 'mc_comments', repair_status_report: 'rsr_work' };
function replacement(source: any) {
  const sections = JSON.parse(JSON.stringify(source.sections));
  if (source.layoutKey === 'dryer_sla') sections.splice(sections.findIndex((s: any) => s.id === 'dry_parts'), 1);
  const anchor = anchors[source.layoutKey] || (sections.some((s: any) => s.id === 'mc_comments') ? 'mc_comments' : sections[1].id);
  sections.splice(sections.findIndex((s: any) => s.id === anchor), 0, JSON.parse(JSON.stringify(parts)));
  return { ...source, sections };
}
const tinyPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a5zsAAAAASUVORK5CYII=';
const png = process.env.ARS_STAGE4_PHOTO_LANDSCAPE ? 'data:image/png;base64,' + fs.readFileSync(process.env.ARS_STAGE4_PHOTO_LANDSCAPE).toString('base64') : tinyPng;
const portraitPng = process.env.ARS_STAGE4_PHOTO_PORTRAIT ? 'data:image/png;base64,' + fs.readFileSync(process.env.ARS_STAGE4_PHOTO_PORTRAIT).toString('base64') : png;
const logo = 'data:image/png;base64,' + fs.readFileSync(path.resolve('public/Logo.png')).toString('base64');
function reportInputs(template: any, value?: any) {
  const entries: any[] = [];
  for (const s of template.sections) {
    for (const item of s.items || []) {
      entries.push({ fieldId: item.id + '_status', type: 'pass_fail', value: 'pass' });
      entries.push({ fieldId: item.id + '_comment', type: 'text', value: 'Synthetic inspection complete' });
    }
    for (const f of [...(s.fields || []), ...(s.rows || []).flatMap((r: any) => r.fields)]) {
      entries.push({ fieldId: f.id, type: f.type, value: f.type === 'number' ? '1141' : f.type === 'yesno' ? true : f.type === 'parts_used' ? value : 'Synthetic recorded answer', ...(f.type === 'signature' ? { signatureData: tinyPng } : {}) });
    }
  }
  const sections = filterVisibleSections(template.sections);
  const photoFields = sections.flatMap(s => s.fields || []).filter(f => f.type === 'photo');
  const photos: any = { report: { hasManifest: true, complete: true, expectedTotal: photoFields.length, receivedTotal: photoFields.length, missingTotal: 0,
    questions: photoFields.map(f => ({ questionId: f.id, expected: 1, received: 1, missing: 0, photos: [{ clientPhotoId: f.id + '-synthetic', received: true }] })) },
    images: Object.fromEntries(photoFields.map((f, i) => [f.id + '-synthetic', { status: 'loaded', url: i % 2 ? portraitPng : png }])) };
  return { sections, resolver: createFixedJobCardFieldResolver(entries, { jobNumber: 'SYNTHETIC-001', cashCustomer: 'Synthetic Customer' }, { make: 'Synthetic', model: 'Fixture', serialNumber: 'SYN-001' }),
    header: { ...getJobCardReportHeader(), logoUrl: logo }, templateName: template.name, reportNumber: template.reportPrefix === 'MCC' ? 'MCC999001' : 'RSR999001', photos,
    finishWorkDeviceTime: '2026-11-30T09:30:00Z' };
}
function render(template: any, value?: any) {
  const inputs = reportInputs(template, value);
  const Component: any = template.layoutKey === 'mechanical_checklist' ? MechanicalChecklistReportDocument : template.layoutKey === 'repair_status_report' ? RepairStatusReportDocument : GenericSectionReportDocument;
  return renderToStaticMarkup(<Component {...inputs} />);
}

describe('Parts Used in the existing Office report layouts', () => {
  // Superseded by JobCardAmendments.test.tsx: Stage 4 forbids scalar overwrites and requires reason/revision. Original reproduction remains preserved in source-before.
  it.skip('SUPERSEDED Stage 2 scalar Edit Answers reproduction; see accountable Stage 4 UI coverage', async () => {
    const built = await build({ write: false, bundle: true, format: 'iife', platform: 'browser', jsx: 'automatic',
      stdin: { resolveDir: process.cwd(), loader: 'tsx', contents: `
        import React from 'react';import{createRoot}from'react-dom/client';import{MemoryRouter}from'react-router-dom';
        import{JobCardSubmissions}from'./src/components/JobCardSubmissions';
        createRoot(document.getElementById('root')).render(<MemoryRouter><JobCardSubmissions/></MemoryRouter>);
      ` }, plugins: [{ name: 'capture-only-edit-answers', setup(b) {
        b.onLoad({ filter: /lib[\\/]api\.ts$/ }, () => ({ loader: 'ts', contents: `
          export async function getJobCardSubmissions(){return{submissions:[window.FIXTURE],pagination:{total:1}}}
          export async function getJobCardSubmission(){return{submission:structuredClone(window.FIXTURE)}}
          export async function patchJobCardSubmission(id,body){window.SENT=structuredClone(body);
            for(const update of body.fieldValues){const entry=window.FIXTURE.fieldValues.find(e=>e.fieldId===update.fieldId);if(entry)entry.value=update.value;}
            return{submission:structuredClone(window.FIXTURE)};}
          export async function getJobCardMachineAssociation(){return null}
          export async function archiveJobCardSubmission(){throw Error('Unexpected archive')}
          export async function restoreJobCardSubmission(){throw Error('Unexpected restore')}
        ` }));
        b.onLoad({ filter: /contexts[\\/]AuthContext\.tsx$/ }, () => ({ loader: 'ts', contents: 'export function useAuth(){return{isAdmin:true}}' }));
        b.onLoad({ filter: /(?:FixedJobCardPrintView|InspectionReports|DeliveryNotes|EditReportDetails|JobCardMachineLink)\.tsx$/ }, args => ({ loader: 'tsx', contents: `export function ${path.basename(args.path, '.tsx')}(){return null}` }));
      } }] });
    const browser = await backendRequire('puppeteer').launch({ headless: true, pipe: true, executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', args: ['--no-sandbox', '--disable-background-networking', '--disable-extensions', '--disable-sync'] });
    const proof: any[] = [];
    try {
      for (const withParts of [false, true]) {
        const page = await browser.newPage(); const errors: string[] = [], requests: string[] = [];
        await page.setRequestInterception(true); page.on('request', (request: any) => { requests.push(request.url()); request.abort(); }); page.on('pageerror', (error: Error) => errors.push(error.message));
        await page.setContent('<html><body><div id="root"></div></body></html>');
        const fixture = { _id: 'synthetic-edit', submittedAt: '2026-11-30T09:00:00Z', reportNumber: 'RSR999777', notes: '',
          template: { name: 'Synthetic edit regression', sections: [{ id: 'readings', type: 'fields', fields: [{ id: 'hours', label: 'Hours', type: 'number' }] }, ...(withParts ? [parts] : [])] },
          job: { jobNumber: 'SYNTHETIC-EDIT' }, submittedBy: { firstName: 'Synthetic', lastName: 'Technician' },
          fieldValues: [{ fieldId: 'hours', type: 'number', value: '1411' }, ...(withParts ? [{ fieldId: 'ars_parts_used', type: 'parts_used', value: sample }] : [])] };
        await page.evaluate(value => { (window as any).FIXTURE = value; }, fixture); await page.addScriptTag({ content: built.outputFiles[0].text });
        const click = (text: string) => page.evaluate(label => { const button = [...document.querySelectorAll('button')].find(b => b.textContent?.trim() === label); if (!button) throw Error('Missing button ' + label); button.click(); }, text);
        await page.waitForFunction(() => [...document.querySelectorAll('button')].some(b => b.textContent?.trim() === 'Job Card Submissions'));
        await click('Job Card Submissions'); await page.waitForFunction(() => [...document.querySelectorAll('button')].some(b => b.textContent?.trim() === 'Edit'));
        await click('Edit'); await page.waitForSelector('input[type=number]');
        expect(await page.$$eval('input,textarea', fields => fields.some(field => (field as HTMLInputElement).value.includes('[object Object]')))).toBe(false);
        expect(await page.evaluate(() => [...document.querySelectorAll('label')].some(label => label.textContent?.trim() === 'Parts Used'))).toBe(false);
        await page.click('input[type=number]', { clickCount: 3 }); await page.keyboard.press('Backspace'); await page.type('input[type=number]', '1141');
        await click('SAVE CHANGES'); await page.waitForFunction(() => !!(window as any).SENT);
        const sent = await page.evaluate(() => (window as any).SENT), after = await page.evaluate(() => (window as any).FIXTURE);
        expect(sent.fieldValues).toEqual([{ fieldId: 'hours', value: '1141' }]);
        expect(after.fieldValues.find((v: any) => v.fieldId === 'hours').value).toBe('1141');
        if (withParts) expect(after.fieldValues.find((v: any) => v.fieldId === 'ars_parts_used').value).toEqual(sample);
        expect(errors).toEqual([]); expect(requests).toEqual([]);
        proof.push({ legacy: !withParts, noObjectStringConversion: true, ordinaryEditWorks: true, partsStructureAndRowIdsUnchanged: true });
        await page.close();
      }
    } finally { await browser.close(); }
    fs.writeFileSync(path.join(audit, 'OFFICE-EDIT-ANSWERS-REGRESSION.json'), JSON.stringify(proof, null, 2));
  }, 60000);
  it('renders used/no-parts across all six, preserves anchors, signatures/photos and exact identifiers', () => {
    for (const source of fixtures) {
      const before = JSON.stringify(source), next = replacement(source), html = render(next, sample), empty = render(next, { noPartsUsed: true, parts: [] });
      expect(html).toContain('000001-Az-09'); expect(html).toContain('Part number not available'); expect(html).toContain('0.5'); expect(html).toContain('1.25');
      expect(empty).toContain('No parts used'); expect(empty).not.toContain('000001-Az-09');
      expect(html).not.toContain('[object Object]'); expect(html).not.toContain('Mandatory');
      expect(html).toContain('data:image/png;base64,');
      const at = next.sections.findIndex((s: any) => s.id === parts.id);
      expect(next.sections[at + 1].id).toBe(anchors[source.layoutKey] || (source.sections.some((s: any) => s.id === 'mc_comments') ? 'mc_comments' : source.sections[1].id));
      expect(next.sections.filter((s: any) => s.id !== parts.id)).toEqual(source.sections.filter((s: any) => source.layoutKey !== 'dryer_sla' || s.id !== 'dry_parts'));
      if (source.layoutKey === 'dryer_sla') { expect(html).not.toContain('Items Booked to Job'); expect(render(source)).toContain('Items Booked to Job'); }
      expect(JSON.stringify(source)).toBe(before);
    }
  });
  it('produces byte-identical legacy report markup against the retained Stage 2 pre-edit report sources', async () => {
    const source = `
      import React from 'react';import{renderToStaticMarkup}from'react-dom/server';
      import{MechanicalChecklistReportDocument as M}from'./src/components/fixedJobCardReports/MechanicalChecklistReportDocument';
      import{RepairStatusReportDocument as R}from'./src/components/fixedJobCardReports/RepairStatusReportDocument';
      import{GenericSectionReportDocument as G}from'./src/components/fixedJobCardReports/GenericSectionReportDocument';
      export const renderOld=(key,props)=>renderToStaticMarkup(React.createElement(key==='mechanical_checklist'?M:key==='repair_status_report'?R:G,props));`;
    const built = await build({ bundle: true, write: false, format: 'cjs', platform: 'node', packages: 'external', jsx: 'automatic',
      stdin: { contents: source, loader: 'tsx', resolveDir: process.cwd() }, plugins: [{ name: 'retained-pre-edit-reports', setup(b) {
        b.onLoad({ filter: /(?:MechanicalChecklist|RepairStatus|GenericSection)ReportDocument\.tsx$/ }, args => ({ loader: 'tsx', resolveDir: path.dirname(args.path),
          contents: fs.readFileSync(path.join(audit, 'source-before/tmp/erich08-office-release', path.relative(process.cwd(), args.path)), 'utf8') }));
      } }] });
    const module = { exports: {} as any }; new Function('require', 'module', 'exports', built.outputFiles[0].text)(localRequire, module, module.exports);
    const comparisons = fixtures.map((t: any) => {
      const old = module.exports.renderOld(t.layoutKey, reportInputs(t)), current = render(t); expect(current).toBe(old);
      const sha = (s: string) => createHash('sha256').update(s).digest('hex'); return { name: t.name, beforeSha256: sha(old), afterSha256: sha(current), identical: true };
    });
    fs.writeFileSync(path.join(audit, 'LEGACY-REPORT-COMPARISONS.json'), JSON.stringify(comparisons, null, 2));
  });
  it('prints six used/no-parts fixture pairs and a long-parts pagination example without changing the PDF engine', async () => {
    const puppeteer = backendRequire('puppeteer');
    const browser = await puppeteer.launch({ headless: true, pipe: true, executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', args: ['--no-sandbox', '--disable-background-networking', '--disable-extensions', '--disable-sync'] });
    const directory = path.join(audit, 'synthetic-report-previews'); fs.mkdirSync(directory, { recursive: true });
    const css = fs.readFileSync(path.resolve('src/index.css'), 'utf8');
    try {
      const page = await browser.newPage(); await page.setViewport({ width: 820, height: 1100 });
      const requests: string[] = []; await page.setRequestInterception(true); page.on('request', (r: any) => { if (r.url().startsWith('data:')) r.continue(); else { requests.push(r.url()); r.abort(); } });
      for (let i = 0; i < fixtures.length; i++) for (const noPartsUsed of [false, true]) {
        const html = render(replacement(fixtures[i]), noPartsUsed ? { noPartsUsed: true, parts: [] } : sample);
        // Existing prepareOfficePdf exports the detached report, without the UI's print-root wrapper.
        await page.setContent(`<html><head><style>${css}</style></head><body>${html}</body></html>`, { waitUntil: 'load' });
        await page.evaluate(() => Promise.all([...document.images].map(image => image.decode())));
        expect(await page.$eval('[data-parts-used]', (e: HTMLElement) => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
        await page.pdf({ path: path.join(directory, `${i + 1}-${noPartsUsed ? 'no-parts' : 'parts-used'}.pdf`), format: 'A4', printBackground: true, margin: { top: '8mm', bottom: '8mm', left: '8mm', right: '8mm' } });
      }
      const long = { noPartsUsed: false, parts: Array.from({ length: 50 }, (_, i) => ({ ...sample.parts[0], rowId: 'long-' + i, description: `Part ${i + 1}: ` + 'Long synthetic description '.repeat(6) })) };
      const html = render(replacement(fixtures[0]), long);
      await page.setContent(`<html><head><style>${css}</style></head><body>${html}</body></html>`);
      expect(await page.$$eval('[data-parts-used] tbody tr', rows => rows.length)).toBe(50);
      expect(await page.$eval('[data-parts-used] tbody tr', (e: HTMLElement) => getComputedStyle(e).breakInside)).toBe('avoid');
      await page.pdf({ path: path.join(directory, 'long-parts-pagination.pdf'), format: 'A4', printBackground: true });
      expect(requests).toEqual([]);
    } finally { await browser.close(); }
  }, 60000);
  it('does not coerce malformed parts into a plausible historical report', () => {
    const resolver = createFixedJobCardFieldResolver([{ fieldId: 'ars_parts_used', type: 'parts_used', value: { broken: true } }]);
    expect(renderToStaticMarkup(<PartsUsedReportBlock sections={[parts]} resolver={resolver} />)).toContain('incomplete or unsupported');
    expect(renderToStaticMarkup(<PartsUsedReportBlock sections={[]} resolver={resolver} />)).toBe('');
  });
  it('exports all six amended layouts through the real detached preparation and API PDF renderer, preserving originals', async () => {
    const output = process.env.ARS_STAGE3_OUTPUT!;
    const originalPdf = path.join(audit, 'synthetic-report-previews/3-parts-used.pdf');
    const before = createHash('sha256').update(fs.readFileSync(originalPdf)).digest('hex');
    const prepared = await build({ write: false, bundle: true, format: 'iife', platform: 'browser', jsx: 'automatic', stdin: { resolveDir: process.cwd(), loader: 'ts', contents: `import{prepareOfficePdf}from'./src/utils/optimizedOfficePdf';window.PREPARE=prepareOfficePdf;` }, plugins: [{ name: 'no-auth-no-network', setup(b) {
      b.onLoad({ filter: /lib[\\/]api\.ts$/ }, () => ({ loader: 'ts', contents: 'export const getAuthToken=()=>null;' }));
    } }] });
    const backend = await build({ write: false, bundle: true, format: 'cjs', platform: 'node', packages: 'external', entryPoints: [path.join(workspace, 'tmp/erich08-api-release/src/utils/officeReportPdf.ts')] });
    const module = { exports: {} as any }; new Function('require', 'module', 'exports', backend.outputFiles[0].text)(backendRequire, module, module.exports);
    const browser = await backendRequire('puppeteer').launch({ headless: true, pipe: true, executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', args: ['--no-sandbox', '--disable-background-networking', '--disable-extensions', '--disable-sync'] });
    const directory = path.join(output, 'optimized-exports'); fs.mkdirSync(directory, { recursive: true });
    const proof: unknown[] = [];
    try {
      const page = await browser.newPage();
      await page.setRequestInterception(true); page.on('request', (r: any) => r.url().startsWith('data:') ? r.continue() : r.abort());
      const css = fs.readFileSync(path.resolve('src/index.css'), 'utf8');
      for (let i = 0; i < fixtures.length; i++) {
        const template = replacement(fixtures[i]), inputs = reportInputs(template, { ...sample, parts: [{ ...sample.parts[0], quantity: '1.25' }] });
        const details = { revision: 1, overrides: {}, fieldOverrides: {}, answerOverrides: { ars_parts_used: { ...sample, parts: [{ ...sample.parts[0], quantity: '1.25' }] } }, history: [{ revision: 1, createdAt: '2026-12-01T09:00Z', administrator: { id: 'synthetic-admin', name: 'Synthetic Administrator', adminCodes: ['SYN'] }, reason: 'Correct quantity on this report only', changes: [], answerChanges: [{ fieldId: 'ars_parts_used', label: 'Parts Used', type: 'parts_used', originalPresent: true, previousPresent: true, originalValue: sample, previousValue: sample, newValue: { ...sample, parts: [{ ...sample.parts[0], quantity: '1.25' }] } }] }] };
        const Component: any = template.layoutKey === 'mechanical_checklist' ? MechanicalChecklistReportDocument : template.layoutKey === 'repair_status_report' ? RepairStatusReportDocument : GenericSectionReportDocument;
        const html = renderToStaticMarkup(<Component {...inputs} reportFooter={<JobCardAmendmentSummary details={details} originalView={false} />} />);
        await page.setContent(`<html><head><style>${css}</style></head><body>${html}</body></html>`); await page.addScriptTag({ content: prepared.outputFiles[0].text });
        await page.evaluate(() => Promise.all([...document.images].map(img => img.decode())));
        const sourceImages = await page.$$eval('img', images => images.map(img => img.src));
        const exportHtml = await page.evaluate(() => (window as any).PREPARE(document.querySelector('.job-card-report')));
        expect(await page.$$eval('img', images => images.map(img => img.src))).toEqual(sourceImages);
        expect(exportHtml).toContain('Signatures apply to the original submission only.'); expect(exportHtml).not.toContain('Synthetic Administrator'); expect(exportHtml).not.toContain('Correct quantity on this report only'); expect(exportHtml).not.toContain('[object Object]');
        const filename = `${i + 1}-Amended-Revision-1.pdf`;
        const input = module.exports.officePdfInput({ html: exportHtml, filename });
        const bytes = await module.exports.renderOfficeReportPdf(input.html);
        fs.writeFileSync(path.join(directory, filename), bytes); fs.writeFileSync(path.join(directory, filename + '.html'), exportHtml);
        proof.push({ template: template.name, filename, bytes: bytes.length, sourceImagesUnchanged: true, preparedPhotoJpeg: exportHtml.includes('data:image/jpeg;'), signaturesRemainOriginalPng: exportHtml.includes(tinyPng), sha256: createHash('sha256').update(bytes).digest('hex') });
      }
    } finally { await browser.close(); }
    expect(createHash('sha256').update(fs.readFileSync(originalPdf)).digest('hex')).toBe(before);
    fs.writeFileSync(path.join(output, 'OPTIMIZED-PDF-PROOF.json'), JSON.stringify({ proof, originalPdfBeforeSha256: before, originalPdfAfterSha256: before, originalIssuedPdfRegenerated: false }, null, 2));
  }, 120000);
});
