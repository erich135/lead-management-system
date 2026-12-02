import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { build } from 'esbuild';

const root = path.resolve(process.cwd(), '../..');
const audit = path.join(root, 'audits/technician-jobcard-stage1-implementation-2026-11-30');
const fixtures = JSON.parse(fs.readFileSync(path.join(root, 'audits/technician-jobcard-design-previews-2026-11-30/INVENTORY-EVIDENCE.json'), 'utf8')).active;
const requireBackend = createRequire(path.join(root, 'tmp/erich08-api-release/package.json'));
const puppeteer = requireBackend('puppeteer');
let browser: any, bundle: string;
const errors: string[] = [], requests: string[] = [];

beforeAll(async () => {
  const api = fs.readFileSync(path.resolve('src/lib/api.ts'), 'utf8');
  const helpers = api.slice(api.indexOf('// Stage 1 requirement configuration helpers.'), api.indexOf('// End Stage 1 requirement configuration helpers.'));
  const built = await build({ write: false, bundle: true, format: 'iife', platform: 'browser', jsx: 'automatic',
    stdin: { resolveDir: process.cwd(), loader: 'tsx', contents: `
      import React from 'react'; import {createRoot} from 'react-dom/client';
      import {SystemJobCardTemplateEditor} from './src/components/SystemJobCardTemplateEditor';
      const root=createRoot(document.getElementById('root'));
      window.renderFixture=(template,canConfigure=true)=>root.render(<SystemJobCardTemplateEditor key={template._id} template={template} canConfigure={canConfigure} onClose={()=>{}} onSaved={t=>window.SAVED=t} photoQuestionsEnabled={true}/>);
    ` }, plugins: [{ name: 'isolated-editor-fixture', setup(b) {
      // Exercise the ACTUAL helpers and new API adapter; only transport is capture-only.
      b.onLoad({ filter: /lib[\\/]api\.ts$/ }, () => ({ loader: 'ts', contents: helpers + `
        async function apiRequest(url,options){const body=JSON.parse(options.body); window.SENT={url,body};
          if(window.REJECT_SAVE) throw Error('Synthetic save refused; unsaved answers remain');
          return {template:{...window.TEMPLATE,_id:'synthetic-new',sections:body.sections,name:body.name,version:3,isActive:false,immutableAt:'2026-11-30T00:00:00Z',formLocked:true,configurationFingerprint:'f'.repeat(64)}};}
        export async function updateJobCardTemplate(){throw Error('Unexpected source update in requirement test');}
      ` }));
      b.onLoad({ filter: /FixedJobCardPrintView\.tsx$/ }, () => ({ loader: 'tsx', contents: 'export function FixedJobCardPrintView(){return <div>Existing report preview</div>}' }));
    } }] });
  bundle = built.outputFiles[0].text;
  browser = await puppeteer.launch({ headless: true, pipe: true, executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    args: ['--no-sandbox', '--disable-gpu', '--disable-background-networking', '--disable-extensions', '--no-first-run', '--disable-sync'] });
}, 60000);
afterAll(async () => { await browser?.close(); });
async function pageFor(template: any, configure = true) {
  const page = await browser.newPage(); await page.setViewport({ width: 1400, height: 1000 });
  await page.setRequestInterception(true); page.on('request', (r: any) => { requests.push(r.url()); r.abort(); });
  page.on('pageerror', (e: Error) => errors.push(e.message));
  await page.setContent('<!doctype html><html><body><div id="root"></div></body></html>');
  const assets = path.join(audit, 'office-build/assets');
  const css = fs.existsSync(assets) && fs.readdirSync(assets).find(f => /^index-.*\.css$/.test(f));
  if (css) await page.addStyleTag({ content: fs.readFileSync(path.join(assets, css), 'utf8') });
  await page.evaluate(t => { (window as any).TEMPLATE = t; }, template);
  await page.addScriptTag({ content: bundle });
  await page.evaluate(([t, allowed]) => (window as any).renderFixture(t, allowed), [template, configure]);
  try { await page.waitForSelector('[data-question-id]', { timeout: 5000 }); }
  catch { throw Error('Editor did not render: '+JSON.stringify(errors)+'; '+await page.evaluate(() => document.body.textContent)); }
  return page;
}
const row = (id: string) => `[data-question-id="${id}"]`;
async function clickText(page: any, text: string) {
  await page.evaluate(t => { const b = [...document.querySelectorAll('button')].find(b => b.textContent?.trim() === t); if (!b) throw Error('Missing button '+t); b.click(); }, text);
}
const template = (t: any) => ({ ...t, formLocked: true, configurationFingerprint: 'a'.repeat(64) });

describe('Stage 1 real Office editor interactions (offline/capture-only)', () => {
  it('shows all six original control sets, including all 119 OFF controls and no photo requirement changes', async () => {
    let off = 0;
    for (const t of fixtures) {
      const p = await pageFor(template(t));
      const result = await p.evaluate(() => ({ count: document.querySelectorAll('[data-question-id]').length,
        off: [...document.querySelectorAll('[data-question-id] [data-visibility-toggle]')].filter(x => x.textContent?.trim() === 'Off').length,
        photoDisabled: [...document.querySelectorAll('[data-question-id]')].filter(x => x.textContent?.includes('Photo requirements are unchanged')).every(x => x.querySelector('input[type=radio]')?.matches(':disabled')) }));
      expect(result.count).toBe(t.sections.reduce((n: number, s: any) => n + (s.items?.length || 0) * 2 + (s.fields || []).reduce((a: number, f: any) => a + 1 + (f.companionField ? 1 : 0), 0) + (s.rows || []).reduce((a: number, r: any) => a + r.fields.length, 0), 0));
      off += result.off; expect(result.photoDisabled).toBe(true); await p.close();
    }
    expect(off).toBe(119);
  }, 60000);
  it('uses legacy effective defaults; exclusive Optional survives OFF/ON, save, reopen and another version', async () => {
    const original = template(fixtures.find((t: any) => t.layoutKey === 'dryer_sla'));
    const snapshot = JSON.stringify(original); const p = await pageFor(original); const id = 'dry_cl_hoses';
    expect(await p.$eval(row(id)+' input[value=mandatory]', (x: HTMLInputElement) => x.checked)).toBe(true);
    await p.click(row(id)+' input[value=optional]');
    expect(await p.$$eval(row(id)+' input:checked', (xs: HTMLInputElement[]) => xs.length)).toBe(1);
    await p.click(row(id)+' [data-visibility-toggle]');
    expect(await p.$eval(row(id)+' input[value=optional]', (x: HTMLInputElement) => x.checked)).toBe(true);
    await p.click(row(id)+' [data-visibility-toggle]');
    expect(await p.$eval(row(id)+' input[value=optional]', (x: HTMLInputElement) => x.checked)).toBe(true);
    await clickText(p, 'Save as new immutable version'); await p.waitForFunction(() => !!(window as any).SAVED);
    const sent = await p.evaluate(() => (window as any).SENT);
    expect(sent.url).toBe(`/api/job-card-templates/${original._id}/requirement-versions`);
    const field = sent.body.sections.flatMap((s: any) => s.fields || []).find((f: any) => f.id === id);
    expect(field.required).toBe(false); expect(field.visible).toBe(true);
    expect(sent.body.sections.every((s: any) => s.requirementConfigVersion === 1)).toBe(true);
    const saved = await p.evaluate(() => (window as any).SAVED); expect(saved.isActive).toBe(false);
    await p.evaluate(t => (window as any).renderFixture(t), saved); await p.waitForFunction(() => document.querySelector('input[value=optional]:checked'));
    expect(await p.$eval(row(id)+' input[value=optional]', (x: HTMLInputElement) => x.checked)).toBe(true);
    await p.$eval(row(id), (x: HTMLElement) => x.scrollIntoView({ block: 'center' }));
    await p.screenshot({ path: path.join(audit, 'office-requirement-controls.png'), fullPage: false });
    await p.click(row(id)+' input[value=mandatory]'); await p.click(row(id)+' [data-visibility-toggle]');
    expect(await p.$eval(row(id)+' input[value=mandatory]', (x: HTMLInputElement) => x.checked)).toBe(true);
    await clickText(p,'Save as new immutable version');
    await p.waitForFunction(() => (window as any).SENT?.url.includes('/synthetic-new/'));
    const again = await p.evaluate(() => (window as any).SENT.body.sections.flatMap(s => s.fields || []).find(f => f.id === 'dry_cl_hoses'));
    expect(again).toMatchObject({ required: true, visible: false });
    expect(JSON.stringify(original)).toBe(snapshot);
    await p.close();
  }, 30000);
  it('retains unsaved configuration on server refusal and hides configuration controls from non-Super Admin', async () => {
    const original = template(fixtures[0]); const p = await pageFor(original);
    await p.click(row('dry_cl_hoses')+' input[value=optional]'); await p.evaluate(() => { (window as any).REJECT_SAVE = true; });
    await clickText(p,'Save as new immutable version'); await p.waitForFunction(() => document.body.textContent?.includes('Synthetic save refused'));
    expect(await p.$eval(row('dry_cl_hoses')+' input[value=optional]', (x: HTMLInputElement) => x.checked)).toBe(true); await p.close();
    const read = await pageFor(original, false);
    expect(await read.$$eval('input[name^=requirement-]', (xs: HTMLInputElement[]) => xs.length)).toBe(0);
    expect(await read.$eval(row('dry_cl_hoses')+' [data-visibility-toggle]', (x: HTMLButtonElement) => x.matches(':disabled'))).toBe(true); await read.close();
    expect(errors).toEqual([]); expect(requests).toEqual([]);
  }, 30000);
  it('Stage 3 saves mandatory Before/After in a new version while Assessment retains its original photo configuration', async () => {
    for (const original of fixtures.slice(0,5)) {
      const p=await pageFor(template(original));
      const ids=original.sections.flatMap((s:any)=>s.fields||[]).filter((f:any)=>f.type==='photo').map((f:any)=>f.id);
      for(const id of ids){expect(await p.$eval(row(id)+' input[value=optional]',(x:HTMLInputElement)=>x.checked)).toBe(true);await p.click(row(id)+' input[value=mandatory]');}
      await clickText(p,'Save as new immutable version');await p.waitForFunction(()=>!!(window as any).SAVED);
      const saved=await p.evaluate(()=>(window as any).SAVED);
      expect(saved.sections.flatMap((s:any)=>s.fields||[]).filter((f:any)=>ids.includes(f.id)).every((f:any)=>f.required===true)).toBe(true);expect(saved.isActive).toBe(false);await p.close();
    }
    const assessment=fixtures[5],p=await pageFor(template(assessment));
    const photo=assessment.sections.flatMap((s:any)=>s.fields||[]).find((f:any)=>f.type==='photo');
    expect(await p.$eval(row(photo.id)+' input[value=optional]',(x:HTMLInputElement)=>x.checked)).toBe(true);await p.close();
  },60000);
});
