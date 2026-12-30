import { useState, useEffect, useMemo } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  ClipboardList,
  Bell,
  Eye,
  Plus,
  X,
  RefreshCw,
  FileCheck,
} from 'lucide-react';
import {
  getPartsReadyJobs, markNoCardRequired, withdrawJobCardAssignment, type PartsReadyAssignment,
  getJobCardTemplates,
  getTechnicians,
  getBranches,
  ApiRequestError,
  createJobCardAssignment,
  updateJobCardAssignment,
  type PartsReadyItem,
  type JobCardTemplate,
  type Technician,
  type Branch,
} from '../lib/api';
import {
  DEFAULT_PARTS_READY_TAB,
  EMPTY_PARTS_READY_FILTERS,
  filterAndSortPartsReady,
  selectPartsReadyRows,
  type PartsReadyFilters,
  type PartsReadyQueueTab,
  type PartsReadySortField,
} from '../utils/partsReadyQueue';
import { useAuth } from '../contexts/AuthContext';

/**
 * Formats a date string for display.
 */
function formatDate(d: string | undefined): string {
  if (!d) return '—';
  try {
    const date = new Date(d);
    return date.toLocaleDateString(undefined, {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return '—';
  }
}

/**
 * Job Card Allocations queue.
 * Shows jobs awaiting allocation and outstanding work. Admins can assign one or more job card
 * templates per job (including the same template again), notify technicians, and
 * track start/submit status per assignment.
 */
export function PartsReadyJobCards() {
  const { hasPermission, isSuperAdmin } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [manual,setManual] = useState(false);
  const [number,setNumber] = useState('');
  const [bookingId,setBookingId] = useState('');
  const [items, setItems] = useState<PartsReadyItem[]>([]);
  const [templates, setTemplates] = useState<JobCardTemplate[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [technicians, setTechnicians] = useState<Technician[]>([]);
  const [assigningJob, setAssigningJob] = useState<PartsReadyItem['job'] | null>(null);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>('');
  const [selectedTechnicianId, setSelectedTechnicianId] = useState<string>('');
  const [notifyingId, setNotifyingId] = useState<string | null>(null);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [filters, setFilters] = useState<PartsReadyFilters>(EMPTY_PARTS_READY_FILTERS);
  const [queueTab, setQueueTab] = useState<PartsReadyQueueTab|'awaiting'>(DEFAULT_PARTS_READY_TAB);
  const [retiredTemplate, setRetiredTemplate] = useState(false);
  const [refreshingTemplates, setRefreshingTemplates] = useState(false);
  const [retirementError, setRetirementError] = useState<string | null>(null);

  const viewCurrentTemplates = async () => {
    setRefreshingTemplates(true); setRetirementError(null);
    try {
      const result = await getJobCardTemplates(false, false, true);
      setTemplates(result.templates || []);
      setSelectedTemplateId('');
      setRetiredTemplate(false);
    } catch (err) { setRetirementError(err instanceof Error ? err.message : 'Current templates could not be loaded.'); }
    finally { setRefreshingTemplates(false); }
  };

  const canManage = isSuperAdmin || hasPermission('job_card_templates.read');

  /**
   * Loads job card allocations and job card templates.
   */
  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const [partsRes, templatesRes, techRes, branchRes] = await Promise.all([
        getPartsReadyJobs(),
        getJobCardTemplates(false, false, true),
        getTechnicians(),
        getBranches(),
      ]);
      setItems(partsRes.items || []);
      setTemplates(templatesRes.templates || []);
      setTechnicians(techRes.technicians || []);
      setBranches(branchRes.branches || []);
    } catch (err: any) {
      setError(err.message || 'Failed to load job card allocations');
      setItems([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  /**
   * Opens the assign-template modal for a job.
   */
  const openAssign = (job: PartsReadyItem['job'], id = '') => {
    setError(null);
    setAssigningJob(job);
    setSelectedTemplateId('');
    setBookingId(id);
    setSelectedTechnicianId(job.bookings?.find(b=>b.bookingId === id)?.technicianId || '');
  };
  const visit = assigningJob?.bookings?.find(b=>b.bookingId === bookingId && b.pending);
  useEffect(()=>{
    const id = location.state?.allocateBooking;
    if (!id || loading || error) return;
    const item = items.find(i=>i.job.bookings?.some(b=>b.pending && b.bookingId===id));
    setQueueTab('awaiting');
    navigate('/parts-ready',{replace:true,state:null});
    if (item) openAssign(item.job,id);
    else setError('This booking is no longer waiting or is outside your access. Refresh to check.');
  },[location.state,items,loading,error]);

  const findJob = async () => {
    if (!number.trim() || busy) return;
    setBusy(true); setError(null);
    try {
      const {items:matches} = await getPartsReadyJobs(number.trim());
      if (matches.length !== 1) return setError(matches.length ? 'Multiple jobs match. Check the full job number.' : 'No open job found. Check the job number and your branch access.');
      const job = matches[0].job;
      const pending = job.bookings?.filter(b=>b.pending) || [];
      openAssign(job,pending.length===1 ? pending[0].bookingId : '');
      setNumber(''); setManual(false);
    } catch(e) {setError(e instanceof Error ? e.message : 'Could not find this job.');}
    finally {setBusy(false);}
  };
  const dismiss = async (job:PartsReadyItem['job'])=>{
    const b=job.bookings?.[0];
    if (busy || !b?.pending || !b.bookingId || !b.bookingRevision || !b.technicianId ||
        !window.confirm('No job card required for '+job.jobNumber+' · '+b.technicianName+' on '+formatDate(b.startDate)+'? This records your decision. The booking and existing forms stay in place.')) return;
    setBusy(true);
    try {
      await markNoCardRequired({jobId:job._id,bookingId:b.bookingId,technicianId:b.technicianId,bookingRevision:b.bookingRevision});
      await load();
    } catch(e) {setError(e instanceof Error ? e.message : 'Refresh to check this booking.');}
    finally {setBusy(false);}
  };

  /**
   * Assigns the selected template to the job and closes the modal.
   */
  const handleAssign = async () => {
    const jobId = (assigningJob as { _id?: string })?._id;
    if (busy || !jobId || !selectedTemplateId || !selectedTechnicianId || (bookingId && !visit)) return;
    setBusy(true); setError(null);
    try {
      await createJobCardAssignment({
        bookingId: visit?.bookingId, bookingRevision: visit?.bookingRevision,
        jobId,
        templateId: selectedTemplateId,
        technicianId: selectedTechnicianId,
      });
      setAssigningJob(null);
      setSelectedTemplateId('');
      setSelectedTechnicianId('');
      await load();
    } catch (err: any) {
      if (err instanceof ApiRequestError && err.status === 409 && err.message === 'This job card template is retired and should no longer be used for new jobs.') {
        setError(null); setRetirementError(null); setRetiredTemplate(true);
      } else setError(err.message || 'Failed to assign template');
    } finally {setBusy(false);}
  };

  /**
   * Marks the assignment as notified (sets notifiedAt). No in-app notification or email is sent.
   */
  const handleNotify = async (assignmentId: string) => {
    setNotifyingId(assignmentId);
    try {
      await updateJobCardAssignment(assignmentId, { notifyTechnician: true });
      await load();
    } catch (err: any) {
      setError(err.message || 'Failed to notify technician');
    } finally {
      setNotifyingId(null);
    }
  };


  const customerName = (job: PartsReadyItem['job']) => {
    const c = job.customer as any;
    if (c?.name) return c.name;
    if (job.cashCustomer) return job.cashCustomer;
    return '—';
  };

  const technicianNames = (job: PartsReadyItem['job']) => {
    const bookings = job.bookings || [];
    if (bookings.length === 0) return '—';
    return bookings
      .map((b) => b.technicianName || b.technicianId || '')
      .filter(Boolean)
      .join(', ') || '—';
  };

  /**
   * Returns a short status label for one assignment row.
   */
  const assignmentStatusLabel = (
    assignment: NonNullable<PartsReadyItem['assignments']>[number] | null | undefined,
  ) => {
    if (assignment?.completionState === 'pending_photos') return 'Received - photographs uploading';
    if (assignment?.completionState === 'completed') return 'Submitted';
    if (assignment?.submission) return 'Submitted';
    if (assignment?.status === 'started') return 'In progress';
    if (assignment?.status === 'assigned') return 'Not started';
    if (assignment?.status === 'submitted') return 'Submitted';
    return '—';
  };

  /**
   * Search and filters still keep a matching job whole. The tab then keeps each assignment row.
   */
  const waitingCount = items.reduce((count, {job}) =>
    count + (job.legacyWaiting ? 1 : 0) + (job.bookings?.filter(b => b.pending).length || 0), 0);
  const visibleItems = useMemo(
    () => {
      if(queueTab!=='awaiting') return filterAndSortPartsReady(items,filters);
      const waiting: PartsReadyItem[] = [];
      for(const {job} of items) {
        const pending = job.bookings?.filter(b=>b.pending) || [];
        for(const b of pending) waiting.push({job:{...job,bookings:[b]},assignment:null,assignments:[],submission:null});
        if(job.legacyWaiting) waiting.push({job,assignment:null,assignments:[],submission:null});
      }
      return filterAndSortPartsReady(waiting,filters);
    },
    [items, filters,queueTab],
  );
  const filtersActive =
    filters.search.trim() !== '' ||
    filters.branchId !== '' ||
    filters.technicianId !== '' ||
    filters.status !== 'all' ||
    filters.sortField !== 'dateAdded' ||
    filters.sortDirection !== 'desc';


  const [expanded,setExpanded]=useState('');
  const [busy,setBusy]=useState(false);
  const [limit,setLimit]=useState(25);
  useEffect(()=>{setLimit(25);setExpanded('')},[filters,queueTab]);
  const groups=filterAndSortPartsReady(visibleItems.flatMap(item=>{
    const rows=selectPartsReadyRows([item],queueTab==='awaiting'?'outstanding':queueTab)
      .filter(({assignment})=> (queueTab==='awaiting') === !assignment)
      .filter(({assignment})=>filterAndSortPartsReady([{...item,assignment,assignments:assignment?[assignment]:[]}],filters).length);
    if(!rows.length)return [];
    return [{...item,assignment:rows[0].assignment,assignments:rows.flatMap(r=>r.assignment?[r.assignment]:[])}];
  }),filters);
  const jobsOnTab=groups.length;
  const heading=(field:PartsReadySortField,label:string)=>{
    const active=filters.sortField===field, asc=filters.sortDirection==='asc';
    return <th className="p-3" aria-sort={active?(asc?'ascending':'descending'):'none'}>
      <button onClick={()=>setFilters({...filters,sortField:field,sortDirection:active&&asc?'desc':'asc'})}>
        {label} {active?(asc?'↑':'↓'):'↕'}
      </button></th>
  };
  const withdraw=async(job:any,a:PartsReadyAssignment)=>{
    const reason=window.prompt('Unassign '+a.template.name+' from '+(a.technician?.name||'this job')+' on '+job.jobNumber+'?\nAllocated '+new Date(a.assignedAt).toLocaleString()+
      '\nThis form leaves the active list on the next sync. Other forms and bookings stay as they are. Check with the technician for offline work first.\nReason for removing this form');
    if(!reason?.trim())return;
    if(a.status==='started'&&!window.confirm('This form is in progress. Has the technician confirmed it can be removed?'))return;
    setBusy(true);
    try{
      await withdrawJobCardAssignment(a._id,{reason,expectedStatus:a.status,jobId:String(job._id||job.id),templateId:a.template._id,technicianId:a.technician?._id||''});
      await load();
    }catch(e){setError(e instanceof Error?e.message:'Refresh to check whether this form was unassigned.')}
    finally{setBusy(false)}
  };
  if (loading) {
    return (
      <div className="p-6 flex items-center justify-center min-h-[200px]">
        <RefreshCw className="w-8 h-8 animate-spin text-amber-500" />
      </div>
    );
  }

  return (
    <div className="py-6 mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2">
            <ClipboardList className="w-7 h-7 text-amber-500" />
            Job Card Allocations
          </h1>
          <p className="text-gray-600 mt-1">
            New bookings go to <button type="button" className="font-semibold text-ars-primary underline" onClick={()=>{
              setQueueTab('awaiting'); setFilters(EMPTY_PARTS_READY_FILTERS);
            }}>Awaiting allocation ({waitingCount})</button>. Outstanding shows forms already assigned to technicians.
          </p>
        </div>
        {canManage && <button className="rounded-lg bg-amber-400 px-4 py-2 font-semibold" onClick={()=>setManual(!manual)}>+ Allocate Job Card</button>}
        <button
          type="button"
          onClick={load}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-gray-300 bg-white text-gray-700 hover:bg-gray-50"
        >
          <RefreshCw className="w-4 h-4" />
          Refresh
        </button>
      </div>

      {manual && <form className="mb-4 flex flex-wrap items-center gap-3" onSubmit={e=>{e.preventDefault();void findJob();}}>
        <label>Job number <input autoFocus className="rounded-lg border p-2" required maxLength={80} value={number} onChange={e=>setNumber(e.target.value)} placeholder="Full job number"/></label>
        <button className="rounded-lg bg-ars-primary px-4 py-2 text-white" disabled={busy || !number.trim()}>Find job</button>
        <button type="button" onClick={()=>setManual(false)}>Cancel</button>
      </form>}
      <div className="mb-4 flex flex-wrap items-end gap-2">
        <input
          value={filters.search}
          onChange={(event) => setFilters((current) => ({ ...current, search: event.target.value }))}
          placeholder="Job or customer"
          className="h-9 w-44 rounded-lg border border-gray-300 px-3 text-sm"
        />
        <select
          value={filters.branchId}
          onChange={(event) => setFilters((current) => ({ ...current, branchId: event.target.value }))}
          className="h-9 rounded-lg border border-gray-300 px-2 text-sm"
          aria-label="Branch"
        >
          <option value="">All branches</option>
          {branches.map((branch) => (
            <option key={branch._id} value={branch._id}>{branch.name}</option>
          ))}
        </select>
        <select
          value={filters.technicianId}
          onChange={(event) => setFilters((current) => ({ ...current, technicianId: event.target.value }))}
          className="h-9 rounded-lg border border-gray-300 px-2 text-sm"
          aria-label="Technician"
        >
          <option value="">All technicians</option>
          <option value="unassigned">Unassigned</option>
          {technicians.map((technician) => (
            <option key={technician._id} value={technician._id}>{technician.name}</option>
          ))}
        </select>
        <select
          value={filters.status}
          onChange={event=>{
            const status=event.target.value as PartsReadyFilters['status'];
            if(status!=='all')setQueueTab(status==='submitted'?'submitted':status==='unassigned'?'awaiting':'outstanding');
            setFilters(current=>({...current,status}));
          }}
          className="h-9 rounded-lg border border-gray-300 px-2 text-sm"
          aria-label="Form status"
        >
          <option value="all">All form statuses</option>
          <option value="unassigned">No form</option>
          <option value="assigned">Not started</option>
          <option value="started">In progress</option>
          <option value="submitted">Submitted</option>
        </select>
        <select
          value={filters.sortField}
          onChange={(event) => setFilters((current) => ({
            ...current,
            sortField: event.target.value as PartsReadySortField,
          }))}
          className="h-9 rounded-lg border border-gray-300 px-2 text-sm"
          aria-label="Sort by"
        >
          <option value="allocatedAt">Allocation date</option><option value="dateAdded">Date added</option>
          <option value="jobNumber">Job number</option>
          <option value="customer">Customer</option>
          <option value="jobStatus">Job status</option>
          <option value="technicians">Technician(s)</option>
        </select>
        <button
          type="button"
          onClick={() => setFilters((current) => ({
            ...current,
            sortDirection: current.sortDirection === 'asc' ? 'desc' : 'asc',
          }))}
          className="h-9 rounded-lg border border-gray-300 bg-white px-3 text-sm text-gray-700 hover:bg-gray-50"
        >
          {filters.sortDirection === 'asc' ? 'Ascending' : 'Descending'}
        </button>
        <button
          type="button"
          onClick={() => setFilters(EMPTY_PARTS_READY_FILTERS)}
          disabled={!filtersActive}
          className="h-9 rounded-lg border border-gray-300 bg-white px-3 text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-50"
        >
          Clear filters
        </button>
        <span className="pb-2 text-xs text-gray-500">
          {jobsOnTab} {queueTab === 'awaiting' ? 'waiting' : 'jobs'}
        </span>
      </div>

      <div className="mb-4 flex flex-wrap gap-2 border-b border-gray-200" role="tablist" aria-label="Job Card Allocations">
        {([
          ['outstanding', 'Outstanding'], ['awaiting','Awaiting allocation (' + waitingCount + ')'],
          ['submitted', 'Submitted'],
        ] as const).map(([tab, label]) => (
          <button
            key={tab}
            type="button"
            role="tab"
            aria-selected={queueTab === tab}
            onClick={() => {
              setQueueTab(tab);
              setFilters(f=>({...f,status:'all'}));
            }}
            className={`border-b-2 px-4 py-2 text-sm font-medium ${
              queueTab === tab
                ? 'border-amber-500 text-amber-800'
                : 'border-transparent text-gray-500 hover:text-gray-700'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {error && !assigningJob && (
        <div className="mb-4 p-4 rounded-lg bg-red-50 border border-red-200 text-red-800 text-sm">
          {error}
        </div>
      )}


      {!jobsOnTab ? <p className="p-6">No matching jobs. Check the filters or choose another tab.</p> :
      <div className="overflow-x-auto rounded-xl border">
        <table className="w-full text-left text-sm">
          <thead className="bg-gray-50"><tr>
            {heading('jobNumber','Job #')}{heading('customer','Customer')}
            {heading('jobStatus','Job status')}{heading('technicians','Technician(s)')}
            {heading('dateAdded','Date added')}{heading('allocatedAt','Last allocated')}
            <th>Forms</th><th>Actions</th>
          </tr></thead>
          {groups.slice(0,limit).map(item=>{
            const job=item.job as any, forms=item.assignments;
            const id=String(job._id||job.id);
            const status=job.status?.name||'';
            const latest=Math.max(0,...forms.map(a=>Date.parse(a.assignedAt)||0));
            const booking = queueTab==='awaiting' ? job.bookings?.[0] : null;
            return <tbody key={booking?.bookingId || id} className="border-t">
              <tr>
                <td className="p-3"><button className="text-amber-700 underline" onClick={()=>navigate('/jobs?job='+id)}>{job.jobNumber}</button></td>
                <td className="p-3">{customerName(job)}</td><td>{status}</td>
                <td>{Array.from(new Set(forms.map(a=>a.technician?.name).filter(Boolean))).join(', ')||technicianNames(job)}{booking && <div className="text-xs text-gray-600">{formatDate(booking.startDate)} – {formatDate(booking.endDate)}</div>}</td>
                <td className="p-3">{formatDate(job.createdAt||job.startDate)}</td>
                <td className="p-3">{latest?formatDate(new Date(latest).toISOString()):'-'}</td>
                <td>{forms.length?<button className="p-2 text-blue-800 underline" aria-expanded={expanded===id} onClick={()=>setExpanded(expanded===id?'':id)}>{expanded===id?'Hide':'Show'} ({forms.length})</button>:'None'}</td>
                <td>{canManage && job.canAllocate && <div className="flex flex-wrap items-center gap-2">
                  <button disabled={busy} className="flex items-center p-2 text-amber-700" onClick={()=>openAssign(job,booking?.bookingId)}><Plus size={14}/>Assign</button>
                  {booking?.pending && <button disabled={busy} className="rounded border px-2 py-1 text-xs" onClick={()=>dismiss(job)}>No Job Card Required</button>}
                </div>}</td>
              </tr>
              {expanded===id&&forms.map(assignment=>{
                const submission=assignment.submission;
                return <tr key={assignment._id} className="bg-blue-50 border-t"><td colSpan={8}>
                  <div className="flex flex-wrap items-center gap-4 p-4">
                    <strong>{assignment.template?.name||'Unknown form'}</strong>
                    <span>{assignment.technician?.name||technicianNames(job)}</span>
                    <span>Allocated {new Date(assignment.assignedAt).toLocaleString()}</span>
                    <span>{assignmentStatusLabel(assignment)}</span>
                    {assignment.notifiedAt&&<span>Notified {formatDate(assignment.notifiedAt)}</span>}
                    {submission&&<span>{submission.reportNumber} · {formatDate(submission.submittedAt)}</span>}
                    {canManage&&<>
                            {assignment && !assignment.hasReceipt && !assignment.notifiedAt && assignment.status !== 'submitted' && !submission && (
                              <button
                                type="button"
                                onClick={() => handleNotify(assignment._id)}
                                disabled={notifyingId === assignment._id}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded border border-gray-400 text-gray-700 hover:bg-gray-100 text-xs font-medium disabled:opacity-50"
                                title="Record that the technician was notified (no message or email is sent)"
                              >
                                <Bell className="w-3 h-3" />
                                {notifyingId === assignment._id ? 'Saving…' : 'Record notified'}
                              </button>
                            )}
                            {submission && (
                              <button
                                type="button"
                                onClick={() =>
                                  navigate(`/job-card-submissions?submission=${submission._id}`)
                                }
                                className="inline-flex items-center gap-1 px-2 py-1 rounded border border-gray-400 text-gray-700 hover:bg-gray-100 text-xs font-medium"
                                title="View submission"
                              >
                                <Eye className="w-3 h-3" />
                                View
                              </button>
                            )}
                    {(isSuperAdmin||hasPermission('jobs.update'))&&assignment.template?._id&&!assignment.hasReceipt&&!submission&&assignment.status!=='submitted'&&!assignment.completionState&&
                      <button disabled={busy} className="rounded border border-red-300 px-3 py-1 text-red-800" onClick={()=>withdraw(job,assignment)}>Unassign</button>}
                    </>}
                  </div></td></tr>
              })}
            </tbody>
          })}
        </table>
        {jobsOnTab>limit&&<button className="p-3 text-blue-800" onClick={()=>setLimit(limit+25)}>Show more jobs</button>}
      </div>}

      {/* Assign template modal */}
      {assigningJob && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50">
          <div className="bg-white rounded-xl shadow-xl max-w-md w-full p-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-semibold text-gray-900">Assign job card · {assigningJob.jobNumber}</h2>
              <button
                type="button"
                disabled={busy} onClick={() => setAssigningJob(null)}
                className="p-1 rounded hover:bg-gray-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="mb-4 text-sm">{customerName(assigningJob)}</p>
            {error && <p role="alert" className="mb-3 text-red-700">{error}</p>}
            {assigningJob.bookings?.some(b=>b.pending) && <label className="block text-sm font-medium">Booking
              <select value={bookingId} className="mb-4 w-full rounded-lg border p-2" onChange={e=>{
                setBookingId(e.target.value);
                setSelectedTechnicianId(assigningJob.bookings?.find(b=>b.bookingId===e.target.value)?.technicianId || '');
              }}>
                <option value="">Additional form without a booking</option>
                {assigningJob.bookings.filter(b=>b.pending).map(b=><option key={b.bookingId} value={b.bookingId}>{b.technicianName} · {formatDate(b.startDate)} – {formatDate(b.endDate)}</option>)}
              </select>
            </label>}
            <label className="block text-sm font-medium text-gray-700 mb-2">Form</label>
            <select
              value={selectedTemplateId}
              onChange={(e) => setSelectedTemplateId(e.target.value)}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm mb-4"
            >
              <option value="">Select a current template</option>
              {templates.map((t) => (
                <option key={t._id} value={t._id}>
                  {t.name}
                </option>
              ))}
            </select>
            <label className="block text-sm font-medium text-gray-700 mb-2">Technician</label>
            <select
              disabled={!!bookingId}
              value={selectedTechnicianId}
              onChange={(e) => setSelectedTechnicianId(e.target.value)}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm mb-4"
            >
              <option value="">Select technician</option>
              {technicians.map((t) => {
                const linkedEmail =
                  t.user && typeof t.user === 'object' ? t.user.email : null;
                return (
                  <option key={t._id} value={t._id}>
                    {t.name}
                    {linkedEmail ? ` · app: ${linkedEmail}` : ' · no app login linked'}
                  </option>
                );
              })}
            </select>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={busy} onClick={() => setAssigningJob(null)}
                className="px-4 py-2 rounded-lg border border-gray-300 text-gray-700 hover:bg-gray-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleAssign}
                disabled={busy || !selectedTemplateId || !selectedTechnicianId}
                className="px-4 py-2 rounded-lg bg-amber-500 text-gray-900 font-medium hover:bg-amber-600 flex items-center gap-2 disabled:opacity-50"
              >
                <FileCheck className="w-4 h-4" />
                Assign
              </button>
            </div>
          </div>
        </div>
      )}
      {retiredTemplate && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/50">
          <div role="dialog" aria-modal="true" aria-labelledby="retired-template-title" className="bg-white rounded-xl shadow-xl max-w-md w-full p-6">
            <h2 id="retired-template-title" className="text-lg font-semibold text-gray-900 mb-4">Retired Job Card Template</h2>
            <p className="text-sm text-gray-700 mb-3">This job card template is retired and should no longer be used for new jobs.</p>
            <p className="text-sm text-gray-700 mb-5">Please select a current job card template.</p>
            {retirementError && <p role="alert" className="text-red-700 mb-3">{retirementError}</p>}
            <button type="button" autoFocus onClick={viewCurrentTemplates} disabled={refreshingTemplates} className="px-4 py-2 rounded-lg bg-[#0969a9] text-white disabled:opacity-50">View Current Templates</button>
          </div>
        </div>
      )}
    </div>
  );
}
