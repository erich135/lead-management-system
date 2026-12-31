import { useRef, useState } from 'react';
import { X, Download, Printer, Loader2 } from 'lucide-react';
import type { FieldValueEntry } from '../utils/fixedJobCardValues';
import { createFixedJobCardFieldResolver } from '../utils/fixedJobCardFieldResolver';
import { getJobCardReportHeader } from '../utils/arsJobCardHeaderDefaults';
import { downloadOptimizedOfficePdf } from '../utils/optimizedOfficePdf';
import { filterVisibleSections } from '../utils/fixedJobCardSections';
import type { JobCardPhotoReport, JobCardTimingSummary, JobCardWorkEvent } from '../lib/api';
import { photoLoadCounts, type JobCardPhotoRenderData } from '../utils/jobCardPhotos';
import { useJobCardPhotoImages } from '../hooks/useJobCardPhotoImages';
import { JobCardPhotoLightbox } from './JobCardPhotoLightbox';
import { MechanicalChecklistReportDocument } from './fixedJobCardReports/MechanicalChecklistReportDocument';
import { RepairStatusReportDocument } from './fixedJobCardReports/RepairStatusReportDocument';
import { GenericSectionReportDocument } from './fixedJobCardReports/GenericSectionReportDocument';
import { JobCardWorkEvents } from './fixedJobCardReports/JobCardWorkEvents';
import type { OfficeReportPresentation } from '../lib/api';
import { projectAmendmentAnswers, amendmentPresentationAtRevision } from '../utils/jobCardAmendments';
import { JobCardAmendmentSummary, JobCardCorrectionHistoryView } from './fixedJobCardReports/JobCardAmendmentSummary';

interface FixedJobCardPrintViewProps {
  officeDetails?: OfficeReportPresentation;
  notes?: string;
  completionState?: 'pending_photos' | 'completed';
  onEditReportDetails?: () => void;
  onLinkMachine?: () => void;
  machineAssociation?: { customerName: string; effectiveMachineLabel: string; originalMachineLabel: string } | null;
  template: {
    name: string;
    templateKey?: string;
    layoutKey?: string;
    sections?: unknown[];
  };
  fieldValues: FieldValueEntry[];
  job?: Record<string, unknown>;
  machine?: Record<string, unknown>;
  originalReportInformation?: Record<string, unknown> | null;
  technicianReportInformation?: Record<string, unknown> | null;
  reportNumber?: string;
  submittedAt?: string | null;
  finishWorkDeviceTime?: string | null;
  finishWorkClockWarning?: boolean;
  workEvents?: JobCardWorkEvent[];
  timingSummary?: JobCardTimingSummary;
  isPreviewSample?: boolean;
  /** When false, shows that the technician submitted without GPS. */
  hasSubmissionLocation?: boolean;
  /** Submission to load photographs from (office view of a real submission). */
  submissionId?: string;
  /** Photograph progress for the submission; absent when it has no photographs. */
  photoReport?: JobCardPhotoReport;
  onClose: () => void;
}

/**
 * Admin print preview for filled job cards — structured tables matching the paper report layout.
 */
export function FixedJobCardPrintView({
  officeDetails,
  notes,
  completionState,
  onEditReportDetails,
  onLinkMachine,
  machineAssociation,
  template,
  fieldValues,
  job,
  machine,
  originalReportInformation,
  technicianReportInformation,
  reportNumber,
  submittedAt,
  finishWorkDeviceTime,
  finishWorkClockWarning,
  workEvents,
  timingSummary,
  isPreviewSample = false,
  hasSubmissionLocation,
  submissionId,
  photoReport,
  onClose,
}: FixedJobCardPrintViewProps) {
  const printRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const [exporting, setExporting] = useState(false);
  const [lightbox, setLightbox] = useState<{ url: string; caption: string } | null>(null);
  const [selectedRevision, setSelectedRevision] = useState<number | null>(null);
  const images = useJobCardPhotoImages(submissionId, photoReport);
  const photos: JobCardPhotoRenderData | undefined = photoReport?.hasManifest
    ? { report: photoReport, images, onOpen: setLightbox }
    : undefined;
  const photoLoad = photoLoadCounts(photoReport, images);
  const photosLoading = photoLoad.loading > 0;
  const exportBlocked = photosLoading || photoLoad.failed > 0 || completionState === 'pending_photos';
  const visibleSections = filterVisibleSections((template.sections || []) as never[]);
  const presentation = amendmentPresentationAtRevision(officeDetails, selectedRevision);
  const originalView = selectedRevision === 0;
  const displayMachine = originalView && submissionId ? (originalReportInformation ? { ...originalReportInformation, ...technicianReportInformation } : undefined) : machine;
  const displayJob = originalView && submissionId ? undefined : job;
  const fieldOverrides = { ...(presentation?.fieldOverrides || {}) };
  if (selectedRevision !== null && !originalView) for (const section of visibleSections) for (const field of section.fields || []) {
    const map: Record<string, string> = { mc_contact: 'contactPerson', gen_contact: 'contactPerson', gen_contact_number: 'contactNumber', gen_address: 'currentLocation', dry_address: 'currentLocation', dry_contact: 'contactPerson' };
    const key = field.type === 'machineField' ? field.machineFieldKey : map[field.id];
    if (key && Object.prototype.hasOwnProperty.call(presentation?.overrides || {}, key)) fieldOverrides[field.id] = presentation!.overrides[key as keyof typeof presentation.overrides] || '';
    if (['rsr_machine', 'blank_machine'].includes(field.id) && ('make' in (presentation?.overrides || {}) || 'model' in (presentation?.overrides || {}))) fieldOverrides[field.id] = [presentation?.overrides.make ?? displayMachine?.make, presentation?.overrides.model ?? displayMachine?.model].filter(Boolean).join(' ');
  }
  const resolver = createFixedJobCardFieldResolver(projectAmendmentAnswers(fieldValues, presentation), displayJob, displayMachine, reportNumber, fieldOverrides, presentation?.answerOverrides);
  const header = getJobCardReportHeader();
  const reportNotes = originalView ? notes : presentation?.notesOverride ?? notes;
  const reportFooter = submissionId && !isPreviewSample ? <>
    {reportNotes && <section className="jcr-block"><p className="whitespace-pre-wrap">Report notes: {reportNotes}</p></section>}
    {selectedRevision !== null && <p className="jcr-note">
      {originalView ? 'Office copy of the retained submission. This is not the original issued PDF.' : 'Office copy of a selected revision.'}
    </p>}
    {officeDetails && !originalReportInformation && <p className="jcr-note">Captured machine snapshot unavailable. Linked details may reflect current records.</p>}
    <JobCardAmendmentSummary details={presentation} originalView={originalView} />
    <JobCardWorkEvents events={workEvents} timingSummary={timingSummary} submittedAt={submittedAt} />
  </> : undefined;
  const layoutKey = template.layoutKey || (template.templateKey === 'mechanical_checklist' || template.templateKey === 'repair_status_report' || template.templateKey === 'generator_b_service' || template.templateKey === 'dryer_sla' ? template.templateKey : 'generic');

  /**
   * Downloads the on-screen filled report as PDF (WYSIWYG capture).
   */
  const handleDownloadPdf = async () => {
    if (exportBlocked) return;
    const reportEl = printRef.current?.querySelector('.job-card-report') as HTMLElement | null;
    const target = reportEl;
    if (!target) { alert('Report unavailable. Reopen the report before exporting.'); return; }

    scrollContainerRef.current?.scrollTo({ top: 0, left: 0 });
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

    setExporting(true);
    try {
      const safeName = template.name.replace(/\s+/g, '_');
      await downloadOptimizedOfficePdf(
        target,
        `${safeName}_${reportNumber || 'filled'}_${submissionId || 'sample'}_${selectedRevision !== null ? (originalView ? 'Office_Original' : `Office_Revision_${selectedRevision}`) : 'Customer_Copy'}.pdf`
      );
    } catch (err) {
      console.error('PDF export failed:', err);
      alert('Could not generate PDF. Please try Print instead.');
    } finally {
      setExporting(false);
    }
  };

  /**
   * Opens the browser print dialog for the filled report.
   */
  const handlePrint = () => {
    // Authenticated photographs are fetched with a token, so wait until they have all loaded
    // (or visibly failed) rather than printing empty frames.
    if (exportBlocked) return;
    window.print();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 flex flex-col job-card-print-root">
      <div data-office-only="" className="bg-white border-b px-4 py-3 flex items-center justify-between print:hidden">
        <style>{`@media print {
          body:has(.job-card-print-root) *:not(:has(.job-card-print-root)):not(.job-card-print-root, .job-card-print-root *),
          .job-card-print-root [data-office-only] { display: none !important; }
          body:has(.job-card-print-root) .job-card-print-root .job-card-report,
          body:has(.job-card-print-root) .job-card-print-root .job-card-report * { visibility: visible; }
        }`}</style>
        <div>
          <h2 className="font-semibold text-gray-900">{template.name} — Filled Report</h2>
          {isPreviewSample && (
            <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded px-2 py-1 mt-1 inline-block">
              Sample data — preview only, not a real submission
            </p>
          )}
          {hasSubmissionLocation === false && (
            <p className="text-xs text-amber-900 bg-amber-50 border border-amber-300 rounded px-2 py-1 mt-1 inline-block">
              Location not enabled by technician — GPS was declined, blocked, or unavailable on their device
            </p>
          )}
          {photosLoading && (
            <p className="text-xs text-blue-900 bg-blue-50 border border-blue-200 rounded px-2 py-1 mt-1 ml-1 inline-block">
              Loading photographs ({photoLoad.total - photoLoad.loading} of {photoLoad.total}) - printing is available once they have loaded
            </p>
          )}
          {hasSubmissionLocation === true && (
            <p className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded px-2 py-1 mt-1 inline-block">
              Technician enabled location — GPS was attached to this submission
            </p>
          )}
          {timingSummary?.mode === 'automatic' && (
            <p className="text-xs text-sky-900 bg-sky-50 border border-sky-200 rounded px-2 py-1 mt-1 ml-1 inline-block">
              Automatic work timing recorded{timingSummary.recordedElapsed.status === 'available' ? ` · Recorded elapsed: ${timingSummary.recordedElapsed.label}` : ''}
            </p>
          )}
          {timingSummary?.clockWarnings?.length ? (
            <p className="text-xs text-amber-900 bg-amber-50 border border-amber-300 rounded px-2 py-1 mt-1 ml-1 inline-block">
              Clock discrepancy detected — original timestamps preserved
            </p>
          ) : null}
        </div>
        <div className="flex items-center gap-2">
          {submissionId && officeDetails && <label>Report view<select disabled={exporting} aria-label="Report view" value={selectedRevision === null ? 'current' : String(selectedRevision)} onChange={e => setSelectedRevision(e.target.value === 'current' ? null : Number(e.target.value))}><option value="current">Customer copy{officeDetails.revision ? ` — revision ${officeDetails.revision}` : ''}</option><option value="0">Original submitted evidence (new rendering)</option>{officeDetails.history?.map(entry => <option key={entry.revision} value={entry.revision}>Amendment revision {entry.revision}</option>)}</select></label>}
          {exportBlocked && <p role="status">Export unavailable: required photographs are pending, loading or could not be loaded.</p>}
          {onEditReportDetails && <button type="button" onClick={onEditReportDetails} className="border rounded px-3 py-1.5 text-sm">Edit Report Details</button>}
          {onLinkMachine && <button type="button" onClick={onLinkMachine} className="border rounded px-3 py-1.5 text-sm">Link to Machine</button>}
          <button
            type="button"
            onClick={handlePrint}
            disabled={exportBlocked}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded border border-gray-300 text-sm hover:bg-gray-50 disabled:opacity-60"
          >
            <Printer className="w-4 h-4" /> Print
          </button>
          <button
            type="button"
            onClick={handleDownloadPdf}
            disabled={exporting || exportBlocked}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded bg-amber-500 text-gray-900 text-sm font-medium hover:bg-amber-600 disabled:opacity-60"
          >
            {exporting ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Download className="w-4 h-4" />
            )}
            Download PDF
          </button>
          <button type="button" onClick={onClose} className="p-1 rounded hover:bg-gray-100">
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      <div
        ref={scrollContainerRef}
        className="flex-1 overflow-auto p-4 print:p-0 print:overflow-visible bg-gray-200 print:bg-white"
      >
        <div data-office-only="">
          {officeDetails?.history?.length ? (
            <details className="mb-4 rounded-lg border border-slate-300 bg-white p-4 text-sm">
              <summary className="cursor-pointer font-semibold">Office correction history (excluded from print and PDF)</summary>
              <JobCardCorrectionHistoryView history={officeDetails.history} />
            </details>
          ) : null}
          {machineAssociation && (
            <section className="mb-4 rounded-lg border border-slate-300 bg-white p-4 text-sm">
              <h3 className="font-semibold">Office machine association</h3>
              <p>Customer: {machineAssociation.customerName}</p>
              <p>Effective machine: {machineAssociation.effectiveMachineLabel}</p>
              <p className="text-xs text-slate-600">Original submitted machine: {machineAssociation.originalMachineLabel}. The report snapshot below is unchanged.</p>
            </section>
          )}
          {technicianReportInformation && (
            <section className="mb-4 rounded-lg border border-slate-300 bg-white p-4 text-sm">
              <h3 className="font-semibold">Report-specific machine details</h3>
              <p>The report below uses the technician’s corrected details where they were supplied.</p>
              <p className="text-xs text-slate-600">Original submission: {[originalReportInformation?.make, originalReportInformation?.model, originalReportInformation?.serialNumber].filter(Boolean).join(" ") || "Not captured"}{originalReportInformation?.machineHours === 0 ? " · 0 hours" : typeof originalReportInformation?.machineHours === "number" ? ` · ${originalReportInformation.machineHours} hours` : ""}.</p>
            </section>
          )}
        </div>
        <div ref={printRef} className="mx-auto print:mx-0">
          {layoutKey === 'mechanical_checklist' ? (
            <MechanicalChecklistReportDocument
              reportFooter={reportFooter}
              submittedAt={submittedAt}
              finishWorkDeviceTime={finishWorkDeviceTime}
              finishWorkClockWarning={finishWorkClockWarning}
              timingSummary={timingSummary}
              sections={visibleSections as never[]}
              resolver={resolver}
              header={header}
              reportNumber={reportNumber}
              photos={photos}
            />
          ) : layoutKey === 'repair_status_report' ? (
            <RepairStatusReportDocument
              reportFooter={reportFooter}
              submittedAt={submittedAt}
              finishWorkDeviceTime={finishWorkDeviceTime}
              finishWorkClockWarning={finishWorkClockWarning}
              timingSummary={timingSummary}
              sections={visibleSections as never[]}
              resolver={resolver}
              header={header}
              reportNumber={reportNumber}
              photos={photos}
            />
          ) : (
            <GenericSectionReportDocument
              reportFooter={reportFooter}
              submittedAt={submittedAt}
              finishWorkDeviceTime={finishWorkDeviceTime}
              finishWorkClockWarning={finishWorkClockWarning}
              timingSummary={timingSummary}
              templateName={template.name}
              sections={visibleSections as never[]}
              resolver={resolver}
              header={header}
              reportNumber={reportNumber}
              photos={photos}
            />
          )}
        </div>
      </div>
      {lightbox && (
        <JobCardPhotoLightbox url={lightbox.url} caption={lightbox.caption} onClose={() => setLightbox(null)} />
      )}
    </div>
  );
}
