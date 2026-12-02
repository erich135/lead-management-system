import { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ClipboardList,
  Bell,
  Eye,
  Trash2,
  Plus,
  X,
  RefreshCw,
  FileCheck,
} from 'lucide-react';
import {
  getPartsReadyJobs,
  getJobCardTemplates,
  getTechnicians,
  getBranches,
  ApiRequestError,
  createJobCardAssignment,
  updateJobCardAssignment,
  deleteJobCardAssignment,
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
 * Parts Ready – Job Cards queue.
 * Shows all jobs with status "Parts Ready". Admins can assign one or more job card
 * templates per job (including the same template again), notify technicians, and
 * track start/submit status per assignment.
 */
export function PartsReadyJobCards() {
  const { hasPermission, isSuperAdmin } = useAuth();
  const navigate = useNavigate();
  const [items, setItems] = useState<PartsReadyItem[]>([]);
  const [templates, setTemplates] = useState<JobCardTemplate[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [technicians, setTechnicians] = useState<Technician[]>([]);
  const [assigningJob, setAssigningJob] = useState<PartsReadyItem['job'] | null>(null);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>('');
  const [selectedTechnicianId, setSelectedTechnicianId] = useState<string>('');
  const [notifyingId, setNotifyingId] = useState<string | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [filters, setFilters] = useState<PartsReadyFilters>(EMPTY_PARTS_READY_FILTERS);
  const [queueTab, setQueueTab] = useState<PartsReadyQueueTab>(DEFAULT_PARTS_READY_TAB);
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
   * Loads Parts Ready jobs and job card templates.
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
      setError(err.message || 'Failed to load Parts Ready jobs');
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
  const openAssign = (job: PartsReadyItem['job']) => {
    setAssigningJob(job);
    setSelectedTemplateId(templates[0]?._id ?? '');
    const firstBooking = job.bookings?.[0];
    setSelectedTechnicianId(firstBooking?.technicianId ?? technicians[0]?._id ?? '');
  };

  /**
   * Assigns the selected template to the job and closes the modal.
   */
  const handleAssign = async () => {
    const jobId = (assigningJob as { _id?: string })?._id;
    if (!jobId || !selectedTemplateId || !selectedTechnicianId) return;
    try {
      await createJobCardAssignment({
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
    }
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

  /**
   * Removes an assignment (soft delete).
   */
  const handleRemoveAssignment = async (assignmentId: string) => {
    if (!window.confirm('Remove this job card assignment? The technician will no longer see it as assigned.')) return;
    setRemovingId(assignmentId);
    try {
      await deleteJobCardAssignment(assignmentId);
      await load();
    } catch (err: any) {
      setError(err.message || 'Failed to remove assignment');
    } finally {
      setRemovingId(null);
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
  const visibleItems = useMemo(
    () => filterAndSortPartsReady(items, filters),
    [items, filters],
  );
  const filtersActive =
    filters.search.trim() !== '' ||
    filters.branchId !== '' ||
    filters.technicianId !== '' ||
    filters.status !== 'all' ||
    filters.sortField !== 'dateAdded' ||
    filters.sortDirection !== 'desc';

  const tableRows = selectPartsReadyRows(visibleItems, queueTab).map(({ item, assignment }, index) => {
    const job = item.job as { _id?: string; id?: string };
    const jobId = String(job._id ?? job.id ?? '');
    return {
      item,
      jobId,
      assignment,
      rowKey: assignment?._id ? `${jobId}-${assignment._id}` : `${jobId}-unassigned-${index}`,
    };
  });
  const jobsOnTab = new Set(tableRows.map((row) => row.jobId)).size;

  if (loading) {
    return (
      <div className="p-6 flex items-center justify-center min-h-[200px]">
        <RefreshCw className="w-8 h-8 animate-spin text-amber-500" />
      </div>
    );
  }

  return (
    <div className="p-6 max-w-7xl mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2">
            <ClipboardList className="w-7 h-7 text-amber-500" />
            Parts Ready – Job Cards
          </h1>
          <p className="text-gray-600 mt-1">
            Jobs with status &quot;Parts Ready&quot;. You can assign more than one form per job
            (including the same template again). Mark when the technician was notified (no in-app
            or email notifications are sent).
          </p>
        </div>
        <button
          type="button"
          onClick={load}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-gray-300 bg-white text-gray-700 hover:bg-gray-50"
        >
          <RefreshCw className="w-4 h-4" />
          Refresh
        </button>
      </div>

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
          onChange={(event) => setFilters((current) => ({
            ...current,
            status: event.target.value as PartsReadyFilters['status'],
          }))}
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
          <option value="dateAdded">Date added</option>
          <option value="jobNumber">Job number</option>
          <option value="customer">Customer</option>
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
          {jobsOnTab} of {items.length} jobs
        </span>
      </div>

      <div className="mb-4 flex gap-2 border-b border-gray-200" role="tablist" aria-label="Parts Ready job cards">
        {([
          ['outstanding', 'Outstanding'],
          ['submitted', 'Submitted'],
        ] as const).map(([tab, label]) => (
          <button
            key={tab}
            type="button"
            role="tab"
            aria-selected={queueTab === tab}
            onClick={() => setQueueTab(tab)}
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

      {error && (
        <div className="mb-4 p-4 rounded-lg bg-red-50 border border-red-200 text-red-800 text-sm">
          {error}
        </div>
      )}

      {visibleItems.length === 0 || tableRows.length === 0 ? (
        <div className="rounded-xl border border-gray-200 bg-gray-50 p-12 text-center text-gray-600">
          <ClipboardList className="w-12 h-12 mx-auto mb-3 text-gray-400" />
          <p>
            {items.length === 0
              ? 'No jobs with status "Parts Ready" right now.'
              : tableRows.length === 0 && visibleItems.length > 0
                ? queueTab === 'outstanding'
                  ? 'No outstanding job cards on this tab.'
                  : 'No submitted job cards on this tab.'
                : 'No Parts Ready jobs match these filters.'}
          </p>
          <p className="text-sm mt-1">
            {items.length === 0
              ? 'When jobs move to Parts Ready, they will appear here.'
              : tableRows.length === 0 && visibleItems.length > 0
                ? 'The other tab still has the remaining rows for these jobs.'
                : 'Clear the filters to see the full list.'}
          </p>
        </div>
      ) : (
        <div className="rounded-xl border border-gray-200 bg-white overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-gray-50 border-b border-gray-200">
                  <th className="text-left py-3 px-4 font-semibold text-gray-700">Job #</th>
                  <th className="text-left py-3 px-4 font-semibold text-gray-700">Customer</th>
                  <th className="text-left py-3 px-4 font-semibold text-gray-700">Technician(s)</th>
                  <th className="text-left py-3 px-4 font-semibold text-gray-700">Template</th>
                  <th className="text-left py-3 px-4 font-semibold text-gray-700">Status</th>
                  <th className="text-left py-3 px-4 font-semibold text-gray-700">Notified</th>
                  <th className="text-left py-3 px-4 font-semibold text-gray-700">Submitted</th>
                  {canManage && (
                    <th className="text-left py-3 px-4 font-semibold text-gray-700">Actions</th>
                  )}
                </tr>
              </thead>
              <tbody>
                {tableRows.map(({ item, jobId, assignment, rowKey }) => {
                  const job = item.job as any;
                  const submission = assignment?.submission ?? null;
                  const templateName =
                    assignment?.template?.name ?? (assignment?.template as { name?: string } | undefined)?.name ?? '—';
                  const assignedTech = assignment?.technician?.name;
                  return (
                    <tr
                      key={rowKey}
                      className="border-b border-gray-100 hover:bg-gray-50/50"
                    >
                      <td className="py-3 px-4">
                        <button
                          type="button"
                          onClick={() => navigate(`/jobs?job=${jobId}`)}
                          className="text-amber-600 hover:underline font-medium"
                        >
                          {job.jobNumber || jobId}
                        </button>
                      </td>
                      <td className="py-3 px-4 text-gray-700">{customerName(item.job)}</td>
                      <td className="py-3 px-4 text-gray-600">
                        {assignedTech || technicianNames(item.job)}
                      </td>
                      <td className="py-3 px-4">{templateName}</td>
                      <td className="py-3 px-4">
                        <span
                          className={
                            assignment?.completionState === 'pending_photos'
                              ? 'text-amber-700 font-medium'
                              : submission
                              ? 'text-green-700 font-medium'
                              : assignment?.status === 'started'
                                ? 'text-amber-700'
                                : 'text-gray-600'
                          }
                        >
                          {assignmentStatusLabel(assignment)}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        {assignment?.notifiedAt ? formatDate(assignment.notifiedAt) : '—'}
                      </td>
                      <td className="py-3 px-4">
                        {submission ? (
                            <span className={assignment?.completionState === 'pending_photos' ? 'text-amber-700' : 'text-green-700'}>
                            {formatDate(submission.submittedAt)}
                            {submission.reportNumber && (
                              <span className="text-gray-500 ml-1">#{submission.reportNumber}</span>
                            )}
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                      {canManage && (
                        <td className="py-3 px-4">
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => openAssign(item.job)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-amber-500 text-amber-700 hover:bg-amber-50 text-xs font-medium"
                              title="Assign another form to this job"
                            >
                              <Plus className="w-3 h-3" />
                              Assign
                            </button>
                            {assignment && !assignment.notifiedAt && assignment.status !== 'submitted' && !submission && (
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
                            {assignment && assignment.status !== 'submitted' && !submission && (
                              <button
                                type="button"
                                onClick={() => handleRemoveAssignment(assignment._id)}
                                disabled={removingId === assignment._id}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded border border-red-200 text-red-700 hover:bg-red-50 text-xs font-medium disabled:opacity-50"
                                title="Remove assignment"
                              >
                                <Trash2 className="w-3 h-3" />
                                Remove
                              </button>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Assign template modal */}
      {assigningJob && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50">
          <div className="bg-white rounded-xl shadow-xl max-w-md w-full p-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-semibold text-gray-900">Assign job card</h2>
              <button
                type="button"
                onClick={() => setAssigningJob(null)}
                className="p-1 rounded hover:bg-gray-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-sm text-gray-600 mb-4">
              Select the form and technician. You can assign multiple forms to the same job,
              including the same form more than once. The technician will see each assignment in
              the mobile app.
            </p>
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
              value={selectedTechnicianId}
              onChange={(e) => setSelectedTechnicianId(e.target.value)}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm mb-4"
            >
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
                onClick={() => setAssigningJob(null)}
                className="px-4 py-2 rounded-lg border border-gray-300 text-gray-700 hover:bg-gray-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleAssign}
                disabled={!selectedTemplateId || !selectedTechnicianId}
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
