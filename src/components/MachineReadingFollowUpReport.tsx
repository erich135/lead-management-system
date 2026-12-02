import { useEffect, useState, useRef } from 'react';
import { apiBase, getAuthToken } from '../lib/api';
import { readingDate } from './MachineReadingTimestamps';
const columns=[['customer','Customer'],['machine','Machine'],['serial','Serial number'],['asset','Asset number'],['location','Site/location'],['contact','Contact person'],['whatsapp','WhatsApp'],['hours','Machine Master hours'],['lastCapturedReading','Last Captured Reading'],['readingSource','Reading Source'],['recordedBy','Recorded By'],['daysSinceReading','Days Since Last Captured Reading'],['schedule','Reading schedule'],['nextReadingDue','Next reading due'],['scheduleOverdue','Schedule overdue'],['lastInitial','Last initial WhatsApp'],['lastFollowUp','Last follow-up WhatsApp'],['escalationDue','Escalation due'],['escalationStatus','Escalation status'],['recipient','Responsible recipient'],['recipientIssue','Recipient configuration issue'],['holdReason','Backlog hold'],['statuses','Reminder / reading status'],['readingTakenAt','Reading Taken At'],['recordedInArsAt','Recorded in ARS At'],['adminCode','Admin Code'],['actorName','Authenticated user'],['sourceReference','QR/RSR Reference'],['previousHours','Previous Hours'],['recordedHours','Recorded Hours']];
const dates=new Set(['lastCapturedReading','readingTakenAt','recordedInArsAt','lastReadingReceived','lastApprovedReading','nextReadingDue','lastInitial','lastFollowUp','escalationDue']);
export function MachineReadingFollowUpReport(){
 const viewport=useRef<HTMLDivElement>(null);
 const [tableHeight,setTableHeight]=useState(360);
 const [filters,setFilters]=useState({age:'all',customer:'',status:'',archived:'false',overdue:'false',backlog:'false',sort:'customer',direction:'asc',page:'1',limit:'25'});
 const [result,setResult]=useState<any>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[exporting,setExporting]=useState(false);
 useEffect(()=>{
   const resize=()=>{const box=viewport.current;if(!box)return;const r=box.getBoundingClientRect(),factor=r.width/box.offsetWidth||1;setTableHeight(Math.max(180,Math.min(680,(window.innerHeight-Math.max(0,r.top)-88)/factor)));};
   resize();window.addEventListener('resize',resize);
   return()=>window.removeEventListener('resize',resize);
 },[busy,result]);
 const query=new URLSearchParams(Object.entries(filters).filter(([,v])=>v!=='')).toString();
 const change=(key:string,value:string)=>setFilters(f=>({...f,[key]:value,page:key==='page'?value:'1'}));
 useEffect(()=>{const abort=new AbortController();setBusy(true);setError('');
 fetch(`${apiBase()}/api/reports/machine-reading-follow-up?${query}`,{signal:abort.signal,credentials:'include',headers:{Authorization:`Bearer ${getAuthToken()||''}`}})
 .then(async r=>{const body=await r.json();if(!r.ok)throw Error(body.message||'Report unavailable');return body.data;})
 .then(setResult).catch(e=>{if(e.name!=='AbortError')setError(e.message);}).finally(()=>{if(!abort.signal.aborted)setBusy(false);});return ()=>abort.abort();},[query]);
 async function download(){setExporting(true);try{const r=await fetch(`${apiBase()}/api/reports/machine-reading-follow-up.xlsx?${query}`,{credentials:'include',headers:{Authorization:`Bearer ${getAuthToken()||''}`}});if(!r.ok)throw Error('Excel export failed');const url=URL.createObjectURL(await r.blob()),a=document.createElement('a');a.href=url;a.download='machine-reading-follow-up.xlsx';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}catch(e){setError((e as Error).message);}finally{setExporting(false);}}
 return <section className="p-4 bg-white rounded-xl border border-slate-200 space-y-4">
 <h2 className="text-xl font-bold">Machine Reading Follow-Up Report</h2>
 <p className="text-sm text-slate-500">Approved Customer, accepted Technician RSR and explicit Admin observations are included. Historical sources and observation times are shown only where proven. Detailed audit fields are included in Excel. All dates are South African local time.</p>
 <div className="flex flex-wrap gap-3 items-end">
 <label>Reading age<select aria-label="Reading age" className="block border rounded p-2" value={filters.age} onChange={e=>change('age',e.target.value)}>{[['all','All machines'],['30','Older than 30 days'],['60','Older than 60 days'],['90','Older than 90 days'],['never','Never captured']].map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>
 <label>Customer<select aria-label="Customer" className="block border rounded p-2 max-w-xs" value={filters.customer} onChange={e=>change('customer',e.target.value)}><option value="">All customers</option>{result?.customers.map((c:any)=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
 <label>Status<select aria-label="Reminder status" className="block border rounded p-2" value={filters.status} onChange={e=>change('status',e.target.value)}>{[['','All statuses'],['initial-sent','Initial WhatsApp sent'],['follow-up-sent','Follow-up WhatsApp sent'],['escalation-due','Admin escalation due'],['escalation-missing','Admin escalation missing'],['awaiting-approval','Reading submitted, awaiting approval'],['backlog-held','Backlog held'],['escalated','Escalated'],['unavailable','Unknown/Unavailable']].map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>
 <label><input type="checkbox" checked={filters.archived==='true'} onChange={e=>change('archived',String(e.target.checked))}/> Include archived</label>
 <label><input type="checkbox" checked={filters.overdue==='true'} onChange={e=>change('overdue',String(e.target.checked))}/> Schedule overdue only</label>
 <label><input type="checkbox" checked={filters.backlog==='true'} onChange={e=>change('backlog',String(e.target.checked))}/> Missing escalation backlog</label>
 <button disabled={busy||exporting||!!error} className="border rounded px-3 py-2" onClick={download}>{exporting?'Exporting…':'Export to Excel (all filtered rows)'}</button>
 </div>
 {error?<p role="alert" className="text-red-600">{error}</p>:busy?<p>Loading report…</p>:result&&<>
 <p className="text-sm">{result.total} machines · As of {readingDate(result.asOf)} SAST</p>
 <div ref={viewport} aria-label="Reading report table" role="region" tabIndex={0} className="overflow-auto border rounded" style={{height:tableHeight,scrollbarGutter:"stable"}}><table className="w-full text-sm" style={{minWidth:2400}}><thead><tr>{columns.map(([key,label])=><th className="sticky top-0 z-10 bg-white text-left p-2 whitespace-nowrap border-b" key={key}><button onClick={()=>setFilters(f=>({...f,sort:key,direction:f.sort===key&&f.direction==='asc'?'desc':'asc',page:'1'}))}>{label}{filters.sort===key?(filters.direction==='asc'?' ↑':' ↓'):''}</button></th>)}</tr></thead><tbody>{result.rows.map((r:any)=><tr key={r.machineId}>{columns.map(([key])=><td className="p-2 border-b min-w-40 max-w-72 whitespace-normal break-words align-top" key={key}>{dates.has(key)?(r[key]||['lastReadingReceived','lastApprovedReading'].includes(key)?readingDate(r[key]):'Unknown/Unavailable'):Array.isArray(r[key])?r[key].join(', '):typeof r[key]==='boolean'?(r[key]?'Yes':'No'):r[key]??'Unknown/Unavailable'}</td>)}</tr>)}</tbody></table></div>
 {!result.rows.length&&<p>No machines match these filters.</p>}
 <div className="flex gap-3 items-center"><button disabled={Number(filters.page)<=1} onClick={()=>change('page',String(Number(filters.page)-1))}>Previous</button><span>Page {filters.page} of {Math.max(1,Math.ceil(result.total/Number(filters.limit)))}</span><button disabled={Number(filters.page)*Number(filters.limit)>=result.total} onClick={()=>change('page',String(Number(filters.page)+1))}>Next</button></div>
 </>}
 </section>;
}
