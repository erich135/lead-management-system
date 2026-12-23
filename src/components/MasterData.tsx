import { useState } from 'react';
import { saveMasterEdit, type Customer, type Machine } from '../lib/api';

export function MasterData({m,customers,close,refresh}:{m:Machine;customers:Customer[];close:()=>void;refresh:()=>Promise<void>}) {
  const rental = m.isRental || m.ownershipType === 'ars_rental';
  const owner = typeof m.customer === 'object' ? m.customer?._id : m.customer;
  const oldName = rental ? 'APX' : typeof m.customer === 'object' ? m.customer?.name : m.cashCustomer;
  const [action,setAction] = useState('');
  const [location,setLocation] = useState('');
  const [target,setTarget] = useState('');
  const [phone,setPhone] = useState('');
  const [contact,setContact] = useState('');
  const [note,setNote] = useState('');
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [review,setReview] = useState(false);
  const move = action === 'move';
  const changeContact = move || action === 'contact';
  const check = ['flag','pending','clear'].includes(action);
  const dest = customers.find(c=>c._id===target);
  const fields = 'block w-full p-2 mt-1 mb-3 border border-slate-300 rounded-lg';
  const button = 'rounded-lg border px-3 py-2 text-left font-semibold text-sky-800';
  const operations = [
    ['location','Correct location spelling'],
    ['contact','Change reading reminders'],
    ...((rental || (owner && !m.cashCustomer)) ? [['move',rental?'Move rental to another site':'Correct customer / site']] : []),
    ...(m.duplicateReview ? [['pending','Leave a review note'],['clear','Clear flag for separate machines']] : [['flag','Flag a possible duplicate']])
  ];
  function choose(key:string) {
    setAction(key);setReview(false);setError('');setTarget('');setContact('');setPhone('');setNote('');
    setLocation(key==='location'?m.currentLocation||'':'');
  }
  const title = operations.find(([k])=>k===action)?.[1];
  async function save(){
    if(busy || !review) return;
    setBusy(true);setError('');
    try {
      await saveMasterEdit(m._id,{action,expectedMachineVersion:m.__v??0,expectedUpdatedAt:m.updatedAt??null,
        ...(move && !rental ? {customerId:target}:{}),location,phone,contact,note});
    } catch(e) {
      setError(e instanceof Error?e.message:'Save not confirmed. Reload and check the machine before trying again.');
      setBusy(false);return;
    }
    try { await refresh(); } finally {close();}
  }
  return <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 p-3" onClick={e=>e.stopPropagation()}>
    <section role="dialog" aria-modal="true" aria-label="Master Data" className="w-full max-w-xl max-h-[92vh] overflow-auto rounded-xl bg-white p-5 shadow-xl text-slate-800">
      <h2 className="text-xl font-bold">Master Data</h2>
      <p className="font-semibold">{m.make} {m.model} · {m.serialNumber} · {m.assetNumber}</p>
      <p>{oldName} · {m.currentLocation || 'Location unknown'} · {m.machineHours} hours</p>
      <p className="mb-3">Reading contact · {m.contactPerson || 'No machine contact'} {m.whatsAppNumber}</p>
      {m.duplicateReview && <div className="rounded bg-amber-50 p-3 break-words">Needs review · {m.duplicateReview}<p>Keep confirmed duplicates flagged for controlled linking. Clearing this flag leaves both records active.</p></div>}
      {!action ? <div className="grid gap-2 my-3">{operations.map(([key,label])=><button type="button" className={button} key={key} onClick={()=>choose(key)}>{label}</button>)}</div> :
      <form onSubmit={e=>{e.preventDefault();e.stopPropagation();if(!review)setReview(true)}}>
        <h3 className="font-semibold my-3">{title}</h3>
        {!review ? <>
          {move && !rental && <label>New customer and site<select required className={fields} value={target} onChange={e=>{setTarget(e.target.value);setLocation('');setPhone('');setContact('')}}>
            <option value="">Select an active customer</option>
            {customers.filter(c=>c._id!==owner && c.isActive!==false).map(c=><option key={c._id} value={c._id}>{c.name}</option>)}
          </select></label>}
          {(move||action==='location') && <label>{move?rental?'New rental site · APX stays the owner':'Location at the new site (optional)':'Correct the spelling at this site only'}<input className={fields} required={!move||rental} maxLength={90} value={location} onChange={e=>{setLocation(e.target.value);if(move && rental){setContact('');setPhone('')}}}/></label>}
          {changeContact && <><label>New reminder contact<input className={fields} required maxLength={70} value={contact} onChange={e=>setContact(e.target.value)}/></label>
            <label>New WhatsApp number<input type="tel" required className={fields} maxLength={24} value={phone} onChange={e=>setPhone(e.target.value)}/></label></>}
          {check && <label>What did you check or what still needs checking?<textarea required className={fields} maxLength={240} value={note} onChange={e=>setNote(e.target.value)}/></label>}
        </> : <div className="bg-sky-50 p-3 space-y-2 my-3 rounded-lg break-words">
          {move && <p>{rental?'APX stays the owner.':'New work will use '+dest?.name+'.'} Existing jobs and reports stay as recorded. Old WhatsApp links still open this machine and show updated details.</p>}
          {(move||action==='location') && <p>Location will be <b>{location.trim()||'Not recorded'}</b>.</p>}
          {changeContact && <p><b>{contact} · {phone}</b> replaces the previous reading contact on this machine only. Reminders stay {m.whatsAppRemindersEnabled===false?'off':'on'} with the existing schedule.</p>}
          {check && <p>{action==='clear'?'Remove the flag.':'Keep this machine in Needs review.'} No machines will be linked or removed. Your note will be recorded. {note}</p>}
          <p>The printed QR code, readings and service history stay unchanged.</p>
        </div>}
        {error && <p role="alert" className="text-red-700 mb-2">{error}</p>}
        <div className="flex gap-2 mb-2">
          {review ? <button type="button" key="save" className={button} disabled={busy} onClick={save}>{busy?'Saving…':'Confirm and save'}</button> :
          <button type="submit" key="review" className={button}>Review change</button>}
          <button type="button" className={button} disabled={busy} onClick={()=>review?setReview(false):choose('')}>Back</button>
        </div>
      </form>}
      <button type="button" disabled={busy} onClick={close} className={button}>Cancel</button>
    </section>
  </div>
}
