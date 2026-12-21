import { useEffect, useRef, useState } from 'react';
import { fitInspectionPhoto } from '../lib/fitInspectionPhoto';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { InspectionReview } from './InspectionReview';
import { EditReportDetails } from './EditReportDetails';
import { InspectionAssociationCorrection } from './InspectionAssociationCorrection';
import {
  archiveInspection,
  linkInspectionJob,
  listInspections,
  openInspectionPrint,
  restoreInspection,
  retryInspectionAttachment,
  uploadOfficeInspectionPhoto,
  type InspectionListItem,
  getJobs,
  type Job,
} from '../lib/api';

export function inspectionLinkLabel(item: InspectionListItem): string {
  if (item.associationCorrection) return item.associationCorrection.machineUnlinked ? 'Machine needed' : 'Linked';
  if (!item.customer && !item.machine) return 'Customer and machine needed';
  if (!item.customer) return 'Customer needed';
  return item.machine ? 'Linked' : 'Machine needed';
}

function InspectionLinkStatus({ item }: { item: InspectionListItem }) {
  const label = inspectionLinkLabel(item);
  return <span className={`inline-block rounded px-2 py-1 text-xs font-semibold ${label === 'Linked'
    ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-100 text-amber-900'}`}>
    {label === 'Linked' ? 'Customer and machine linked' : label}
  </span>;
}

function inspectionPhotosPending(inspection: InspectionListItem): boolean {
  if (inspection.photosPending) return true;
  const expected = inspection.expectedPhotoCount || 0;
  const received = inspection.photoCount ?? inspection.photos?.length ?? 0;
  return expected > 0 && received < expected;
}

export function inspectionLinkJobSearch(search: string): { search: string; limit: 20; allTime: 'true' } {
  return { search: search.trim(), limit: 20, allTime: 'true' };
}

function inspectionMachineLabel(inspection: InspectionListItem): string {
  const snapshot = inspection.machineSnapshot;
  const name = [snapshot?.make, snapshot?.model].filter(Boolean).join(' ');
  const identity = [
    snapshot?.serialNumber ? `Serial ${snapshot.serialNumber}` : '',
    snapshot?.assetNumber ? `Asset ${snapshot.assetNumber}` : '',
  ].filter(Boolean);
  const detail = [name, ...identity].filter(Boolean).join(' · ');
  if (inspection.machineNotListed) return detail ? `Machine not listed · ${detail}` : 'Machine not listed';
  return detail;
}

/**
 * Office list of submitted inspections. Creating a job uses the existing job form fields and numbering.
 */
function formatOfficeDate(value?: string): string {
  if (!value) return '';
  return new Date(value).toLocaleString('en-ZA', { timeZone: 'Africa/Johannesburg' });
}

export function InspectionReports({ archived = false }: { archived?: boolean }) {
  const { isAdmin, hasPermission, user } = useAuth();
  const canReview = !archived && isAdmin && user?.role?.isActive !== false && hasPermission('job_card_submissions.read');
  const [reviewTarget, setReviewTarget] = useState<InspectionListItem | null>(null);
  const [detailsTarget, setDetailsTarget] = useState<string | null>(null);
  const [associationTarget, setAssociationTarget] = useState<InspectionListItem | null>(null);
  const navigate = useNavigate();
  const [inspections, setInspections] = useState<InspectionListItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const requestId = useRef(0);
  const [requiresLinking, setRequiresLinking] = useState(false);
  const [reviewRequired,setReviewRequired]=useState(false);
  const [linked, setLinked] = useState<'' | 'yes' | 'no'>('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [message, setMessage] = useState('');
  const [photoBusy, setPhotoBusy] = useState<{ id: string; stage: 'Preparing' | 'Uploading' } | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<InspectionListItem | null>(null);
  const [linkTarget, setLinkTarget] = useState<InspectionListItem | null>(null);
  const [jobSearch, setJobSearch] = useState('');
  const [jobResults, setJobResults] = useState<Job[]>([]);
  const [jobsLoading, setJobsLoading] = useState(false);
  const [selectedJob, setSelectedJob] = useState<Job | null>(null);
  const [linking, setLinking] = useState(false);
  const [createTarget, setCreateTarget] = useState<InspectionListItem | null>(null);

  const load = async () => {
    const id = ++requestId.current;
    try {
      const result = await listInspections({
        requiresLinking, reviewRequired, summaryOnly: true,
        search: search.trim(),
        linked,
        from: from ? new Date(`${from}T00:00:00`).toISOString() : '',
        to: to ? new Date(`${to}T23:59:59`).toISOString() : '',
        page,
        officeArchived: archived ? 'only' : 'exclude',
        sortBy: 'date',
        sortOrder: 'desc',
      });
      if (requestId.current !== id) return;
      if (page > 1 && !result.inspections?.length) {
        setPage(Math.max(1, Math.ceil((result.pagination?.total || 0) / 25)));
        return;
      }
      setInspections(result.inspections || []);
      setTotal(result.pagination?.total || result.inspections?.length || 0);
    } catch (error) {
      if (requestId.current !== id) return;
      setInspections([]);
      setTotal(0);
      setMessage(error instanceof Error ? error.message : 'Inspections could not be loaded');
    }
  };

  const attachPhoto = async (inspection: InspectionListItem, file: File) => {
    if (photoBusy) return;
    const id = inspection._id;
    const listRequest = requestId.current;
    setMessage('');
    setPhotoBusy({ id, stage: 'Preparing' });
    try {
      const jpeg = await fitInspectionPhoto(file);
      setPhotoBusy({ id, stage: 'Uploading' });
      await uploadOfficeInspectionPhoto(id, jpeg);
      setMessage(`Photo attached to ${inspection.referenceNumber || 'the inspection'}.`);
      // Do not replace a new search or page with the list from before the upload.
      if (listRequest === requestId.current) await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'The photo could not be attached.');
    } finally {
      setPhotoBusy(null);
    }
  };

  useEffect(() => {
    void load();
  }, [archived, page, linked, from, to, search, reviewRequired, requiresLinking]);

  useEffect(() => {
    if (!linkTarget) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      setJobsLoading(true);
      void getJobs(inspectionLinkJobSearch(jobSearch))
        .then((found) => {
          if (!cancelled) setJobResults(found.jobs || []);
        })
        .catch(() => {
          if (!cancelled) setJobResults([]);
        })
        .finally(() => {
          if (!cancelled) setJobsLoading(false);
        });
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [jobSearch, linkTarget]);

  const createFollowUp = (inspection: InspectionListItem) => {
    if(inspection.reviewState==='required'){setMessage('Office review must be completed before follow-up work.');return;}
    if (inspection.followUpJob?._id) {
      setMessage(`Already linked to ${inspection.followUpJob.jobNumber || 'a job'}. Open that job to print the inspection.`);
      return;
    }
    setCreateTarget(inspection);
  };

  const confirmCreate = () => {
    if (!createTarget) return;
    const inspectionId = createTarget._id;
    setCreateTarget(null);
    navigate(`/jobs?inspection=${inspectionId}`);
  };

  const openLink = (inspection: InspectionListItem) => {
    if(inspection.reviewState==='required'){setMessage('Office review must be completed before follow-up work.');return;}
    setLinkTarget(inspection);
    setJobSearch('');
    setSelectedJob(null);
    setJobResults([]);
  };

  const closeLink = () => {
    if (linking) return;
    setLinkTarget(null);
    setSelectedJob(null);
    setJobSearch('');
  };

  const confirmLink = async () => {
    if (!linkTarget || !selectedJob) return;
    setLinking(true);
    try {
      await linkInspectionJob(linkTarget._id, selectedJob._id);
      setMessage(`Linked inspection ${linkTarget.referenceNumber} to ${selectedJob.jobNumber}. The job was not marked complete.`);
      setLinkTarget(null);
      setSelectedJob(null);
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'The job could not be linked.');
    } finally {
      setLinking(false);
    }
  };

  return (
    <div className="bg-white rounded-[8px] shadow-lg p-3 sm:p-6 mb-6">
      <h2 className="text-xl font-bold text-[#383838] mb-2">{archived ? 'Archived inspections' : 'Inspections'}</h2>
      <p className="text-sm text-slate-600 mb-4">
        {archived
          ? 'Archived inspections keep their answers, signatures, photos and linked jobs.'
          : 'Submitted inspections stay here even if no follow-up job is created.'}
      </p>
      <div className="mb-4 flex flex-wrap items-center gap-2 [&>input]:min-w-0 [&>input]:max-w-full [&>select]:max-w-full">
        <input value={search} onChange={(event) => { setPage(1); setSearch(event.target.value); }} placeholder="Search reference, customer, serial or asset" className="w-full sm:w-[22rem] rounded-lg border border-slate-300 px-3 py-2 text-sm" />
        <select aria-label="Follow-up job" value={linked} onChange={(event) => { setPage(1); setLinked(event.target.value as '' | 'yes' | 'no'); }} className="rounded-lg border border-slate-300 px-3 py-2 text-sm">
          <option value="">All job statuses</option>
          <option value="yes">Linked to a job</option>
          <option value="no">No linked job</option>
        </select>
        <input type="date" value={from} onChange={(event) => { setPage(1); setFrom(event.target.value); }} aria-label="Submitted from" className="rounded-lg border border-slate-300 px-3 py-2 text-sm" />
        <input type="date" value={to} onChange={(event) => { setPage(1); setTo(event.target.value); }} aria-label="Submitted to" className="rounded-lg border border-slate-300 px-3 py-2 text-sm" />
        <button type="button" className="text-sm font-semibold text-[#0969a9]" onClick={() => { setSearch(''); setLinked(''); setRequiresLinking(false); setReviewRequired(false); setFrom(''); setTo(''); setPage(1); }}>Clear filters</button>
        <span className="text-sm text-slate-500">{total} matching</span>
      </div>
      <div className="mb-3 flex flex-wrap gap-4 text-sm">
        <label className="flex items-center gap-2 font-semibold">
          <input type="checkbox" checked={requiresLinking} onChange={event => { setRequiresLinking(event.target.checked); setPage(1); }} />
          Requires linking
        </label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={reviewRequired} onChange={event=>{setReviewRequired(event.target.checked);setPage(1);}}/> Office review required</label>
      </div>
      {message ? <p role="status" className="text-sm mb-3 text-[#075a8f]">{message}</p> : null}
      <div className="overflow-x-auto rounded-lg border border-slate-200">
        <table className="w-full text-left text-sm max-lg:block">
          <thead className="bg-slate-100 text-slate-600 max-lg:sr-only">
            <tr className="[&>th]:px-3 [&>th]:py-2.5 [&>th]:font-semibold">
              <th scope="col" className="w-px">Inspection</th>
              <th scope="col">Customer / site</th>
              <th scope="col" className="w-[14%]">Reporter</th>
              <th scope="col" className="w-32">Date</th>
              <th scope="col" className="w-[42%]">Actions</th>
            </tr>
          </thead>
          <tbody className="max-lg:block">
            {inspections.map((inspection) => (
              <tr
                key={inspection._id}
                className="border-t border-slate-300 odd:bg-white even:bg-[#f3f8fd] hover:!bg-[#e4f2fd] focus-within:!bg-[#e4f2fd] max-lg:grid max-lg:grid-cols-2 max-lg:gap-y-1 max-lg:p-3 lg:[&>td]:px-3 lg:[&>td]:py-2"
              >
                <th scope="row" className="whitespace-nowrap font-semibold text-slate-900 lg:px-3 lg:py-2">{inspection.referenceNumber || 'Inspection'}{inspection.reviewState==='required'?<span role="status" className="mt-1 block w-fit rounded bg-amber-100 px-2 py-1 text-xs text-amber-900">Review required</span>:inspection.templateEvidence?.superseded?<div className="text-xs">Earlier approved template version</div>:null}</th>
                <td className="space-y-0.5 [overflow-wrap:anywhere] max-lg:col-span-2">
                  <div className="font-medium">{inspection.siteLabel || 'Not captured'}</div>
                  <InspectionLinkStatus item={inspection} />
                  {inspection.reviewState === 'required' && (
                    <p className="text-xs leading-5 text-amber-900">{inspection.templateEvidence?.reason || 'Office review required before release.'}</p>
                  )}
                  {inspection.technicianProposal && <details><summary>Original technician proposal</summary><div>{String(inspection.technicianProposal.siteLabel || 'Site not captured')}</div>{Object.entries((inspection.technicianProposal.reportInformation || {}) as Record<string,unknown>).filter(([,value])=>['string','number','boolean'].includes(typeof value)).map(([label,value])=><div key={label}>{label}: {String(value)}</div>)}</details>}
                  {inspection.associationCorrection ? (
                    <>
                      <div className="text-xs text-[#075a8f]">Corrected customer: {inspection.associationCorrection.effectiveCustomerName}</div>
                      <div className="text-xs text-[#075a8f]">Corrected machine: {inspection.associationCorrection.effectiveMachineLabel}</div>
                    </>
                  ) : null}
                  {!inspection.associationCorrection && inspectionMachineLabel(inspection) ? (
                    <div className="text-xs text-slate-500">{inspectionMachineLabel(inspection)}</div>
                  ) : null}
                </td>
                <td className="[overflow-wrap:anywhere] max-lg:col-span-2">
                  <span className="mr-2 text-xs font-semibold text-slate-600 lg:hidden">Reporter</span>
                  {`${inspection.reporter?.firstName || ''} ${inspection.reporter?.lastName || ''}`.trim()}
                </td>
                <td className="tabular-nums max-lg:col-start-2 max-lg:row-start-1 max-lg:text-right max-lg:text-xs">{formatOfficeDate(inspection.serverReceivedAt)}</td>
                <td
                  aria-label={`Actions for ${inspection.referenceNumber || 'inspection'}`}
                  className="text-[13px] max-lg:col-span-2 max-lg:mt-1 max-lg:border-t max-lg:border-slate-200 max-lg:pt-1 [&_button]:min-h-7 [&_button]:text-left [&_button:hover]:underline [&_button:focus-visible]:underline"
                >
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-0.5">
                    <button type="button" className="text-[#0969a9] font-semibold" onClick={() => void openInspectionPrint(inspection._id).catch((error) => setMessage(error instanceof Error ? error.message : 'The inspection could not be opened'))}>
                      View & Print
                    </button>
                    {canReview && inspection.reviewState === 'required' && !inspection.officeArchivedAt && (
                      <button type="button" aria-haspopup="dialog" disabled={photoBusy?.id === inspection._id}
                        className="rounded bg-[#0969a9] px-3 py-1 font-semibold text-white disabled:opacity-50"
                        onClick={() => { setMessage(''); setReviewTarget(inspection); }}>
                        Review &amp; Release
                      </button>
                    )}
                    {isAdmin && <button type="button" className="text-[#0969a9] font-semibold" onClick={() => setDetailsTarget(inspection._id)}>Edit Report Details</button>}
                    {isAdmin && <button type="button" className="text-[#0969a9] font-semibold" onClick={() => setAssociationTarget(inspection)}>Correct Customer / Machine</button>}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-0.5">
                    {archived ? (
                      <button type="button" className="text-[#383838] font-semibold" onClick={() => void restoreInspection(inspection._id).then(load).catch((error) => setMessage(error instanceof Error ? error.message : 'The inspection could not be restored'))}>
                        Restore
                      </button>
                    ) : (
                      <>
                        <button type="button" className="text-[#383838] font-semibold" onClick={() => createFollowUp(inspection)}>
                          Create job
                        </button>
                        <button type="button" className="text-[#383838] font-semibold" onClick={() => openLink(inspection)}>
                          Link job
                        </button>
                        <button type="button" className="text-[#383838] font-semibold" onClick={() => setArchiveTarget(inspection)}>
                          Archive
                        </button>
                        <label className="flex min-h-7 items-center text-[#0969a9] font-semibold cursor-pointer hover:underline focus-within:underline focus-within:outline">
                          <span aria-live="polite">
                            {photoBusy?.id === inspection._id ? `${photoBusy.stage} photo…` : 'Add photos'}
                          </span>
                          <input
                            disabled={photoBusy !== null}
                            type="file"
                            accept="image/jpeg,image/png,image/webp"
                            className="sr-only"
                            onChange={(event) => {
                              const file = event.target.files?.[0];
                              event.target.value = '';
                              if (file) void attachPhoto(inspection, file);
                            }}
                          />
                        </label>
                      </>
                    )}
                    {inspectionPhotosPending(inspection) ? (
                      <span className="text-xs font-semibold text-amber-800">Photos still need uploading</span>
                    ) : null}
                    {inspection.attachmentPending ? (
                      <button type="button" className="text-amber-800 font-semibold" onClick={() => void retryInspectionAttachment(inspection._id).then(load)}>
                        Retry attachment
                      </button>
                    ) : null}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-3 flex items-center gap-3 text-sm">
        <button type="button" disabled={page <= 1} className="font-semibold disabled:opacity-40" onClick={() => setPage((current) => Math.max(1, current - 1))}>Previous</button>
        <span>Page {page}</span>
        <button type="button" disabled={page * 25 >= total} className="font-semibold disabled:opacity-40" onClick={() => setPage((current) => current + 1)}>Next</button>
      </div>
      {canReview && reviewTarget && (
        <InspectionReview key={reviewTarget._id} inspection={reviewTarget}
          onClose={() => { setReviewTarget(null); void load(); }}
          onReleased={(reference) => {
            setReviewTarget(null);
            setMessage(`${reference} released. Open View & Print again for the current report. No email was sent.`);
            void load();
          }} />
      )}
      {detailsTarget && <EditReportDetails kind="inspection" id={detailsTarget} onClose={() => setDetailsTarget(null)} onSaved={load} />}
      {associationTarget && <InspectionAssociationCorrection inspection={associationTarget} onClose={() => setAssociationTarget(null)} onSaved={load} />}
      {archiveTarget ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
            <h3 className="text-lg font-bold">Archive {archiveTarget.referenceNumber || 'this inspection'}?</h3>
            <p className="mt-2 text-sm text-slate-600">It leaves the active list and stays available under Archived, with its status, answers, signatures, photos and linked job kept. Restore it before creating or linking a new job.</p>
            <div className="mt-5 flex justify-end gap-3">
              <button type="button" className="rounded-lg border px-4 py-2 text-sm font-bold" onClick={() => setArchiveTarget(null)}>Cancel</button>
              <button type="button" className="rounded-lg bg-[#f7c12b] px-4 py-2 text-sm font-bold" onClick={() => void archiveInspection(archiveTarget._id).then(() => { setArchiveTarget(null); setMessage('Inspection archived.'); return load(); }).catch((error) => { setArchiveTarget(null); setMessage(error instanceof Error ? error.message : 'The inspection could not be archived'); })}>Archive</button>
            </div>
          </div>
        </div>
      ) : null}

      {createTarget ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl">
            <div className="rounded-t-2xl bg-gradient-to-r from-[#0969a9] to-[#0a7bc4] px-6 py-4 text-white">
              <h3 className="text-lg font-bold">Create a job</h3>
              <p className="text-sm text-white/90">
                {createTarget.referenceNumber || 'Inspection'} · {createTarget.customer?.name || createTarget.siteLabel}
              </p>
            </div>
            <div className="p-6">
              <p className="text-sm text-[#383838]">Are you sure you want to create a job</p>
              <div className="mt-5 flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setCreateTarget(null)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-bold text-[#383838] hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={confirmCreate}
                  className="rounded-lg bg-[#f7c12b] px-4 py-2 text-sm font-bold text-[#383838]"
                >
                  Create job
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {linkTarget ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white shadow-2xl">
            <div className="rounded-t-2xl bg-gradient-to-r from-[#0969a9] to-[#0a7bc4] px-6 py-4 text-white">
              <h3 className="text-lg font-bold">Link an existing job</h3>
              <p className="text-sm text-white/90">
                {linkTarget.referenceNumber || 'Inspection'} · {linkTarget.customer?.name || linkTarget.siteLabel}
              </p>
            </div>
            <div className="p-6">
              <label className="block text-sm font-medium text-slate-600 mb-2" htmlFor="inspection-job-search">
                Search job number
              </label>
              <input
                id="inspection-job-search"
                autoFocus
                value={jobSearch}
                onChange={(event) => {
                  setJobSearch(event.target.value);
                  setSelectedJob(null);
                }}
                placeholder="Type a job number, customer, or site"
                className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm focus:border-[#0969a9] focus:outline-none focus:ring-2 focus:ring-[#0969a9]"
              />
              <div className="mt-3 max-h-64 overflow-y-auto rounded-lg border border-slate-200">
                {jobsLoading ? <p className="px-3 py-3 text-sm text-slate-500">Searching jobs…</p> : null}
                {!jobsLoading && jobResults.length === 0 ? (
                  <p className="px-3 py-3 text-sm text-slate-500">No jobs match that search.</p>
                ) : null}
                {jobResults.map((job) => {
                  const selected = selectedJob?._id === job._id;
                  const customer = job.customer?.name || job.cashCustomer || 'No customer name';
                  return (
                    <button
                      key={job._id}
                      type="button"
                      onClick={() => setSelectedJob(job)}
                      className={`flex w-full items-center justify-between gap-3 border-b border-slate-100 px-3 py-3 text-left last:border-b-0 ${
                        selected ? 'bg-[#e8f4fc]' : 'bg-white hover:bg-slate-50'
                      }`}
                    >
                      <span>
                        <span className="block font-semibold text-[#383838]">{job.jobNumber}</span>
                        <span className="block text-sm text-slate-600">{customer}</span>
                      </span>
                      {job.status?.name ? <span className="text-xs text-slate-500">{job.status.name}</span> : null}
                    </button>
                  );
                })}
              </div>
              <div className="mt-5 flex justify-end gap-3">
                <button
                  type="button"
                  onClick={closeLink}
                  disabled={linking}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-bold text-[#383838] hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => void confirmLink()}
                  disabled={!selectedJob || linking}
                  className="rounded-lg bg-[#f7c12b] px-4 py-2 text-sm font-bold text-[#383838] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {linking ? 'Linking…' : 'Link job'}
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
