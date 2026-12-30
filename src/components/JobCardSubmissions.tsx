import { type NoteDocumentType } from '../lib/noteDocuments';
import { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { FileText, Eye, Calendar, User, RefreshCw, MapPin, Edit2, X, Save } from 'lucide-react';
import { archiveJobCardSubmission, getJobCardSubmissions, getJobCardSubmission, getJobCardMachineAssociation, restoreJobCardSubmission, type JobCardMachineAssociation, type JobCardPhotoReport, type JobCardSubmissionRecord, type JobCardWorkEvent } from '../lib/api';
import { photoCountText } from '../utils/jobCardPhotos';
import { FixedJobCardPrintView } from './FixedJobCardPrintView';
import { InspectionReports } from './InspectionReports';
import { DeliveryNotes } from './DeliveryNotes';
import { EditReportDetails } from './EditReportDetails';
import { JobCardMachineLink } from './JobCardMachineLink';
import { useAuth } from '../contexts/AuthContext';
import type { OfficeReportPresentation } from '../lib/api';

export function JobCardSubmissions() {
  const { isAdmin } = useAuth();
  const [detailsTarget, setDetailsTarget] = useState<string | null>(null);
  const [machineAssociation, setMachineAssociation] = useState<JobCardMachineAssociation | null>(null);
  const [linkMachine, setLinkMachine] = useState(false);
  const [searchParams, setSearchParams] = useSearchParams();
  const [view, setView] = useState<'inspections' | 'delivery' | 'collection' | 'return' | 'jobcards' | 'archived'>('inspections');
  const [archiveType, setArchiveType] = useState<'all' | 'inspection' | 'delivery' | 'collection' | 'return' | 'jobcard'>('all');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [archiveTarget, setArchiveTarget] = useState<JobCardSubmissionRecord | null>(null);
  const [submissions, setSubmissions] = useState<JobCardSubmissionRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [previewData, setPreviewData] = useState<{
    officeDetails?: OfficeReportPresentation;
    submission: JobCardSubmissionRecord;
    machine?: Record<string, unknown>;
    originalReportInformation?: Record<string, unknown> | null;
    technicianReportInformation?: Record<string, unknown> | null;
    photoReport?: JobCardPhotoReport;
    finishWork?: { deviceTime: string | null; clockWarning: boolean };
    workEvents?: JobCardWorkEvent[];
  } | null>(null);

  const [pages, setPages] = useState(1);
  const [reload, setReload] = useState(0);
  const load = () => setReload(previous => previous + 1);
  const showJobCards = view === 'jobcards' ||
    (view === 'archived' && (archiveType === 'all' || archiveType === 'jobcard'));

  useEffect(() => {
    if (!showJobCards) return;
    let current = true;
    setLoading(true);
    setError(null);
    setSubmissions([]);
    setTotal(0);
    setPages(1);

    void getJobCardSubmissions({
      search: search.trim(),
      page,
      officeArchived: view === 'archived' ? 'only' : 'exclude',
    }).then(res => {
      if (!current) return;
      const lastPage = Math.max(1, res.pagination?.pages ?? 1);
      // Archiving or restoring the last row can remove a whole page.
      if (page > lastPage) {
        setPage(lastPage);
        return;
      }
      setSubmissions(res.submissions || []);
      setTotal(res.pagination?.total || 0);
      setPages(lastPage);
      setLoading(false);
    }).catch((err: unknown) => {
      if (!current) return;
      setError(err instanceof Error ? err.message : 'Failed to load submissions');
      setLoading(false);
    });
    return () => { current = false; };
  }, [showJobCards, view, search, page, reload]);

  const pager = !loading && pages > 1 ? (
    <nav aria-label="Job card pages" className="flex flex-wrap items-center justify-center gap-3 text-sm">
      <button type="button" className="rounded-lg border bg-white px-3 py-2 font-semibold text-[#0969a9] disabled:opacity-50"
        disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
      <span aria-live="polite">Page {page} of {pages}</span>
      <button type="button" className="rounded-lg border bg-white px-3 py-2 font-semibold text-[#0969a9] disabled:opacity-50"
        disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</button>
    </nav>
  ) : null;

  useEffect(() => {
    const submissionId = searchParams.get('submission');
    if (submissionId) openPreview(submissionId);
  }, [searchParams]);

  const openPreview = async (id: string) => {
    try {
      const data = await getJobCardSubmission(id);
      setPreviewData(data);
      const association = await getJobCardMachineAssociation(id).catch(() => null);
      setMachineAssociation(association);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load submission');
    }
  };

  const closePreview = () => {
    setPreviewData(null);
    setMachineAssociation(null);
    setLinkMachine(false);
    searchParams.delete('submission');
    setSearchParams(searchParams);
  };


  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 to-slate-100 p-4 md:p-8">
      <div className="mx-auto">
        <div className="mb-4 flex flex-wrap gap-2">
          {([
            ['inspections', 'Inspections'],
            ['delivery', 'Delivery Notes'],
            ['collection', 'Collection Notes'],
            ['return', 'Return Notes'],
            ['jobcards', 'Job Card Submissions'],
            ['archived', 'Archived'],
          ] as const).map(([id, label]) => (
            <button key={id} type="button" onClick={() => { setView(id); setPage(1); }} className={`rounded-lg px-4 py-2 text-sm font-bold ${view === id ? 'bg-[#0969a9] text-white' : 'bg-white text-[#383838]'}`}>{label}</button>
          ))}
        </div>
        {view === 'archived' ? (
          <div className="mb-4">
            <select value={archiveType} onChange={(event) => { setPage(1); setArchiveType(event.target.value as typeof archiveType); }} className="rounded-lg border bg-white px-3 py-2 text-sm">
              <option value="all">All reports</option>
              <option value="inspection">Inspections</option>
              <option value="delivery">Delivery notes</option>
              <option value="collection">Collection notes</option>
              <option value="return">Return notes</option>
              <option value="jobcard">Job cards</option>
            </select>
          </div>
        ) : null}
        {view === 'inspections' ? <InspectionReports /> : null}
        {view === 'archived' && (archiveType === 'all' || archiveType === 'inspection') ? <InspectionReports archived /> : null}
        {(['delivery', 'collection', 'return'] as string[]).includes(view) ? <DeliveryNotes key={view} documentType={view as NoteDocumentType} /> : null}
        {view === 'archived' && (['delivery', 'collection', 'return'] as const).filter(type => archiveType === 'all' || archiveType === type).map(type => <DeliveryNotes key={type} documentType={type} archived />)}
        {showJobCards ? (
        <>
        <div className="bg-white rounded-[8px] shadow-lg p-6 mb-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-2xl font-bold text-[#383838] mb-2 flex items-center gap-3">
                <FileText className="w-7 h-7 text-[#0969a9]" />
                Job Card Submissions
              </h1>
              <p className="text-sm text-gray-600">
                View and print completed job cards from technicians
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input value={search} onChange={(event) => { setPage(1); setSearch(event.target.value); }} placeholder="Search report, job, customer or serial" className="rounded-lg border px-3 py-2 text-sm" />
              {!loading && !error && <span className="text-sm text-slate-500">{total} matching</span>}
            <button type="button" onClick={load} className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-gray-300 text-sm hover:bg-gray-50">
              <RefreshCw className="w-4 h-4" /> Refresh
            </button>
            </div>
          </div>
        </div>

        {pager && <div className="mb-4">{pager}</div>}
        {error && (
          <div className="mb-4 p-4 rounded-lg bg-red-50 border border-red-200 text-red-800 text-sm">{error}</div>
        )}

        <div className="bg-white rounded-[8px] shadow-lg p-6">
          {loading ? (
            <div className="text-center py-12">
              <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-[#0969a9] mx-auto mb-4" />
              <p className="text-gray-600">Loading submissions...</p>
            </div>
          ) : error && submissions.length === 0 ? null : submissions.length === 0 ? (
            <div className="text-center py-12">
              <FileText className="w-16 h-16 text-gray-300 mx-auto mb-4" />
              <h3 className="text-lg font-semibold text-gray-700 mb-2">No submissions yet</h3>
              <p className="text-sm text-gray-500">Submissions from technicians will appear here after they complete assigned job cards</p>
            </div>
          ) : (
            <div className="space-y-4">
              {submissions.map((submission) => (
                <div key={submission._id} className="border border-gray-200 rounded-[8px] p-4 hover:shadow-md transition-shadow">
                  <div className="flex items-center justify-between">
                    <div className="flex-1">
                      <div className="flex items-center gap-4 mb-2">
                        <h3 className="font-semibold text-lg text-gray-800">
                          {(submission.job as { jobNumber?: string })?.jobNumber || 'N/A'}
                        </h3>
                        <span className="text-sm text-gray-600">{submission.template?.name || 'N/A'}</span>
                        {submission.reportNumber && (
                          <span className="text-sm text-red-700 font-medium">#{submission.reportNumber}</span>
                        )}
                        {submission.completionState && <span>{submission.completionState === 'pending_photos' ? 'Received - photographs uploading; not completed' : 'Photographs stored - completed'}</span>}
                        {submission.photoSummary && (
                          <span
                            className={
                              submission.photoSummary.complete
                                ? 'text-xs font-medium rounded-md border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-emerald-900'
                                : 'text-xs font-medium rounded-md border border-amber-300 bg-amber-50 px-2 py-0.5 text-amber-900'
                            }
                            title={submission.photoSummary.complete ? 'All photographs received' : 'Photographs are still being uploaded from the technician device'}
                          >
                            Photos: {photoCountText(submission.photoSummary.receivedTotal, submission.photoSummary.expectedTotal)}
                            {submission.photoSummary.complete ? '' : ' - incomplete'}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-4 text-sm text-gray-600">
                        <div className="flex items-center gap-1">
                          <User className="w-4 h-4" />
                          <span>{submission.submittedBy?.firstName} {submission.submittedBy?.lastName}</span>
                        </div>
                        <div className="flex items-center gap-1">
                          <Calendar className="w-4 h-4" />
                                          <span>{new Date(submission.submittedAt).toLocaleString('en-ZA', { timeZone: 'Africa/Johannesburg' })}</span>
                        </div>
                        {submission.submissionLocation ? (
                          <div className="flex items-center gap-1">
                            <MapPin className="w-4 h-4 text-green-600" />
                            <a
                              href={`https://www.google.com/maps?q=${submission.submissionLocation.lat},${submission.submissionLocation.lng}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-green-700 underline hover:text-green-900"
                              title={`Accuracy: ${submission.submissionLocation.accuracy ? Math.round(submission.submissionLocation.accuracy) + 'm' : 'unknown'}`}
                            >
                              View location
                            </a>
                          </div>
                        ) : (
                          <div
                            className="flex items-center gap-1 rounded-md border border-amber-300 bg-amber-50 px-2 py-0.5"
                            title="Technician did not enable location (declined, blocked, or unavailable on the device)"
                          >
                            <MapPin className="w-4 h-4 text-amber-700" />
                            <span className="text-amber-900 font-medium">
                              Location not enabled by technician
                            </span>
                          </div>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {isAdmin && <button
                        type="button"
                        onClick={() => setDetailsTarget(submission._id)}
                        className="px-4 py-2 bg-amber-50 text-amber-700 rounded-[6px] hover:bg-amber-100 transition-colors flex items-center gap-2 text-sm disabled:opacity-50"
                      >
                        <Edit2 className="w-4 h-4" />
                        Edit
                      </button>}
                      {view === 'archived' ? (
                        <button type="button" onClick={() => void restoreJobCardSubmission(submission._id).then(load).catch((error) => setError(error instanceof Error ? error.message : 'The job card could not be restored'))} className="px-4 py-2 rounded-[6px] border text-sm font-semibold">Restore</button>
                      ) : (
                        <button type="button" onClick={() => setArchiveTarget(submission)} className="px-4 py-2 rounded-[6px] border text-sm font-semibold">Archive</button>
                      )}
                      <button
                        type="button"
                        onClick={() => openPreview(submission._id)}
                        className="px-4 py-2 bg-blue-50 text-blue-700 rounded-[6px] hover:bg-blue-100 transition-colors flex items-center gap-2 text-sm"
                      >
                        <Eye className="w-4 h-4" />
                        View &amp; Print
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
          {pager && <div className="mt-5">{pager}</div>}
        </div>
        </>
        ) : null}
      </div>
      {archiveTarget ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6">
            <h3 className="text-lg font-bold">Archive {archiveTarget.reportNumber || 'this job card'}?</h3>
            <p className="mt-2 text-sm text-slate-600">It leaves the active list. The job, machine history and technician completion stay unchanged.</p>
            <div className="mt-5 flex justify-end gap-3">
              <button type="button" className="rounded-lg border px-4 py-2 text-sm font-bold" onClick={() => setArchiveTarget(null)}>Cancel</button>
              <button type="button" className="rounded-lg bg-[#f7c12b] px-4 py-2 text-sm font-bold" onClick={() => void archiveJobCardSubmission(archiveTarget._id).then(() => { setArchiveTarget(null); return load(); }).catch((error) => { setArchiveTarget(null); setError(error instanceof Error ? error.message : 'The job card could not be archived'); })}>Archive</button>
            </div>
          </div>
        </div>
      ) : null}

      {previewData && (
        <FixedJobCardPrintView
          officeDetails={previewData.officeDetails}
          notes={previewData.submission.notes}
          completionState={previewData.submission.completionState}
          onEditReportDetails={isAdmin ? () => setDetailsTarget(previewData.submission._id) : undefined}
          onLinkMachine={isAdmin ? () => setLinkMachine(true) : undefined}
          machineAssociation={machineAssociation}
          template={previewData.submission.template}
          fieldValues={previewData.submission.fieldValues}
          job={previewData.submission.job as Record<string, unknown>}
          machine={previewData.machine}
          originalReportInformation={previewData.originalReportInformation}
          technicianReportInformation={previewData.technicianReportInformation}
          reportNumber={previewData.submission.reportNumber}
          submittedAt={previewData.submission.submittedAt}
          finishWorkDeviceTime={previewData.finishWork?.deviceTime}
          finishWorkClockWarning={previewData.finishWork?.clockWarning}
          workEvents={previewData.workEvents}
          hasSubmissionLocation={!!previewData.submission.submissionLocation}
          submissionId={previewData.submission._id}
          photoReport={previewData.photoReport}
          onClose={closePreview}
        />
      )}
      {detailsTarget && <EditReportDetails kind="job-card" id={detailsTarget} onClose={() => setDetailsTarget(null)} onSaved={async () => { load(); if (previewData?.submission._id === detailsTarget) await openPreview(detailsTarget); }} />}
      {linkMachine && previewData && <JobCardMachineLink submissionId={previewData.submission._id} onClose={() => setLinkMachine(false)} onSaved={() => openPreview(previewData.submission._id)} />}
    </div>
  );
}

