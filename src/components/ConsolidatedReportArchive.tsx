import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Archive, ArrowDown, ArrowUp, ArrowUpDown, RefreshCw, RotateCcw, X } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import {
  getDeliveryNote,
  listConsolidatedArchivedReports,
  openDeliveryNotePrint,
  openInspectionPrint,
  restoreDeliveryNote,
  restoreInspection,
  restoreJobCardSubmission,
  retryInspectionAttachment,
  type ArchiveReportType,
  type ArchiveSortField,
  type ConsolidatedArchiveFilterOptions,
  type ConsolidatedArchiveRow,
  type DeliveryNoteListItem,
  type InspectionListItem,
} from '../lib/api';
import { type NoteDocumentType } from '../lib/noteDocuments';
import { photoCountText } from '../utils/jobCardPhotos';
import { EditReportDetails } from './EditReportDetails';
import { InspectionAssociationCorrection } from './InspectionAssociationCorrection';

const PAGE_SIZES = [25, 50, 100] as const;

const REPORT_TYPE_OPTIONS: Array<{ value: 'all' | ArchiveReportType; label: string }> = [
  { value: 'all', label: 'All reports' },
  { value: 'inspection', label: 'Inspections' },
  { value: 'delivery', label: 'Delivery Notes' },
  { value: 'collection', label: 'Collection Notes' },
  { value: 'return', label: 'Return Notes' },
  { value: 'jobcard', label: 'Job Card Submissions' },
];

const REPORT_TYPE_BADGE: Record<ArchiveReportType, string> = {
  inspection: 'bg-sky-100 text-sky-900 border-sky-200',
  delivery: 'bg-indigo-100 text-indigo-900 border-indigo-200',
  collection: 'bg-teal-100 text-teal-900 border-teal-200',
  return: 'bg-purple-100 text-purple-900 border-purple-200',
  jobcard: 'bg-amber-100 text-amber-900 border-amber-200',
};

const VALID_SORT_FIELDS: ReadonlySet<ArchiveSortField> = new Set([
  'reportDate',
  'archivedAt',
  'reportType',
  'referenceNumber',
  'jobNumber',
  'jobStatus',
  'customerName',
  'serialNumber',
  'reporterName',
  'archivedByName',
]);

const VALID_TYPES: ReadonlySet<string> = new Set(['all', 'inspection', 'delivery', 'collection', 'return', 'jobcard']);

function formatSastDateTime(value?: string | null): string {
  if (!value) return '—';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return '—';
  return parsed.toLocaleString('en-ZA', { timeZone: 'Africa/Johannesburg' });
}

function inspectionLinkStatusLabel(row: ConsolidatedArchiveRow): string {
  const assoc = row.meta.associationCorrection;
  if (assoc) return assoc.machineUnlinked ? 'Machine needed' : 'Customer and machine linked';
  if (!row.meta.customerId && !row.meta.machineId) return 'Customer and machine needed';
  if (!row.meta.customerId) return 'Customer needed';
  return row.meta.machineId ? 'Customer and machine linked' : 'Machine needed';
}

function toInspectionListItem(row: ConsolidatedArchiveRow): InspectionListItem {
  return {
    _id: row.id,
    referenceNumber: row.referenceNumber || undefined,
    siteLabel: row.meta.siteLabel || row.customerName || '',
    serverReceivedAt: row.reportDate || '',
    status: 'submitted',
    customer: row.meta.customerId ? { name: row.customerName } : undefined,
    machine: row.meta.machineId ? { _id: row.meta.machineId } : null,
    machineNotListed: row.meta.machineNotListed,
    machineSnapshot: row.meta.machineSnapshot || undefined,
    followUpJob: row.meta.followUpJobId ? { _id: row.meta.followUpJobId, jobNumber: row.meta.followUpJobNumber || undefined } : undefined,
    reviewState: row.meta.reviewState || undefined,
    photosPending: row.meta.photosPending,
    expectedPhotoCount: row.meta.expectedPhotoCount,
    photoCount: row.meta.photoCount,
    attachmentPending: row.meta.attachmentPending,
    officeArchivedAt: row.archivedAt,
    associationCorrection: row.meta.associationCorrection || null,
  };
}

function ArchivedInstructionDialog({ note, onClose }: { note: DeliveryNoteListItem; onClose: () => void }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="archived-instruction-title" className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-6">
      <div className="relative max-h-[85vh] w-full max-w-4xl overflow-y-auto rounded-xl bg-white p-6 shadow-xl">
        <button type="button" aria-label="Close" onClick={onClose} className="absolute right-4 top-4 rounded-lg p-2 text-slate-800 hover:bg-slate-100">
          <X className="h-5 w-5" />
        </button>
        <h2 id="archived-instruction-title" className="pr-12 text-xl font-bold">{note.referenceNumber} — Assigned instruction</h2>
        <p className="mt-3 text-sm">{note.customerName} — {note.jobNumber || 'No linked job'}</p>
        {note.customerAddress ? <p className="text-sm text-slate-600">{note.customerAddress}</p> : null}
        <p className="my-3 whitespace-pre-wrap text-sm">{note.instruction?.instructions || note.comments || 'No office instructions'}</p>
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b text-left">
              <th className="py-2">Description</th>
              <th>Part number</th>
              <th>Expected</th>
              <th>Unit</th>
            </tr>
          </thead>
          <tbody>
            {(note.instruction?.items || note.items || []).map((p, idx) => (
              <tr key={p.itemId || idx} className="border-t">
                <td className="py-2">{p.description}</td>
                <td>{p.partNumber || '—'}</td>
                <td>{p.expectedQuantity ?? p.quantity ?? '—'}</td>
                <td>{p.unit || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="mt-6 flex justify-end">
          <button type="button" onClick={onClose} className="rounded-lg bg-[#0969a9] px-4 py-2 font-bold text-white">Close</button>
        </div>
      </div>
    </div>
  );
}

interface ConsolidatedReportArchiveProps {
  onOpenJobCard: (submissionId: string) => void;
  reloadSignal?: number;
}

export function ConsolidatedReportArchive({ onOpenJobCard, reloadSignal = 0 }: ConsolidatedReportArchiveProps) {
  const { isAdmin, isSuperAdmin, hasPermission } = useAuth();
  const canRetryAttachment = isSuperAdmin || hasPermission('jobs.create');
  const [searchParams, setSearchParams] = useSearchParams();

  // Read authoritative state from URL search params so returning from any report preserves filters, sort, and page.
  const reportType = (VALID_TYPES.has(searchParams.get('archType') || '') ? searchParams.get('archType') : 'all') as 'all' | ArchiveReportType;
  const numberParam = searchParams.get('archNum') || '';
  const customerParam = searchParams.get('archCust') || '';
  const reporterParam = searchParams.get('archRep') || '';
  const serialParam = searchParams.get('archSer') || '';
  const fromParam = searchParams.get('archFrom') || '';
  const toParam = searchParams.get('archTo') || '';
  const jobStatusParam = searchParams.get('archStatus') || '';
  const archivedByParam = searchParams.get('archBy') || '';
  const linkedParam = (['yes', 'no'].includes(searchParams.get('archLinked') || '') ? searchParams.get('archLinked') : '') as '' | 'yes' | 'no';
  const requiresLinkingParam = searchParams.get('archReqLink') === 'true';
  const reviewRequiredParam = searchParams.get('archRevReq') === 'true';
  const outcomeParam = (['full', 'partial'].includes(searchParams.get('archOutcome') || '') ? searchParams.get('archOutcome') : '') as '' | 'full' | 'partial';

  const rawSort = searchParams.get('archSort') as ArchiveSortField | null;
  const sortBy: ArchiveSortField = rawSort && VALID_SORT_FIELDS.has(rawSort) ? rawSort : 'reportDate';
  const sortOrder: 'asc' | 'desc' = searchParams.get('archDir') === 'asc' ? 'asc' : 'desc';

  const rawLimit = parseInt(searchParams.get('archLimit') || '25', 10);
  const limit: 25 | 50 | 100 = rawLimit === 50 ? 50 : rawLimit === 100 ? 100 : 25;
  const rawPage = parseInt(searchParams.get('archPage') || '1', 10);
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? rawPage : 1;

  // Local text inputs with gentle 250ms debounce synced to URL params
  const [numberInput, setNumberInput] = useState(numberParam);
  const [customerInput, setCustomerInput] = useState(customerParam);
  const [serialInput, setSerialInput] = useState(serialParam);

  useEffect(() => { setNumberInput(numberParam); }, [numberParam]);
  useEffect(() => { setCustomerInput(customerParam); }, [customerParam]);
  useEffect(() => { setSerialInput(serialParam); }, [serialParam]);

  const updateParams = useCallback(
    (patch: Record<string, string | null>, resetPage = true) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.set('tab', 'archived');
          for (const [key, value] of Object.entries(patch)) {
            if (value === null || value === '' || value === 'all' || value === 'false') {
              next.delete(key);
            } else {
              next.set(key, value);
            }
          }
          if (resetPage) next.delete('archPage');
          return next;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  const updateParamsRef = useRef(updateParams);
  updateParamsRef.current = updateParams;

  // Debounce text filter inputs into URL params
  useEffect(() => {
    if (numberInput === numberParam && customerInput === customerParam && serialInput === serialParam) return;
    const timer = window.setTimeout(() => {
      updateParamsRef.current(
        {
          archNum: numberInput.trim() || null,
          archCust: customerInput.trim() || null,
          archSer: serialInput.trim() || null,
        },
        true,
      );
    }, 250);
    return () => window.clearTimeout(timer);
  }, [numberInput, customerInput, serialInput, numberParam, customerParam, serialParam]);

  const [rows, setRows] = useState<ConsolidatedArchiveRow[]>([]);
  const [total, setTotal] = useState(0);
  const [pages, setPages] = useState(1);
  const [typeCounts, setTypeCounts] = useState<Record<ArchiveReportType, number>>({
    inspection: 0,
    delivery: 0,
    collection: 0,
    return: 0,
    jobcard: 0,
  });
  const [filterOptions, setFilterOptions] = useState<ConsolidatedArchiveFilterOptions>({
    jobStatuses: [],
    archivedByUsers: [],
    reporters: [],
  });
  const filtersLoadedRef = useRef(false);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [statusMessage, setStatusMessage] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [localReload, setLocalReload] = useState(0);

  // Modals for preserved report-specific actions
  const [detailsTarget, setDetailsTarget] = useState<{ kind: 'inspection' | 'job-card'; id: string } | null>(null);
  const [associationTarget, setAssociationTarget] = useState<InspectionListItem | null>(null);
  const [instructionNote, setInstructionNote] = useState<DeliveryNoteListItem | null>(null);

  const triggerReload = useCallback((refreshFilters = false) => {
    if (refreshFilters) filtersLoadedRef.current = false;
    setLocalReload((n) => n + 1);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const needFilters = !filtersLoadedRef.current;
    setLoading(true);
    setError('');

    void listConsolidatedArchivedReports(
      {
        reportType,
        number: numberParam || undefined,
        customer: customerParam || undefined,
        reporter: reporterParam || undefined,
        serial: serialParam || undefined,
        from: fromParam || undefined,
        to: toParam || undefined,
        jobStatus: jobStatusParam || undefined,
        archivedBy: archivedByParam || undefined,
        linked: linkedParam || undefined,
        requiresLinking: requiresLinkingParam || undefined,
        reviewRequired: reviewRequiredParam || undefined,
        outcome: outcomeParam || undefined,
        sortBy,
        sortOrder,
        page,
        limit,
        includeFilters: needFilters,
      },
      controller.signal,
    )
      .then((res) => {
        if (controller.signal.aborted) return;
        const lastPage = Math.max(1, res.pagination?.pages ?? 1);
        if (page > lastPage) {
          updateParamsRef.current({ archPage: lastPage > 1 ? String(lastPage) : null }, false);
          return;
        }
        setRows(res.rows || []);
        setTotal(res.pagination?.total ?? 0);
        setPages(lastPage);
        if (res.typeCounts) setTypeCounts(res.typeCounts);
        if (res.filterOptions) {
          setFilterOptions(res.filterOptions);
          filtersLoadedRef.current = true;
        }
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        if (err instanceof Error && err.name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'Archived reports could not be loaded');
        setRows([]);
        setTotal(0);
        setPages(1);
        setLoading(false);
      });

    return () => controller.abort();
  }, [
    reportType,
    numberParam,
    customerParam,
    reporterParam,
    serialParam,
    fromParam,
    toParam,
    jobStatusParam,
    archivedByParam,
    linkedParam,
    requiresLinkingParam,
    reviewRequiredParam,
    outcomeParam,
    sortBy,
    sortOrder,
    page,
    limit,
    localReload,
    reloadSignal,
  ]);

  const hasActiveFilters = useMemo(
    () =>
      reportType !== 'all' ||
      Boolean(numberInput || customerInput || reporterParam || serialInput || fromParam || toParam || jobStatusParam || archivedByParam || linkedParam || requiresLinkingParam || reviewRequiredParam || outcomeParam),
    [
      reportType,
      numberInput,
      customerInput,
      reporterParam,
      serialInput,
      fromParam,
      toParam,
      jobStatusParam,
      archivedByParam,
      linkedParam,
      requiresLinkingParam,
      reviewRequiredParam,
      outcomeParam,
    ],
  );

  const clearAllFilters = () => {
    setNumberInput('');
    setCustomerInput('');
    setSerialInput('');
    setStatusMessage('');
    updateParams(
      {
        archType: null,
        archNum: null,
        archCust: null,
        archRep: null,
        archSer: null,
        archFrom: null,
        archTo: null,
        archStatus: null,
        archBy: null,
        archLinked: null,
        archReqLink: null,
        archRevReq: null,
        archOutcome: null,
      },
      true,
    );
  };

  const toggleSort = (field: ArchiveSortField) => {
    if (sortBy === field) {
      updateParams({ archSort: field, archDir: sortOrder === 'asc' ? 'desc' : 'asc' }, true);
    } else {
      const defaultDir: 'asc' | 'desc' = field === 'reportDate' || field === 'archivedAt' ? 'desc' : 'asc';
      updateParams({ archSort: field, archDir: defaultDir }, true);
    }
  };

  const handleRestore = async (row: ConsolidatedArchiveRow) => {
    if (busyId) return;
    setBusyId(row.id);
    setStatusMessage('');
    setError('');
    try {
      if (row.reportType === 'inspection') {
        await restoreInspection(row.id);
      } else if (row.reportType === 'jobcard') {
        await restoreJobCardSubmission(row.id);
      } else {
        const docType = (row.meta.documentType || row.reportType) as NoteDocumentType;
        await restoreDeliveryNote(row.id, docType);
      }
      setStatusMessage(`Restored ${row.reportTypeLabel} ${row.referenceNumber || row.jobNumber || row.id}.`);
      triggerReload(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : `The ${row.reportTypeLabel.toLowerCase()} could not be restored`);
    } finally {
      setBusyId(null);
    }
  };

  const handleOpenPrint = async (row: ConsolidatedArchiveRow) => {
    setError('');
    setStatusMessage('');
    try {
      if (row.reportType === 'inspection') {
        await openInspectionPrint(row.id);
      } else if (row.reportType === 'jobcard') {
        onOpenJobCard(row.id);
      } else {
        const docType = (row.meta.documentType || row.reportType) as NoteDocumentType;
        await openDeliveryNotePrint(row.id, docType);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The report could not be opened');
    }
  };

  const handleViewInstruction = async (row: ConsolidatedArchiveRow) => {
    if (busyId) return;
    setBusyId(row.id);
    setError('');
    try {
      const docType = (row.meta.documentType || row.reportType) as NoteDocumentType;
      const result = await getDeliveryNote(row.id, docType);
      setInstructionNote(result.deliveryNote);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The assigned instruction could not be loaded');
    } finally {
      setBusyId(null);
    }
  };

  const handleRetryAttachment = async (row: ConsolidatedArchiveRow) => {
    if (busyId) return;
    setBusyId(row.id);
    setError('');
    try {
      await retryInspectionAttachment(row.id);
      setStatusMessage(`Retried attachment for ${row.referenceNumber || 'inspection'}.`);
      triggerReload(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Attachment retry failed');
    } finally {
      setBusyId(null);
    }
  };

  const renderSortButton = (field: ArchiveSortField, label: string) => {
    const active = sortBy === field;
    const Icon = !active ? ArrowUpDown : sortOrder === 'asc' ? ArrowUp : ArrowDown;
    return (
      <button
        type="button"
        onClick={() => toggleSort(field)}
        className={`inline-flex items-center gap-1 font-semibold whitespace-nowrap hover:text-[#0969a9] ${active ? 'text-[#0969a9]' : 'text-slate-700'}`}
      >
        <span>{label}</span>
        <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      </button>
    );
  };

  const ariaSort = (field: ArchiveSortField): 'ascending' | 'descending' | 'none' =>
    sortBy !== field ? 'none' : sortOrder === 'asc' ? 'ascending' : 'descending';

  const startRow = total === 0 ? 0 : (page - 1) * limit + 1;
  const endRow = Math.min(total, page * limit);
  const showInspectionSpecialFilters = reportType === 'all' || reportType === 'inspection';
  const showNoteSpecialFilters = reportType === 'all' || reportType === 'delivery' || reportType === 'collection' || reportType === 'return';

  const paginationBar = (position: 'top' | 'bottom') => (
    <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
      <div className="flex flex-wrap items-center gap-3 text-slate-600">
        <span aria-live="polite" className="font-medium text-slate-800">
          {total === 0
            ? '0 matching records'
            : `Showing ${startRow}–${endRow} of ${total} matching records · Page ${page} of ${pages}`}
        </span>
        {position === 'top' && total > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            {(['inspection', 'delivery', 'collection', 'return', 'jobcard'] as ArchiveReportType[])
              .filter((t) => typeCounts[t] > 0)
              .map((t) => (
                <span key={t} className={`rounded-full border px-2 py-0.5 font-medium ${REPORT_TYPE_BADGE[t]}`}>
                  {t === 'inspection' ? 'Inspections' : t === 'delivery' ? 'Delivery' : t === 'collection' ? 'Collection' : t === 'return' ? 'Return' : 'Job Cards'}: {typeCounts[t]}
                </span>
              ))}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600">
          <span>Rows per page</span>
          <select
            aria-label={`Rows per page (${position})`}
            value={limit}
            onChange={(e) => updateParams({ archLimit: e.target.value }, true)}
            className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-800"
          >
            {PAGE_SIZES.map((size) => (
              <option key={size} value={size}>{size}</option>
            ))}
          </select>
        </label>

        <nav aria-label={`Archive pagination (${position})`} className="inline-flex items-center gap-1.5">
          <button
            type="button"
            disabled={loading || page <= 1}
            onClick={() => updateParams({ archPage: null }, false)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-semibold text-[#0969a9] hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
          >
            First
          </button>
          <button
            type="button"
            disabled={loading || page <= 1}
            onClick={() => updateParams({ archPage: page - 1 > 1 ? String(page - 1) : null }, false)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-semibold text-[#0969a9] hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
          >
            Previous
          </button>
          <span className="px-2 text-xs font-semibold text-slate-700">
            Page {page} of {pages}
          </span>
          <button
            type="button"
            disabled={loading || page >= pages}
            onClick={() => updateParams({ archPage: String(page + 1) }, false)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-semibold text-[#0969a9] hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
          >
            Next
          </button>
          <button
            type="button"
            disabled={loading || page >= pages}
            onClick={() => updateParams({ archPage: String(pages) }, false)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-semibold text-[#0969a9] hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
          >
            Last
          </button>
        </nav>
      </div>
    </div>
  );

  return (
    <section aria-label="Consolidated Report Archive" className="rounded-[8px] bg-white p-4 shadow-lg sm:p-6">
      {/* Header */}
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2.5 text-2xl font-bold text-[#383838]">
            <Archive className="h-6 w-6 text-[#0969a9]" />
            Consolidated Report Archive
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Unified searchable, sortable archive across Inspections, Delivery Notes, Collection Notes, Return Notes and Job Card Submissions. Original records, signatures, photos and linked jobs remain intact.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={clearAllFilters}
            disabled={!hasActiveFilters}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45"
          >
            <RotateCcw className="h-4 w-4" />
            Clear all filters
          </button>
          <button
            type="button"
            onClick={() => triggerReload(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* Filters Grid */}
      <div className="mb-4 rounded-lg border border-slate-200 bg-slate-50 p-3 sm:p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-5">
          <label className="block text-xs font-semibold text-slate-700">
            Report type
            <select
              aria-label="Report type"
              value={reportType}
              onChange={(e) => {
                const nextType = e.target.value;
                const patch: Record<string, string | null> = { archType: nextType === 'all' ? null : nextType };
                if (nextType !== 'all' && nextType !== 'inspection') {
                  patch.archLinked = null;
                  patch.archReqLink = null;
                  patch.archRevReq = null;
                }
                if (nextType === 'inspection' || nextType === 'jobcard') {
                  patch.archOutcome = null;
                }
                updateParams(patch, true);
              }}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm font-normal text-slate-900"
            >
              {REPORT_TYPE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </select>
          </label>

          <label className="block text-xs font-semibold text-slate-700">
            Report / doc / job #
            <input
              type="text"
              aria-label="Report, document or job number"
              value={numberInput}
              onChange={(e) => setNumberInput(e.target.value)}
              placeholder="e.g. INS0001, DN0001, RSR, J16"
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm font-normal text-slate-900"
            />
          </label>

          <label className="block text-xs font-semibold text-slate-700">
            Customer / site
            <input
              type="text"
              aria-label="Customer or site"
              value={customerInput}
              onChange={(e) => setCustomerInput(e.target.value)}
              placeholder="Search customer or site"
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm font-normal text-slate-900"
            />
          </label>

          <label className="block text-xs font-semibold text-slate-700">
            Reporter / technician
            <select
              aria-label="Reporter or technician"
              value={reporterParam}
              onChange={(e) => updateParams({ archRep: e.target.value || null }, true)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm font-normal text-slate-900"
            >
              <option value="">All reporters / technicians</option>
              {filterOptions.reporters.map((r) => (
                <option key={r.id} value={r.id}>{r.name}</option>
              ))}
            </select>
          </label>

          <label className="block text-xs font-semibold text-slate-700">
            Machine serial / asset #
            <input
              type="text"
              aria-label="Machine serial or asset number"
              value={serialInput}
              onChange={(e) => setSerialInput(e.target.value)}
              placeholder="Serial or asset number"
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm font-normal text-slate-900"
            />
          </label>

          <label className="block text-xs font-semibold text-slate-700">
            Date from
            <input
              type="date"
              aria-label="Date from"
              value={fromParam}
              onChange={(e) => updateParams({ archFrom: e.target.value || null }, true)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm font-normal text-slate-900"
            />
          </label>

          <label className="block text-xs font-semibold text-slate-700">
            Date to
            <input
              type="date"
              aria-label="Date to"
              value={toParam}
              onChange={(e) => updateParams({ archTo: e.target.value || null }, true)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm font-normal text-slate-900"
            />
          </label>

          <label className="block text-xs font-semibold text-slate-700">
            Job status
            <select
              aria-label="Job status"
              value={jobStatusParam}
              onChange={(e) => updateParams({ archStatus: e.target.value || null }, true)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm font-normal text-slate-900"
            >
              <option value="">All job statuses</option>
              {filterOptions.jobStatuses.map((st) => (
                <option key={st.id} value={st.id}>{st.name}</option>
              ))}
            </select>
          </label>

          <label className="block text-xs font-semibold text-slate-700">
            Archived by
            <select
              aria-label="Archived by"
              value={archivedByParam}
              onChange={(e) => updateParams({ archBy: e.target.value || null }, true)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm font-normal text-slate-900"
            >
              <option value="">All archiving users</option>
              {filterOptions.archivedByUsers.map((u) => (
                <option key={u.id} value={u.id}>{u.name}</option>
              ))}
            </select>
          </label>
        </div>

        {/* Preserved specialised filters */}
        {(showInspectionSpecialFilters || showNoteSpecialFilters) && (
          <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-slate-200 pt-3 text-xs text-slate-700">
            {showInspectionSpecialFilters && (
              <>
                <label className="inline-flex items-center gap-1.5 font-semibold">
                  <span>Inspection job link:</span>
                  <select
                    aria-label="Inspection follow-up job link"
                    value={linkedParam}
                    onChange={(e) => updateParams({ archLinked: e.target.value || null }, true)}
                    className="rounded border border-slate-300 bg-white px-2 py-1 text-xs font-normal text-slate-900"
                  >
                    <option value="">All</option>
                    <option value="yes">Linked to a job</option>
                    <option value="no">No linked job</option>
                  </select>
                </label>
                <label className="inline-flex items-center gap-1.5 font-semibold">
                  <input
                    type="checkbox"
                    checked={requiresLinkingParam}
                    onChange={(e) => updateParams({ archReqLink: e.target.checked ? 'true' : null }, true)}
                  />
                  <span>Requires linking</span>
                </label>
                <label className="inline-flex items-center gap-1.5 font-semibold">
                  <input
                    type="checkbox"
                    checked={reviewRequiredParam}
                    onChange={(e) => updateParams({ archRevReq: e.target.checked ? 'true' : null }, true)}
                  />
                  <span>Office review required</span>
                </label>
              </>
            )}
            {showNoteSpecialFilters && (
              <label className="inline-flex items-center gap-1.5 font-semibold">
                <span>Note outcome:</span>
                <select
                  aria-label="Note outcome"
                  value={outcomeParam}
                  onChange={(e) => updateParams({ archOutcome: e.target.value || null }, true)}
                  className="rounded border border-slate-300 bg-white px-2 py-1 text-xs font-normal text-slate-900"
                >
                  <option value="">All outcomes</option>
                  <option value="full">Full</option>
                  <option value="partial">Partial</option>
                </select>
              </label>
            )}
          </div>
        )}
      </div>

      {/* Feedback */}
      {statusMessage ? (
        <div role="status" className="mb-3 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-sm text-[#075a8f]">
          {statusMessage}
        </div>
      ) : null}
      {error ? (
        <div role="alert" className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
          {error}
        </div>
      ) : null}

      {/* Top Pagination Summary */}
      <div className="mb-3">{paginationBar('top')}</div>

      {/* Unified Consolidated Archive Table */}
      <div className="overflow-x-auto rounded-lg border border-slate-200">
        <table className="w-full min-w-[1040px] text-left text-xs sm:text-[13px]">
          <thead className="sticky top-0 z-10 bg-slate-100 text-slate-700">
            <tr className="border-b border-slate-200 [&>th]:px-2 [&>th]:py-2.5">
              <th scope="col" aria-sort={ariaSort('reportType')}>{renderSortButton('reportType', 'Type')}</th>
              <th scope="col" aria-sort={ariaSort('referenceNumber')}>{renderSortButton('referenceNumber', 'Report / Doc #')}</th>
              <th scope="col" aria-sort={ariaSort('jobNumber')}>{renderSortButton('jobNumber', 'Job #')}</th>
              <th scope="col" aria-sort={ariaSort('jobStatus')}>{renderSortButton('jobStatus', 'Job Status')}</th>
              <th scope="col" aria-sort={ariaSort('customerName')}>{renderSortButton('customerName', 'Customer / Site')}</th>
              <th scope="col" aria-sort={ariaSort('serialNumber')}>{renderSortButton('serialNumber', 'Machine / Serial')}</th>
              <th scope="col" aria-sort={ariaSort('reporterName')}>{renderSortButton('reporterName', 'Reporter / Tech')}</th>
              <th scope="col" aria-sort={ariaSort('reportDate')}>{renderSortButton('reportDate', 'Report Date')}</th>
              <th scope="col" aria-sort={ariaSort('archivedByName')}>{renderSortButton('archivedByName', 'Archived By')}</th>
              <th scope="col" aria-sort={ariaSort('archivedAt')}>{renderSortButton('archivedAt', 'Archived Date')}</th>
              <th scope="col" className="font-semibold text-slate-700">Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={11} className="px-4 py-12 text-center text-slate-600">
                  <div className="mx-auto mb-3 h-8 w-8 animate-spin rounded-full border-b-2 border-[#0969a9]" />
                  Loading consolidated archive…
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={11} className="px-4 py-12 text-center text-slate-500">
                  <p className="font-semibold text-slate-700">No archived reports match the current filters.</p>
                  {hasActiveFilters && (
                    <button type="button" onClick={clearAllFilters} className="mt-2 text-sm font-semibold text-[#0969a9] hover:underline">
                      Clear all filters
                    </button>
                  )}
                </td>
              </tr>
            ) : (
              rows.map((row) => {
                const isNote = row.reportType === 'delivery' || row.reportType === 'collection' || row.reportType === 'return';
                const inspPhotosPending =
                  row.reportType === 'inspection' &&
                  (Boolean(row.meta.photosPending) || ((row.meta.expectedPhotoCount || 0) > 0 && (row.meta.photoCount || 0) < (row.meta.expectedPhotoCount || 0)));

                return (
                  <tr key={`${row.reportType}-${row.id}`} className="border-t border-slate-200 align-top odd:bg-white even:bg-[#f8fbfe] hover:bg-[#e8f4fc]">
                    {/* Type */}
                    <td className="px-2 py-2.5 whitespace-nowrap">
                      <span className={`inline-block rounded-full border px-2 py-0.5 text-[11px] font-semibold ${REPORT_TYPE_BADGE[row.reportType]}`}>
                        {row.reportTypeLabel}
                      </span>
                    </td>

                    {/* Report / Doc # */}
                    <td className="px-2 py-2.5">
                      <div className="font-semibold text-slate-900 whitespace-nowrap">
                        {row.referenceNumber || (row.reportType === 'jobcard' ? 'Job Card' : '—')}
                      </div>
                      {row.templateName ? <div className="text-xs text-slate-500">{row.templateName}</div> : null}
                      {row.orderReference ? <div className="text-xs text-slate-500">Ref: {row.orderReference}</div> : null}
                      {row.reportType === 'inspection' && row.meta.reviewState === 'required' ? (
                        <span className="mt-1 inline-block rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-semibold text-amber-900">
                          Review required
                        </span>
                      ) : null}
                      {isNote && row.meta.status ? (
                        <span className="mt-1 inline-block rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-700">
                          {row.meta.status === 'draft'
                            ? 'Draft'
                            : row.meta.status === 'assigned'
                              ? 'Assigned'
                              : row.meta.deliveryOutcome === 'partial'
                                ? 'Partial'
                                : 'Full'}
                        </span>
                      ) : null}
                      {row.reportType === 'jobcard' && row.meta.photoSummary ? (
                        <span
                          className={`mt-1 inline-block rounded border px-1.5 py-0.5 text-[11px] font-medium ${
                            row.meta.photoSummary.complete
                              ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                              : 'border-amber-300 bg-amber-50 text-amber-900'
                          }`}
                        >
                          Photos: {photoCountText(row.meta.photoSummary.receivedTotal, row.meta.photoSummary.expectedTotal)}
                        </span>
                      ) : null}
                    </td>

                    {/* Job # */}
                    <td className="px-2 py-2.5 whitespace-nowrap font-medium text-slate-800">
                      {row.jobNumber || <span className="text-slate-400">—</span>}
                    </td>

                    {/* Job Status */}
                    <td className="px-2 py-2.5 whitespace-nowrap">
                      {row.jobStatus ? (
                        <span className="inline-block rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-800">
                          {row.jobStatus}
                        </span>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>

                    {/* Customer / Site */}
                    <td className="max-w-[180px] px-2 py-2.5 [overflow-wrap:anywhere]">
                      <div className="font-medium text-slate-900">{row.customerName || 'Not captured'}</div>
                      {row.reportType === 'inspection' ? (
                        <>
                          <div className="mt-0.5 text-[11px] font-medium text-slate-600">
                            {inspectionLinkStatusLabel(row)}
                          </div>
                          {row.meta.associationCorrection ? (
                            <div className="text-[11px] text-[#075a8f]">
                              Corrected: {row.meta.associationCorrection.effectiveCustomerName}
                            </div>
                          ) : null}
                        </>
                      ) : null}
                    </td>

                    {/* Machine / Serial */}
                    <td className="max-w-[170px] px-2 py-2.5 [overflow-wrap:anywhere]">
                      {row.machineLabel || row.serialNumber || row.assetNumber ? (
                        <>
                          {row.machineLabel ? <div className="text-xs font-medium text-slate-800">{row.machineLabel}</div> : null}
                          {row.serialNumber ? <div className="text-xs text-slate-600">S/N: {row.serialNumber}</div> : null}
                          {row.assetNumber ? <div className="text-xs text-slate-500">Asset: {row.assetNumber}</div> : null}
                        </>
                      ) : row.reportType === 'inspection' && row.meta.machineNotListed ? (
                        <span className="text-xs text-amber-800">Machine not listed</span>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>

                    {/* Reporter / Tech */}
                    <td className="px-2 py-2.5 [overflow-wrap:anywhere]">
                      {row.reporterName || <span className="text-slate-400">—</span>}
                    </td>

                    {/* Report Date */}
                    <td className="px-2 py-2.5 tabular-nums whitespace-nowrap text-xs text-slate-700">
                      {formatSastDateTime(row.reportDate)}
                    </td>

                    {/* Archived By */}
                    <td className="px-2 py-2.5 [overflow-wrap:anywhere] text-xs text-slate-700">
                      {row.archivedByName || <span className="text-slate-400">—</span>}
                    </td>

                    {/* Archived Date */}
                    <td className="px-2 py-2.5 tabular-nums whitespace-nowrap text-xs text-slate-700">
                      {formatSastDateTime(row.archivedAt)}
                    </td>

                    {/* Actions */}
                    <td className="px-2 py-2.5 text-xs">
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                        {(!isNote || row.meta.canPrint) && (
                          <button
                            type="button"
                            onClick={() => void handleOpenPrint(row)}
                            className="font-semibold text-[#0969a9] hover:underline"
                          >
                            View &amp; Print
                          </button>
                        )}
                        {isNote && row.meta.canViewInstruction && (
                          <button
                            type="button"
                            disabled={busyId === row.id}
                            onClick={() => void handleViewInstruction(row)}
                            className="font-semibold text-[#0969a9] hover:underline disabled:opacity-40"
                          >
                            View instruction
                          </button>
                        )}
                        {isAdmin && row.reportType === 'inspection' && (
                          <>
                            <button
                              type="button"
                              onClick={() => setDetailsTarget({ kind: 'inspection', id: row.id })}
                              className="font-semibold text-[#0969a9] hover:underline"
                            >
                              Edit Report Details
                            </button>
                            <button
                              type="button"
                              onClick={() => setAssociationTarget(toInspectionListItem(row))}
                              className="font-semibold text-[#0969a9] hover:underline"
                            >
                              Correct Customer / Machine
                            </button>
                          </>
                        )}
                        {isAdmin && row.reportType === 'jobcard' && (
                          <button
                            type="button"
                            onClick={() => setDetailsTarget({ kind: 'job-card', id: row.id })}
                            className="font-semibold text-amber-800 hover:underline"
                          >
                            Edit
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busyId === row.id}
                          onClick={() => void handleRestore(row)}
                          className="font-semibold text-slate-800 hover:underline disabled:opacity-40"
                        >
                          {busyId === row.id ? 'Restoring…' : 'Restore'}
                        </button>
                        {canRetryAttachment && row.reportType === 'inspection' && row.meta.attachmentPending ? (
                          <button
                            type="button"
                            disabled={busyId === row.id}
                            onClick={() => void handleRetryAttachment(row)}
                            className="font-semibold text-amber-800 hover:underline disabled:opacity-40"
                          >
                            Retry attachment
                          </button>
                        ) : null}
                        {inspPhotosPending ? (
                          <span className="font-semibold text-amber-800">Photos pending</span>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Bottom Pagination Controls */}
      <div className="mt-4">{paginationBar('bottom')}</div>

      {/* Preserved report-specific dialogs */}
      {detailsTarget && (
        <EditReportDetails
          kind={detailsTarget.kind}
          id={detailsTarget.id}
          onClose={() => setDetailsTarget(null)}
          onSaved={() => triggerReload(false)}
        />
      )}
      {associationTarget && (
        <InspectionAssociationCorrection
          inspection={associationTarget}
          onClose={() => setAssociationTarget(null)}
          onSaved={() => triggerReload(false)}
        />
      )}
      {instructionNote && (
        <ArchivedInstructionDialog
          note={instructionNote}
          onClose={() => setInstructionNote(null)}
        />
      )}
    </section>
  );
}
