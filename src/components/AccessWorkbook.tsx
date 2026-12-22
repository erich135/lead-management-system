import { useRef, useState } from 'react';
import { permissionWorkbook } from '../lib/api';
import { parseWorkbook } from '../lib/accessWorkbook';
import { useAuth } from '../contexts/AuthContext';
import { holds } from '../lib/userAccess';

type Rows=Awaited<ReturnType<typeof parseWorkbook>>;
type Review=Awaited<ReturnType<typeof permissionWorkbook>>['preview'];
const button='rounded-lg border border-sky-800 px-4 py-2 text-sm font-semibold text-sky-900 hover:bg-sky-50 disabled:opacity-50';
// Restore the role import/export panel by switching this flag on.
const showRoleWorkbook = false;
export function AccessWorkbook(props:{onSaved:()=>void}) {
  return showRoleWorkbook ? <RoleWorkbook {...props}/> : null;
}
function RoleWorkbook({onSaved}:{onSaved:()=>void}) {
  const {user}=useAuth();
  const input=useRef<HTMLInputElement>(null);
  const pending=useRef(false);
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState('');
  const [reason,setReason]=useState('');
  const [plan,setPlan]=useState<{rows:Rows;preview:Review;roles:number;affected:number}>();
  if(!user||(!user.isSuperAdmin && (user.branches?.length!==0 ||
    !['roles.read','roles.manage_permissions','permissions.read'].every(k=>holds(user,k)))))return null;
  async function run(mode:'export'|'preview'|'apply',file?:File){
    if(pending.current)return;
    pending.current=true;setBusy(true);setNotice('Working…');
    try{
      if(mode==='export'){
        const data=await permissionWorkbook({mode});
        const bytes=Uint8Array.from(atob(data.file),c=>c.charCodeAt(0));
        const link=document.createElement('a');
        link.href=URL.createObjectURL(new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
        link.download='ARS-Role-Permissions-'+new Date().toISOString().slice(0,10)+'.xlsx';
        link.click();setTimeout(()=>URL.revokeObjectURL(link.href),30000);
        setNotice(data.roles+' roles exported. Only edit the blue Proposed cells.');
      }else if(mode==='preview'&&file){
        setReason('');setPlan(undefined);
        const rows=await parseWorkbook(file);
        if(!rows.length){setNotice('No changes found. Nothing was saved.');return;}
        const {preview,roles,affected}=await permissionWorkbook({mode,rows});
        setPlan({rows,preview,roles,affected});setNotice('Review the proposed changes. Inherited effects are included. Nothing has been saved.');
      }else if(mode==='apply'&&plan){
        const response=await permissionWorkbook({mode,rows:plan.rows,reason:reason.trim(),confirmation:{preview:plan.preview,affected:plan.affected}});
        if(!response.applied||JSON.stringify(response.preview)!==JSON.stringify(plan.preview))throw Error('Receipt mismatch.');
        setNotice('Saved permissions for '+response.roles+' roles.');setPlan(undefined);setReason('');onSaved();
      }
    }catch(e:any){
      setPlan(undefined);
      setNotice((mode==='apply'?'Save not confirmed. Export again and verify before retrying. ':'')+(e.message||'Workbook operation failed.'));
    }finally{pending.current=false;setBusy(false);}
  }
  return <section aria-label="Excel permissions" className="mb-5 rounded-xl border bg-slate-50 p-4 text-sm">
    <h3 className="font-semibold">Role permissions in Excel</h3>
    <p className="my-2">Export current role defaults. Edit Proposed, then import for review. Individual overrides stay unchanged.</p>
    <div className="flex flex-wrap gap-2">
      <button type="button" className={button} disabled={busy||!!plan} onClick={()=>run('export')}>Export Excel</button>
      <button type="button" className={button} disabled={busy||!!plan} onClick={()=>input.current?.click()}>Import Excel</button>
      <input hidden type="file" ref={input} accept=".xlsx" onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void run('preview',f);}}/>
    </div>
    {notice&&<p role="status" className="mt-2 break-words">{notice}</p>}
    {plan&&<div className="mt-4 space-y-3">
      <strong>{plan.rows.length} edits across {plan.roles} roles · {plan.affected} active users affected</strong>
      {plan.preview.map(p=><div className="border-t py-2 break-words" key={p.id+p.key}>
        <strong>{p.role}</strong><p>{p.label} · {p.from} → {p.to} · Effective {p.before} → {p.after}</p><p>{p.changed} of {p.members} active users affected · {p.exceptions} differ from the new default</p>{p.note && <p>{p.note}</p>}
      </div>)}
      <label className="block">Reason for import<input disabled={busy} className="mt-1 block w-full rounded border p-2" value={reason} maxLength={500} onChange={e=>setReason(e.target.value)}/></label>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={button} disabled={busy||reason.trim().length<5} onClick={()=>run('apply')}>Apply reviewed changes</button>
        <button type="button" className={button} disabled={busy} onClick={()=>{setPlan(undefined);setNotice('Import discarded.');}}>Cancel</button>
      </div>
    </div>}
  </section>;
}
