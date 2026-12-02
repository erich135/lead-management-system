import { useEffect, useState } from 'react';
import { apiBase, getAuthToken } from '../lib/api';
import { useAuth } from '../contexts/AuthContext';
export function readingDate(value: string | null | undefined) {
 if(!value || !Number.isFinite(new Date(value).getTime()))return 'Never';
 const parts=new Intl.DateTimeFormat('en-GB',{timeZone:'Africa/Johannesburg',day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(value));
 const p=(type:string)=>parts.find(p=>p.type===type)?.value;
 return `${p('day')} ${p('month')} ${p('year')}, ${p('hour')}:${p('minute')}`;
}
export function MachineReadingTimestamps({machineId}:{machineId:string}) {
 const {user,hasPermission}=useAuth();
 const [capture,setCapture]=useState(false),[hours,setHours]=useState(''),[taken,setTaken]=useState(''),[saving,setSaving]=useState(false),[captureError,setCaptureError]=useState('');
 const [requestId,setRequestId]=useState(()=>crypto.randomUUID());
 const [revision,setRevision]=useState(0);
 const [state,setState]=useState<{id:string;data?:any;error?:string}>({id:machineId});
 useEffect(()=>{const abort=new AbortController();setState({id:machineId});
 fetch(`${apiBase()}/api/machines/${encodeURIComponent(machineId)}/reading-timestamps`,{signal:abort.signal,credentials:'include',headers:{Authorization:`Bearer ${getAuthToken()||''}`}})
 .then(async r=>{if(!r.ok)throw Error('Reading timestamps unavailable');return r.json();})
 .then(r=>setState({id:machineId,data:r.data})).catch(e=>{if(e.name!=='AbortError')setState({id:machineId,error:e.message});});
 return ()=>abort.abort();},[machineId,revision]);
 if(state.error)return <p role="alert" className="text-xs text-red-600">{state.error}</p>;
 if(!state.data||state.id!==machineId)return <p className="text-xs text-slate-500">Loading reading timestamps…</p>;
 async function saveReading(){
 setSaving(true);setCaptureError('');
 try{const r=await fetch(`${apiBase()}/api/machines/${machineId}/captured-readings`,{method:'POST',credentials:'include',headers:{'Content-Type':'application/json',Authorization:`Bearer ${getAuthToken()||''}`},body:JSON.stringify({hours:Number(hours),requestId,readingTakenAt:taken?taken+':00+02:00':undefined})});const body=await r.json();if(!r.ok)throw Error(body.message||'Reading capture failed');window.dispatchEvent(new CustomEvent('ars-reading-captured',{detail:{machineId,hours:Number(hours)}}));setCapture(false);setRequestId(crypto.randomUUID());setRevision(v=>v+1);
 }catch(e){setCaptureError((e as Error).message);}finally{setSaving(false);}
 }
 return <div className="mt-2 text-xs text-slate-500">
 <div className="font-semibold">Last Captured Reading</div>
 <div>{state.data.lastCapturedReading?readingDate(state.data.lastCapturedReading):'Unknown/Unavailable'}</div>
 <div>Recorded by: {state.data.recordedBy||'Unknown'}</div>
 {hasPermission('machines.manage')&&(user?.isSuperAdmin||user?.role?.name==='admin')&&<>
 <button type="button" className="mt-2 text-blue-700 underline" onClick={()=>setCapture(v=>!v)}>Capture meter reading</button>
 {capture&&<div className="mt-2 space-y-2 p-2 border rounded bg-white">
 <p>Capture a genuinely observed reading. Use Machine edit to correct an old value.</p>
 <label className="block">Observed hours<input aria-label="Observed hours" type="number" min="0" step="any" value={hours} onChange={e=>setHours(e.target.value)} className="border rounded p-1 w-full"/></label>
 <label className="block">Reading taken at (SAST, optional)<input aria-label="Reading taken at" type="datetime-local" value={taken} onChange={e=>setTaken(e.target.value)} className="border rounded p-1 w-full"/></label>
 <button type="button" disabled={saving||hours===''} onClick={saveReading} className="border rounded p-2">{saving?'Recording?':'Record observation'}</button>
 {captureError&&<p role="alert" className="text-red-600">{captureError}</p>}
 </div>}</>}
 </div>;
}
