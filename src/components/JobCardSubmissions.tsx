import { type NoteDocumentType } from '../lib/noteDocuments';
import { useState, useEffect, useCallback, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { FileText, Eye, Calendar, User, RefreshCw, MapPin, Edit2 } from 'lucide-react';
import {
  archiveJobCardSubmission,
  getJobCardSubmissions,
  getJobCardSubmission,
  getJobCardMachineAssociation,
  type JobCardMachineAssociation,
  type JobCardPhotoReport,
  type JobCardSubmissionRecord,
  type JobCardTimingSummary,
  type JobCardWorkEvent,
} from '../lib/api';
import { photoCountText } from '../utils/jobCardPhotos';
import { FixedJobCardPrintView } from './FixedJobCardPrintView';
import { InspectionReports } from './InspectionReports';
import { DeliveryNotes } from './DeliveryNotes';
import { ConsolidatedReportArchive } from './ConsolidatedReportArchive';
import { EditReportDetails } from './EditReportDetails';
import { JobCardMachineLink } from './JobCardMachineLink';
import { useAuth } from '../contexts/AuthContext';
import type { OfficeReportPresentation } from '../lib/api';

type ReportsTab = 'inspections' | 'delivery' | 'collection' | 'return' | 'jobcards' | 'archived';

const VALID_TABS: ReadonlySet<string> = new Set(['inspections', 'delivery', 'collection', 'return', 'jobcards', 'archived']);
const PAGE_SIZES = [25, 50, 100] as const;

function jobCardMachineSummary(submission: JobCardSubmissionRecord): string {
  const tr = submission.technicianReportInformation;
  const ri = submission.reportInformation;
  const jobMachines = (submission.job as { machines?: Array<{ make?: string; model?: string; serialNumber?: string; assetNumber?: string }> })?.machines;
  const single = Array.isArray(jobMachines) && jobMachines.length === 1 ? jobMachines[0] : null;
  const makeModel = [tr?.make || ri?.make || single?.make, tr?.model || ri?.model || single?.model].filter(Boolean).join(' ').trim();
  const serial = (tr?.serialNumber || ri?.serialNumber || single?.serialNumber || '').trim();
  const asset = (tr?.assetNumber || single?.assetNumber || '').trim();
  return [makeModel, serial ? `S/N ${serial}` : '', asset ? `Asset ${asset}` : ''].filter(Boolean).join(' · ');
}

function jobCardCustomerSummary(submission: JobCardSubmissionRecord): string {
  const job = submission.job as { customer?: { name?: string }; cashCustomer?: string } | undefined;
  return job?.customer?.name || job?.cashCustomer || submission.reportInformation?.customerName || '';
}

function jobCardStatusSummary(submission: JobCardSubmissionRecord): string {
  const job = submission.job as { status?: { name?: string } } | undefined;
  return job?.status?.name || '';
}

export function JobCardSubmissions() {
  const { isAdmin } = useAuth();
  const [detailsTarget, setDetailsTarget] = useState<string | null>(null);
  const [machineAssociation, setMachineAssociation] = useState<JobCardMachineAssociation | null>(null);
  const [linkMachine, setLinkMachine] = useState(false);
  const [searchParams, setSearchParams] = useSearchParams();

  // Keep active tab synced with URL so returning from any report restores the exact tab and state.
  const tabParam = searchParams.get('tab') || '';
  const view: ReportsTab = (VALID_TABS.has(tabParam) ? tabParam : 'inspections') as ReportsTab;

  const jcSearchParam = searchParams.get('jcSearch') || '';
  const jcFromParam = searchParams.get('jcFrom') || '';
  const jcToParam = searchParams.get('jcTo') || '';
  const jcSortBy: 'submittedAt' | 'reportNumber' = searchParams.get('jcSort') === 'reportNumber' ? 'reportNumber' : 'submittedAt';
  const jcSortOrder: 'asc' | 'desc' = searchParams.get('jcDir') === 'asc' ? 'asc' : 'desc';
  const rawJcLimit = parseInt(searchParams.get('jcLimit') || '25', 10);
  const jcLimit: 25 | 50 | 100 = rawJcLimit === 50 ? 50 : rawJcLimit === 100 ? 100 : 25;
  const rawJcPage = parseInt(searchParams.get('jcPage') || '1', 10);
  const jcPage = Number.isFinite(rawJcPage) && rawJcPage >= 1 ? rawJcPage : 1;

  const [searchInput, setSearchInput] = useState(jcSearchParam);
  useEffect(() => { setSearchInput(jcSearchParam); }, [jcSearchParam]);

  const updateJcParams = useCallback(
    (patch: Record<string, string | null>, resetPage = true) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.set('tab', 'jobcards');
          for (const [key, value] of Object.entries(patch)) {
            if (value === null || value === '') next.delete(key);
            else next.set(key, value);
          }
          if (resetPage) next.delete('jcPage');
          return next;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  const updateJcParamsRef = useRef(updateJcParams);
  updateJcParamsRef.current = updateJcParams;

  useEffect(() => {
    if (view !== 'jobcards') return;
    if (searchInput === jcSearchParam) return;
    const timer = window.setTimeout(() => {
      updateJcParamsRef.current({ jcSearch: searchInput.trim() || null }, true);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [view, searchInput, jcSearchParam]);

  const selectTab = (nextTab: ReportsTab) => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (nextTab === 'inspections') next.delete('tab');
        else next.set('tab', nextTab);
        return next;
      },
      { replace: true },
    );
  };

  const [total, setTotal] = useState(0);
  const [pages, setPages] = useState(1);
  const [archiveTarget, setArchiveTarget] = useState<JobCardSubmissionRecord | null>(null);
  const [submissions, setSubmissions] = useState<JobCardSubmissionRecord[]>([]);
  const [loading, setLoading] = useState(false);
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
    timingSummary?: JobCardTimingSummary;
  } | null>(null);

  const [reload, setReload] = useState(0);
  const load = () => setReload((previous) => previous + 1);
  const showActiveJobCards = view === 'jobcards';

  useEffect(() => {
    if (!showActiveJobCards) return;
    const controller = new AbortController();
    setLoading(true);
    setError(null);

    void getJobCardSubmissions(
      {
        search: jcSearchParam.trim() || undefined,
        from: jcFromParam || undefined,
        to: jcToParam || undefined,
        page: jcPage,
        limit: jcLimit,
        sortBy: jcSortBy,
        sortOrder: jcSortOrder,
        officeArchived: 'exclude',
      },
      controller.signal,
    )
      .then((res) => {
        if (controller.signal.aborted) return;
        const lastPage = Math.max(1, res.pagination?.pages ?? 1);
        if (jcPage > lastPage) {
          updateJcParamsRef.current({ jcPage: lastPage > 1 ? String(lastPage) : null }, false);
          return;
        }
        setSubmissions(res.submissions || []);
        setTotal(res.pagination?.total || 0);
        setPages(lastPage);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        if (err instanceof Error && err.name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'Failed to load submissions');
        setSubmissions([]);
        setTotal(0);
        setPages(1);
        setLoading(false);
      });

    return () => controller.abort();
  }, [showActiveJobCards, jcSearchParam, jcFromParam, jcToParam, jcPage, jcLimit, jcSortBy, jcSortOrder, reload]);

  const openPreview = useCallback(async (id: string) => {
    try {
      const [data, association] = await Promise.all([
        getJobCardSubmission(id),
        getJobCardMachineAssociation(id).catch(() => null),
      ]);
      setPreviewData(data);
      setMachineAssociation(association);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load submission');
    }
  }, []);

  const submissionParam = searchParams.get('submission');
  useEffect(() => {
    if (submissionParam) void openPreview(submissionParam);
  }, [submissionParam, openPreview]);

  const closePreview = () => {
    setPreviewData(null);
    setMachineAssociation(null);
    setLinkMachine(false);
    if (searchParams.has('submission')) {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.delete('submission');
          return next;
        },
        { replace: true },
      );
    }
  };

  const startRow = total === 0 ? 0 : (jcPage - 1) * jcLimit + 1;
  const endRow = Math.min(total, jcPage * jcLimit);

  const pager = (
    <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
      <span aria-live="polite" className="font-medium text-slate-700">
        {total === 0 ? '0 matching submissions' : `Showing ${startRow}–${endRow} of ${total} matching submissions · Page ${jcPage} of ${pages}`}
      </span>
      <div className="flex flex-wrap items-center gap-2">
        <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600">
          <span>Rows per page</span>
          <select
            aria-label="Job card submissions per page"
            value={jcLimit}
            onChange={(e) => updateJcParams({ jcLimit: e.target.value }, true)}
            className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-800"
          >
            {PAGE_SIZES.map((size) => (
              <option key={size} value={size}>{size}</option>
            ))}
          </select>
        </label>
        <nav aria-label="Job card pages" className="inline-flex items-center gap-1.5">
          <button
            type="button"
            className="rounded-lg border bg-white px-2.5 py-1.5 font-semibold text-[#0969a9] disabled:opacity-40"
            disabled={loading || jcPage <= 1}
            onClick={() => updateJcParams({ jcPage: null }, false)}
          >
            First
          </button>
          <button
            type="button"
            className="rounded-lg border bg-white px-2.5 py-1.5 font-semibold text-[#0969a9] disabled:opacity-40"
            disabled={loading || jcPage <= 1}
            onClick={() => updateJcParams({ jcPage: jcPage - 1 > 1 ? String(jcPage - 1) : null }, false)}
          >
            Previous
          </button>
          <span className="px-2 text-xs font-semibold text-slate-700">Page {jcPage} of {pages}</span>
          <button
            type="button"
            className="rounded-lg border bg-white px-2.5 py-1.5 font-semibold text-[#0969a9] disabled:opacity-40"
            disabled={loading || jcPage >= pages}
            onClick={() => updateJcParams({ jcPage: String(jcPage + 1) }, false)}
          >
            Next
          </button>
          <button
            type="button"
            className="rounded-lg border bg-white px-2.5 py-1.5 font-semibold text-[#0969a9] disabled:opacity-40"
            disabled={loading || jcPage >= pages}
            onClick={() => updateJcParams({ jcPage: String(pages) }, false)}
          >
            Last
          </button>
        </nav>
      </div>
    </div>
  );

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
            <button
              key={id}
              type="button"
              onClick={() => selectTab(id)}
              className={`rounded-lg px-4 py-2 text-sm font-bold ${view === id ? 'bg-[#0969a9] text-white' : 'bg-white text-[#383838]'}`}
            >
              {label}
            </button>
          ))}
        </div>

        {view === 'inspections' ? <InspectionReports /> : null}
        {(['delivery', 'collection', 'return'] as string[]).includes(view) ? (
          <DeliveryNotes key={view} documentType={view as NoteDocumentType} />
        ) : null}
        {view === 'archived' ? (
          <ConsolidatedReportArchive onOpenJobCard={(id) => void openPreview(id)} reloadSignal={reload} />
        ) : null}

        {showActiveJobCards ? (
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
                  <input
                    value={searchInput}
                    onChange={(event) => setSearchInput(event.target.value)}
                    placeholder="Search report, job, customer or serial"
                    className="rounded-lg border px-3 py-2 text-sm"
                  />
                  <input
                    type="date"
                    aria-label="Submitted from"
                    value={jcFromParam}
                    onChange={(event) => updateJcParams({ jcFrom: event.target.value || null }, true)}
                    className="rounded-lg border px-2.5 py-2 text-sm"
                  />
                  <input
                    type="date"
                    aria-label="Submitted to"
                    value={jcToParam}
                    onChange={(event) => updateJcParams({ jcTo: event.target.value || null }, true)}
                    className="rounded-lg border px-2.5 py-2 text-sm"
                  />
                  <select
                    aria-label="Sort job card submissions"
                    value={`${jcSortBy}:${jcSortOrder}`}
                    onChange={(event) => {
                      const [s, d] = event.target.value.split(':');
                      updateJcParams({ jcSort: s === 'submittedAt' ? null : s, jcDir: d === 'desc' ? null : d }, true);
                    }}
                    className="rounded-lg border bg-white px-2.5 py-2 text-sm"
                  >
                    <option value="submittedAt:desc">Newest first</option>
                    <option value="submittedAt:asc">Oldest first</option>
                    <option value="reportNumber:asc">Report # A–Z</option>
                    <option value="reportNumber:desc">Report # Z–A</option>
                  </select>
                  {(searchInput || jcFromParam || jcToParam) && (
                    <button
                      type="button"
                      onClick={() => {
                        setSearchInput('');
                        updateJcParams({ jcSearch: null, jcFrom: null, jcTo: null }, true);
                      }}
                      className="text-sm font-semibold text-[#0969a9] px-2"
                    >
                      Clear
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={load}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-gray-300 text-sm hover:bg-gray-50"
                  >
                    <RefreshCw className="w-4 h-4" /> Refresh
                  </button>
                </div>
              </div>
            </div>

            {!loading && !error && <div className="mb-4">{pager}</div>}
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
                  {submissions.map((submission) => {
                    const customerLabel = jobCardCustomerSummary(submission);
                    const machineLabel = jobCardMachineSummary(submission);
                    const statusLabel = jobCardStatusSummary(submission);
                    return (
                      <div key={submission._id} className="border border-gray-200 rounded-[8px] p-4 hover:shadow-md transition-shadow">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="flex-1 min-w-0">
                            <div className="flex flex-wrap items-center gap-3 mb-2">
                              <h3 className="font-semibold text-lg text-gray-800">
                                {(submission.job as { jobNumber?: string })?.jobNumber || 'N/A'}
                              </h3>
                              <span className="text-sm text-gray-600">{submission.template?.name || 'N/A'}</span>
                              {submission.reportNumber && (
                                <span className="text-sm text-red-700 font-medium">#{submission.reportNumber}</span>
                              )}
                              {statusLabel && (
                                <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
                                  {statusLabel}
                                </span>
                              )}
                              {submission.completionState && (
                                <span className="text-xs text-slate-600">
                                  {submission.completionState === 'pending_photos'
                                    ? 'Received - photographs uploading; not completed'
                                    : 'Photographs stored - completed'}
                                </span>
                              )}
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
                            {(customerLabel || machineLabel) && (
                              <div className="mb-1.5 text-sm text-slate-700">
                                {customerLabel && <span className="font-medium">{customerLabel}</span>}
                                {customerLabel && machineLabel ? ' · ' : ''}
                                {machineLabel && <span className="text-slate-600">{machineLabel}</span>}
                              </div>
                            )}
                            <div className="flex flex-wrap items-center gap-4 text-sm text-gray-600">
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
                            {isAdmin && (
                              <button
                                type="button"
                                onClick={() => setDetailsTarget(submission._id)}
                                className="px-4 py-2 bg-amber-50 text-amber-700 rounded-[6px] hover:bg-amber-100 transition-colors flex items-center gap-2 text-sm disabled:opacity-50"
                              >
                                <Edit2 className="w-4 h-4" />
                                Edit
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setArchiveTarget(submission)}
                              className="px-4 py-2 rounded-[6px] border text-sm font-semibold"
                            >
                              Archive
                            </button>
                            <button
                              type="button"
                              onClick={() => void openPreview(submission._id)}
                              className="px-4 py-2 bg-blue-50 text-blue-700 rounded-[6px] hover:bg-blue-100 transition-colors flex items-center gap-2 text-sm"
                            >
                              <Eye className="w-4 h-4" />
                              View &amp; Print
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
              {!loading && !error && submissions.length > 0 && <div className="mt-5">{pager}</div>}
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
              <button
                type="button"
                className="rounded-lg bg-[#f7c12b] px-4 py-2 text-sm font-bold"
                onClick={() =>
                  void archiveJobCardSubmission(archiveTarget._id)
                    .then(() => {
                      setArchiveTarget(null);
                      return load();
                    })
                    .catch((err) => {
                      setArchiveTarget(null);
                      setError(err instanceof Error ? err.message : 'The job card could not be archived');
                    })
                }
              >
                Archive
              </button>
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
          fieldValues={previewData.submission.fieldValues || []}
          job={previewData.submission.job as Record<string, unknown>}
          machine={previewData.machine}
          originalReportInformation={previewData.originalReportInformation}
          technicianReportInformation={previewData.technicianReportInformation}
          reportNumber={previewData.submission.reportNumber}
          submittedAt={previewData.submission.submittedAt}
          finishWorkDeviceTime={previewData.finishWork?.deviceTime}
          finishWorkClockWarning={previewData.finishWork?.clockWarning}
          workEvents={previewData.workEvents}
          timingSummary={previewData.timingSummary}
          hasSubmissionLocation={!!previewData.submission.submissionLocation}
          submissionId={previewData.submission._id}
          photoReport={previewData.photoReport}
          onClose={closePreview}
        />
      )}

      {detailsTarget && (
        <EditReportDetails
          kind="job-card"
          id={detailsTarget}
          onClose={() => setDetailsTarget(null)}
          onSaved={async () => {
            load();
            if (previewData?.submission._id === detailsTarget) await openPreview(detailsTarget);
          }}
        />
      )}

      {linkMachine && previewData && (
        <JobCardMachineLink
          submissionId={previewData.submission._id}
          onClose={() => setLinkMachine(false)}
          onSaved={() => void openPreview(previewData.submission._id)}
        />
      )}
    </div>
  );
}
