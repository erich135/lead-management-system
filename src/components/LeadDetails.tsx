import { FormProblem, describeFailure } from './FormProblem';
import { useState, useEffect, useRef } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { getJob, updateJob, getMachinesByCustomer, getTechnicians, getRepCodes, getCustomers, getActivities, getServiceDescriptions, getJobSources, uploadRSRDocument, getRSRDocuments, getRSRDocumentUrl, createJobNote, getJobNotes, uploadJobNoteAttachment, getJobNoteAttachmentUrl, openInspectionPrint, resolveCanonicalMachineSelections, type Job, type Status, type Branch, type Machine, type Technician, type RepCode, type Customer, type Activity, type ServiceDescription, type JobSource, type OverdueJob, type JobRSRDocument, type JobNote, type JobNoteAttachment } from '../lib/api';
import { X, Edit, Save, Clock, User, FileText, Paperclip, Upload, Download, Plus, ChevronDown, ChevronUp, Eye } from 'lucide-react';
import { OriginatingRfqPanel } from './OriginatingRfqPanel';
import { HelpIcon } from './ui';
import { helpContent } from '../config/helpContent';
import { SmartDateInput } from './SmartDateInput';
import { isCanonicalMachineSelectable } from '../lib/canonicalMachines';
import {
  applyFromDateChange,
  applyToDateChange,
  buildBookingsSavePayload,
  createBookingDraftsFromJob,
  createEmptyBookingDraft,
  formatBookingDateRangeLabel,
  getActiveBookingDrafts,
  getPendingCancelDrafts,
  validateBookingDrafts,
  type BookingDraft,
  type BookingFieldKey,
  type BookingValidationError,
} from '../utils/bookingForm';
import {
  clearCommittedRSRUploadAttempt,
  createResolvingMachineResolution,
  createOrReuseRSRUploadAttempt,
  entryForMachineReference,
  machineResolutionMessage,
  preserveMachineReferences,
  retainRSRUploadOperation,
  resolutionBlocksSubmission,
  type MachineResolutionSnapshot,
  type RSRUploadAttempt,
} from '../lib/machineAssociationSafety';

interface LeadDetailsProps {
  lead: Job;
  statuses: Status[];
  branches: Branch[];
  adminCodes?: string[];
  onClose: () => void;
  onUpdate: () => void;
}

/**
 * Displays detailed information about a job and allows editing.
 * Shows all job fields including the newly added ones.
 */
function normalizeJob(jobData: Job): Job {
  let normalized: Job = { ...jobData };

  if (normalized?.techBooked && typeof normalized.techBooked === 'string') {
    normalized = {
      ...normalized,
      techBooked: {
        _id: normalized.techBooked,
        name: '',
      },
    };
  }

  if (normalized?.status && typeof normalized.status === 'string') {
    normalized = {
      ...normalized,
      status: {
        _id: normalized.status,
        name: '',
      },
    };
  }

  if (normalized?.repCode && typeof normalized.repCode === 'string') {
    normalized = {
      ...normalized,
      repCode: {
        _id: normalized.repCode,
        code: '',
      },
    };
  }

  return normalized;
}

export function LeadDetails({ lead: initialLead, statuses, branches, adminCodes = [], onClose, onUpdate }: LeadDetailsProps) {
  const { user, isAdmin, isSuperAdmin, hasPermission } = useAuth();
  const [loading, setLoading] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [job, setJob] = useState<Job>(normalizeJob(initialLead));
  const [originalJobBeforeEdit, setOriginalJobBeforeEdit] = useState<Job | null>(null);
  const [jobMachineResolution, setJobMachineResolution] = useState<MachineResolutionSnapshot<Machine> | null>(null);
  const [failure, setFailure] = useState<ReturnType<typeof describeFailure>>();
  const [invalidDates, setInvalidDates] = useState<Record<string, boolean>>({});
  const [missing, setMissing] = useState<string[]>([]);
  const [validation, setValidation] = useState(false);
  const dateProps = (field: string) => ({
    ariaInvalid: missing.includes(field) || invalidDates[field],
    onInvalidChange: (bad: boolean) => {
      setInvalidDates(prev => ({ ...prev, [field]: bad }));
      if (!bad) setMissing(prev => prev.filter(key => key !== field));
    },
  });
  const [error, setError] = useState<string | null>(null);
  const [machines, setMachines] = useState<Machine[]>([]);
  const [technicians, setTechnicians] = useState<Technician[]>([]);
  const [technicianProblem, setTechnicianProblem] = useState<ReturnType<typeof describeFailure>>();
  const [techniciansLoaded, setTechniciansLoaded] = useState(false);
  const [bookingDrafts, setBookingDrafts] = useState<BookingDraft[]>([]);
  const [bookingErrors, setBookingErrors] = useState<Record<string, BookingValidationError[]>>({});
  const [cancelBookingPrompt, setCancelBookingPrompt] = useState<BookingDraft | null>(null);
  const [showCancelledBookings, setShowCancelledBookings] = useState(false);
  const bookingFieldRefs = useRef<Record<string, HTMLElement | null>>({});
  const [repCodes, setRepCodes] = useState<RepCode[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [serviceDescriptions, setServiceDescriptions] = useState<ServiceDescription[]>([]);
  const [jobSources, setJobSources] = useState<JobSource[]>([]);
  const [activities, setActivities] = useState<Activity[]>([]);
  const [loadingActivities, setLoadingActivities] = useState(false);
  const [showActivityHistory, setShowActivityHistory] = useState(false);
  const [followUpReminder, setFollowUpReminder] = useState<OverdueJob | null>(null);
  const [followUpSubmitting, setFollowUpSubmitting] = useState(false);
  const [activeFollowUpLevel, setActiveFollowUpLevel] = useState<number | null>(null);
  const [rsrDocuments, setRsrDocuments] = useState<JobRSRDocument[]>([]);
  const [loadingRSR, setLoadingRSR] = useState(false);
  const [showRSRUpload, setShowRSRUpload] = useState(false);
  const [rsrTitle, setRsrTitle] = useState('');
  const [rsrVisibility, setRsrVisibility] = useState<'all' | 'private'>('all');
  const [rsrFile, setRsrFile] = useState<File | null>(null);
  const [uploadingRSR, setUploadingRSR] = useState(false);
  const [rsrUploadAttempt, setRsrUploadAttempt] = useState<RSRUploadAttempt | null>(null);
  const rsrUploadInFlightRef = useRef(false);
  const [rsrDragActive, setRsrDragActive] = useState(false);
  const [previewRSR, setPreviewRSR] = useState<JobRSRDocument | null>(null);
  const [showRSRPreview, setShowRSRPreview] = useState(false);
  const [notes, setNotes] = useState<JobNote[]>([]);
  const [loadingNotes, setLoadingNotes] = useState(false);
  const [notesMinimized, setNotesMinimized] = useState(false);
  const [showNoteForm, setShowNoteForm] = useState(false);
  const [noteText, setNoteText] = useState('');
  const [noteVisibility, setNoteVisibility] = useState<'all' | 'private'>('all');
  const [noteAttachments, setNoteAttachments] = useState<JobNoteAttachment[]>([]);
  const [uploadingNote, setUploadingNote] = useState(false);
  // Status-based follow-up with notes
  const [showStatusFollowUpModal, setShowStatusFollowUpModal] = useState(false);
  const [statusFollowUpNotes, setStatusFollowUpNotes] = useState('');

  useEffect(() => {
    loadJobDetails();
    loadTechnicians();
    loadRepCodes();
    loadCustomers();
    loadServiceDescriptions();
    loadJobSources();
    loadActivityHistory();
    loadRSRDocuments();
    loadNotes();
  }, [initialLead._id]);

  // Reload activities when job is updated
  useEffect(() => {
    if (!isEditing) {
      loadActivityHistory();
    }
  }, [isEditing]);

  // Ignore a late response after switching customers.
  const customerId = typeof job.customer === 'string' ? job.customer : job.customer?._id;
  const cashName = job.cashCustomer?.trim();
  useEffect(() => {
    let current = true;
    setMachines([]);
    if (customerId || cashName) {
      getMachinesByCustomer(customerId || undefined, customerId ? undefined : cashName)
        .then(result => { if (current) setMachines(result.machines || []); })
        .catch(() => { if (current) setError('Could not load machines. Reopen the job to try again.'); });
    }
    return () => { current = false; };
  }, [customerId, cashName]);

  async function loadJobDetails() {
    try {
      const response = await getJob(initialLead._id);
      const normalizedJob = normalizeJob(response.job);
      const existingMachineIds = (normalizedJob.machines || [])
        .map((machine) => typeof machine === 'string' ? machine : machine?._id)
        .filter(Boolean) as string[];
      setJobMachineResolution(createResolvingMachineResolution(existingMachineIds));
      const machineResolution = await resolveCanonicalMachineSelections(normalizedJob.machines || []);
      setJobMachineResolution(machineResolution);
      const resolutionError = machineResolutionMessage(machineResolution);
      if (resolutionError) setError(resolutionError);
      normalizedJob.machines = preserveMachineReferences(normalizedJob.machines || [], machineResolution);
      // Ensure bookings array exists
      if (!normalizedJob.bookings) {
        normalizedJob.bookings = [];
      }
      setJob(normalizedJob);
      if (response.reminder && response.reminder.followUpLevel) {
        setFollowUpReminder(response.reminder);
      } else {
        setFollowUpReminder(null);
      }
    } catch (err: any) {
      console.error('Error loading job details:', err);
      setError(err.message || 'Failed to load job details');
    }
  }

  async function loadTechnicians() {
    try {
      const response = await getTechnicians();
      setTechnicians(response.technicians || []);
      setTechniciansLoaded(true);
      setTechnicianProblem(undefined);
    } catch (err) {
      setTechniciansLoaded(false);
      setTechnicianProblem(describeFailure(err, {
        action: 'Load technicians', user: user?.id, job: job.jobNumber, branch: job.branch?.name,
      }));
    }
  }

  async function loadRepCodes() {
    try {
      const response = await getRepCodes();
      setRepCodes(response.repCodes || []);
    } catch (err) {
      console.error('Error loading rep codes:', err);
    }
  }

  /**
   * Loads all customers for the dropdown.
   */
  async function loadCustomers() {
    try {
      const response = await getCustomers({ limit: 10000 });
      setCustomers(response.customers || []);
    } catch (err) {
      console.error('Error loading customers:', err);
      setCustomers([]);
    }
  }

  /**
   * Loads service descriptions for the dropdown.
   */
  async function loadServiceDescriptions() {
    try {
      const response = await getServiceDescriptions();
      setServiceDescriptions(response.descriptions || []);
    } catch (err) {
      console.error('Error loading service descriptions:', err);
      setServiceDescriptions([]);
    }
  }

  /**
   * Loads job sources for the dropdown.
   */
  async function loadJobSources() {
    try {
      const response = await getJobSources();
      setJobSources(response.sources || []);
    } catch (err) {
      console.error('Error loading job sources:', err);
      setJobSources([]);
    }
  }

  /**
   * Loads activity history for this job.
   */
  async function loadActivityHistory() {
    setLoadingActivities(true);
    try {
      const jobId = job._id || initialLead._id;
      if (!jobId) return;
      
      const response = await getActivities({
        resourceType: 'Job',
        resourceId: jobId,
        limit: 50,
        sortOrder: 'desc'
      });
      setActivities(response.activities || []);
    } catch (err) {
      console.error('Error loading activity history:', err);
      setActivities([]);
    } finally {
      setLoadingActivities(false);
    }
  }

  /**
   * Loads RSR documents for the current job.
   */
  async function loadRSRDocuments() {
    if (!job._id) return;
    setLoadingRSR(true);
    try {
      const documents = await getRSRDocuments(job._id);
      setRsrDocuments(documents);
    } catch (err: any) {
      console.error('Error loading RSR documents:', err);
    } finally {
      setLoadingRSR(false);
    }
  }

  /**
   * Handles uploading an RSR document.
   */
  async function handleUploadRSR() {
    if (!job._id || !rsrFile || !rsrTitle.trim()) {
      setError('Please provide a title and select a PDF file');
      return;
    }

    const allowedTypes = ['application/pdf', 'image/jpeg', 'image/jpg', 'image/png'];
    if (!allowedTypes.includes(rsrFile.type)) {
      setError('Only PDF, JPEG, and PNG files are allowed for RSR documents');
      return;
    }

    let machineResolution: MachineResolutionSnapshot<Machine>;
    try {
      setJobMachineResolution(createResolvingMachineResolution((job.machines || [])
        .map((machine) => typeof machine === 'string' ? machine : machine?._id)
        .filter(Boolean)));
      machineResolution = await resolveCanonicalMachineSelections(job.machines || []);
    } catch (err: any) {
      setError(`${err.message || 'Machine resolution failed'} Existing associations and the selected file were retained for retry.`);
      return;
    }
    setJobMachineResolution(machineResolution);
    const resolutionError = machineResolutionMessage(machineResolution);
    if (resolutionError || resolutionBlocksSubmission(machineResolution) || machineResolution.machineIds.length === 0) {
      setError(resolutionError || 'At least one resolved machine association is required before uploading an RSR.');
      return;
    }
    if (rsrUploadInFlightRef.current) return;
    const attempt = createOrReuseRSRUploadAttempt(rsrUploadAttempt, {
      routeType: 'job_document',
      file: rsrFile,
      jobId: job._id,
      targetMachineIds: machineResolution.machineIds,
      metadata: { title: rsrTitle.trim(), visibility: rsrVisibility },
    });
    rsrUploadInFlightRef.current = true;
    setRsrUploadAttempt(attempt);
    setUploadingRSR(true);
    setError(null);
    try {
      const result = await uploadRSRDocument(job._id, rsrFile, rsrTitle.trim(), rsrVisibility, {
        attempt,
        machineIds: machineResolution.machineIds,
      });
      const retainedAttempt = retainRSRUploadOperation(attempt, result.operationId);
      setRsrUploadAttempt(retainedAttempt);
      if (result.state !== 'COMMITTED') {
        setError('RSR upload is pending recovery. Retry will use the same upload attempt.');
        return;
      }
      await loadRSRDocuments();
      setRsrUploadAttempt(clearCommittedRSRUploadAttempt(retainedAttempt, result.state));
      setShowRSRUpload(false);
      setRsrTitle('');
      setRsrFile(null);
      setRsrVisibility('all');
      onUpdate();
    } catch (err: any) {
      setError(`${err.message || 'Failed to upload RSR document'} The selected file, targets, and upload attempt were retained for retry.`);
    } finally {
      rsrUploadInFlightRef.current = false;
      setUploadingRSR(false);
    }
  }

  /**
   * Loads notes for the current job.
   */
  async function loadNotes() {
    if (!job._id) return;
    setLoadingNotes(true);
    try {
      const notesData = await getJobNotes(job._id);
      setNotes(notesData);
    } catch (err: any) {
      console.error('Error loading notes:', err);
    } finally {
      setLoadingNotes(false);
    }
  }

  /**
   * Handles uploading an attachment for a note.
   */
  async function handleUploadNoteAttachment(file: File) {
    try {
      const attachment = await uploadJobNoteAttachment(file);
      setNoteAttachments(prev => [...prev, attachment]);
    } catch (err: any) {
      setError(err.message || 'Failed to upload attachment');
    }
  }

  /**
   * Handles creating a note.
   */
  async function handleCreateNote() {
    if (!job._id || !noteText.trim()) {
      setError('Please enter note text');
      return;
    }

    setUploadingNote(true);
    setError(null);
    try {
      const attachmentIds = noteAttachments.map(a => a._id);
      await createJobNote(job._id, noteText.trim(), noteVisibility, attachmentIds);
      await loadNotes();
      setShowNoteForm(false);
      setNoteText('');
      setNoteAttachments([]);
      setNoteVisibility('all');
      onUpdate();
    } catch (err: any) {
      setError(err.message || 'Failed to create note');
    } finally {
      setUploadingNote(false);
    }
  }

  /**
   * Handles marking a follow-up level as completed and refreshes the job details.
   *
   * @param level - Follow-up stage to complete (1-6)
   */
  async function handleFollowUpCompletion(level: number) {
    if (!job?._id) return;
    setFollowUpSubmitting(true);
    setActiveFollowUpLevel(level);
    setError('');

    try {
      const payloadKey = `followUp${level}Date` as const;
      await updateJob(job._id, {
        [payloadKey]: new Date().toISOString(),
      } as Partial<Job>);
      await loadJobDetails();
      onUpdate();
    } catch (err: any) {
      console.error('Error completing follow-up:', err);
      setError(err.message || `Failed to mark Follow-up ${level} as completed.`);
    } finally {
      setFollowUpSubmitting(false);
      setActiveFollowUpLevel(null);
    }
  }

  /**
   * Handles refreshing a quote - resets the follow-up cycle back to step 1
   * while incrementing the refresh count. Can only be done 3 times max.
   */
  async function handleQuoteRefresh() {
    if (!job?._id) return;
    setFollowUpSubmitting(true);
    setActiveFollowUpLevel(7); // Using 7 for refresh action
    setError('');

    try {
      const currentRefreshCount = job.quoteRefreshCount || 0;
      await updateJob(job._id, {
        // Reset all follow-up dates to restart the cycle
        followUp1Date: undefined,
        followUp2Date: undefined,
        followUp3Date: undefined,
        followUp4Date: undefined,
        followUp5Date: undefined,
        followUp6Date: undefined,
        // Increment refresh count and set last refresh date
        quoteRefreshCount: currentRefreshCount + 1,
        lastQuoteRefreshDate: new Date().toISOString(),
      } as Partial<Job>);
      await loadJobDetails();
      onUpdate();
    } catch (err: any) {
      console.error('Error refreshing quote:', err);
      setError(err.message || 'Failed to refresh quote.');
    } finally {
      setFollowUpSubmitting(false);
      setActiveFollowUpLevel(null);
    }
  }

  /**
   * Handles cancelling a quotation - changes status to "Cancelled" or appropriate status
   * and notifies Super Admin about the cancellation.
   */
  async function handleCancelQuotation() {
    if (!job?._id) return;
    
    // Confirm cancellation
    if (!window.confirm('Are you sure you want to cancel this quotation? This will notify the Super Admin.')) {
      return;
    }
    
    setFollowUpSubmitting(true);
    setActiveFollowUpLevel(8); // Using 8 for cancel action
    setError('');

    try {
      // Find the "Cancelled" status or equivalent
      const cancelledStatus = statuses.find(s => 
        s.name.toLowerCase() === 'cancelled' || 
        s.name.toLowerCase() === 'quotation cancelled'
      );
      
      const updateData: Partial<Job> = {};
      
      if (cancelledStatus) {
        updateData.status = {
          _id: cancelledStatus._id,
          name: cancelledStatus.name,
          sortOrder: cancelledStatus.sortOrder,
        };
      }
      
      // Note: The backend should handle notifying Super Admin
      // We'll pass a flag or the activity will be logged
      await updateJob(job._id, {
        ...updateData,
        // Add internal notes about cancellation
        notes: job.notes 
          ? `${job.notes}\n\n[${new Date().toLocaleString()}] Quotation cancelled after ${job.quoteRefreshCount || 0} quote refreshes.`
          : `[${new Date().toLocaleString()}] Quotation cancelled after ${job.quoteRefreshCount || 0} quote refreshes.`,
      } as Partial<Job>);
      
      await loadJobDetails();
      onUpdate();
    } catch (err: any) {
      console.error('Error cancelling quotation:', err);
      setError(err.message || 'Failed to cancel quotation.');
    } finally {
      setFollowUpSubmitting(false);
      setActiveFollowUpLevel(null);
    }
  }

  /**
   * Handles status-based follow-ups (Await PO, Register, Parts In Stock, etc.)
   * Requires notes explaining the follow-up conversation/reason.
   */
  async function handleStatusFollowUp() {
    if (!job?._id || !statusFollowUpNotes.trim()) {
      setError('Please enter notes describing the follow-up.');
      return;
    }
    
    setFollowUpSubmitting(true);
    setError('');

    try {
      const currentCount = job.statusFollowUpCount || 0;
      await updateJob(job._id, {
        statusFollowUpCount: currentCount + 1,
        statusFollowUpDate: new Date().toISOString(),
        statusFollowUpNotes: statusFollowUpNotes.trim(),
      } as Partial<Job>);
      
      // Reset modal state
      setShowStatusFollowUpModal(false);
      setStatusFollowUpNotes('');
      
      await loadJobDetails();
      onUpdate();
    } catch (err: any) {
      console.error('Error completing status follow-up:', err);
      setError(err.message || 'Failed to complete follow-up.');
    } finally {
      setFollowUpSubmitting(false);
    }
  }

  /**
   * Handles selecting a customer from the dropdown. Clears machines and loads new ones for the selected customer.
   */
  async function handleCustomerSelect(customerId: string) {
    if (!customerId) {
      // If no customer selected, clear customer and machines
      setJob({ 
        ...job, 
        customer: undefined,
        machines: []
      });
      setMachines([]);
      return;
    }

    const currentId = job.customer && typeof job.customer === 'object' ? job.customer._id : '';
    if (customerId === currentId) return;

    const retained = originalJobBeforeEdit?.customer && typeof originalJobBeforeEdit.customer === 'object'
      ? originalJobBeforeEdit.customer
      : null;
    const selectedCustomer = customers.find(c => c._id === customerId)
      || (retained && retained._id === customerId ? retained : undefined);
    if (!selectedCustomer) return;

    setJob({ 
      ...job, 
      customer: { _id: selectedCustomer._id, name: selectedCustomer.name, isActive: selectedCustomer.isActive },
      cashCustomer: undefined, // Clear cash customer when selecting regular customer
      machines: [] // Reset machines when customer changes
    });
    setMachines([]);
  }

  function matchesJobCustomer(candidate: Machine) {
    const owner = typeof candidate.customer === 'string' ? candidate.customer : candidate.customer?._id;
    if (customerId) return owner === customerId;
    return !owner && !!cashName && candidate.cashCustomer?.trim() === cashName;
  }

  const availableMachines = machines.filter(candidate =>
    matchesJobCustomer(candidate) &&
    isCanonicalMachineSelectable(candidate) &&
    !(job.machines || []).some(m => (typeof m === 'string' ? m : m._id) === candidate._id)
  );

  function replaceLink(index: number, from: Machine, nextId: string) {
    const next = availableMachines.find(m => m._id === nextId);
    if (!next || !job.machines) return;
    const label = (m: Machine) => [m.make, m.model, m.serialNumber, m.assetNumber].filter(Boolean).join(' ');
    const message = [
      'Replace ' + label(from) + ' with ' + label(next) + ' on job ' + job.jobNumber + '?',
      'Only this job will change when you save. Both machine records, readings and other jobs stay unchanged.',
      'Existing reports will not be reassigned. Check any reports before saving.',
    ].join('\n\n');
    if (!window.confirm(message)) return;
    setJob({ ...job, machines: job.machines.map((m, n) => n === index ? next : m) });
  }

  function startEditing() {
    setOriginalJobBeforeEdit({
      ...job,
      bookings: Array.isArray(job.bookings) ? job.bookings.map((b) => ({ ...b })) : [],
    });
    setBookingDrafts(createBookingDraftsFromJob(job.bookings));
    setBookingErrors({});
    setCancelBookingPrompt(null);
    setError('');
    setIsEditing(true);
  }

  function cancelEditing() {
    setIsEditing(false);
    setInvalidDates({});
    setMissing([]);
    setOriginalJobBeforeEdit(null);
    setBookingDrafts([]);
    setBookingErrors({});
    setCancelBookingPrompt(null);
    setError('');
    loadJobDetails();
  }

  function clearBookingError(clientKey: string, field?: BookingFieldKey) {
    setBookingErrors((prev) => {
      const existing = prev[clientKey];
      if (!existing) return prev;
      if (field && existing.some(item => item.field !== field)) {
        return { ...prev, [clientKey]: existing.filter(item => item.field !== field) };
      }
      const next = { ...prev };
      delete next[clientKey];
      return next;
    });
  }

  function focusBookingField(clientKey: string, field: BookingFieldKey) {
    requestAnimationFrame(() => {
      const el = bookingFieldRefs.current[`${clientKey}:${field}`];
      if (el) {
        el.scrollIntoView({ block: 'center' });
        if (typeof (el as HTMLInputElement).focus === 'function') {
          (el as HTMLInputElement).focus();
        }
      }
    });
  }

  function resolveBookingTechnicianName(draft: { technicianId?: string; technicianName?: string }): string {
    const match = technicians.find((t) => t._id === draft.technicianId);
    return match?.name || draft.technicianName || 'Unknown Technician';
  }

  function updateDraftTechnician(clientKey: string, technicianId: string) {
    const match = technicians.find((t) => t._id === technicianId);
    setBookingDrafts((prev) =>
      prev.map((d) =>
        d.clientKey === clientKey
          ? { ...d, technicianId, technicianName: match?.name || (technicianId ? d.technicianName : '') }
          : d,
      ),
    );
    clearBookingError(clientKey, 'technician');
  }

  function updateDraftFromDate(clientKey: string, nextValue: string) {
    setBookingDrafts((prev) =>
      prev.map((d) => (d.clientKey === clientKey ? applyFromDateChange(d, nextValue) : d)),
    );
    clearBookingError(clientKey, 'startDate');
  }

  function updateDraftToDate(clientKey: string, nextValue: string) {
    setBookingDrafts((prev) =>
      prev.map((d) => (d.clientKey === clientKey ? applyToDateChange(d, nextValue) : d)),
    );
    clearBookingError(clientKey, 'endDate');
  }

  function markDraftDateInvalid(clientKey: string, field: 'startDate' | 'endDate', invalid: boolean) {
    setBookingDrafts((prev) =>
      prev.map((d) =>
        d.clientKey === clientKey
          ? {
              ...d,
              ...(field === 'startDate' ? { invalidStartText: invalid } : { invalidEndText: invalid }),
            }
          : d,
      ),
    );

  }

  function confirmPendingCancelBooking() {
    if (!cancelBookingPrompt) return;
    const targetKey = cancelBookingPrompt.clientKey;
    setBookingDrafts((prev) =>
      prev.map((d) => (d.clientKey === targetKey ? { ...d, pendingCancel: true } : d)),
    );
    clearBookingError(targetKey);
    setCancelBookingPrompt(null);
  }

  function undoPendingCancelBooking(clientKey: string) {
    setBookingDrafts((prev) =>
      prev.map((d) => (d.clientKey === clientKey ? { ...d, pendingCancel: false } : d)),
    );
  }

  /**
   * Handles saving the job with all updates including machines.
   * Ensures empty dates are properly sent as null/undefined to clear them.
   */
  async function handleSave() {
    setFailure(undefined);
    setValidation(false);
    const dateLabels: Record<string, string> = {'startDate': 'Start Date', 'dateQuoted': 'Date Quoted', 'registerDate': 'Register Date', 'poDate': 'PO Date', 'invoiceDate': 'Invoice Date', 'dateBooked': 'Date Booked', 'storePackDate': 'Store Pack date'};
    const badDates = Object.keys(dateLabels).filter(key => invalidDates[key]);
    const dateMessages = badDates.map(key => 'Enter a valid ' + dateLabels[key] + '.');

    setLoading(true);
    setError('');

    // ── Booking validation (field-specific, ignores completely empty new rows) ──
    const activeTechnicianIds = new Set(technicians.map((t) => t._id));
    const originalBookingsById = new Map<string, { technicianId: string }>();
    for (const orig of originalJobBeforeEdit?.bookings || []) {
      if (orig.bookingId) {
        originalBookingsById.set(orig.bookingId, { technicianId: orig.technicianId || '' });
      }
    }
    const bookingValidationErrors = validateBookingDrafts(bookingDrafts, {
      activeTechnicianIds,
      techniciansLoaded,
      originalBookingsById,
    });

    const errMap: Record<string, BookingValidationError[]> = {};
    for (const item of bookingValidationErrors) (errMap[item.clientKey] ||= []).push(item);
    setBookingErrors(errMap);
    // Certain statuses require a corresponding date field to be filled.
    // An active technician booking requires Date Booked.
    const statusName = typeof job.status === 'object'
      ? (job.status as any)?.name?.trim()
      : statuses.find(s => s._id === (job.status as unknown as string))?.name?.trim();

    const statusDateRules: { match: string; field: keyof typeof job; label: string }[] = [
      { match: 'Quoted',         field: 'dateQuoted',   label: 'Quoted Date'    },
      { match: 'Sent to Client', field: 'dateQuoted',   label: 'Quoted Date'    },
      { match: 'Register',       field: 'registerDate', label: 'Register Date'  },
      { match: 'PO Received',    field: 'poDate',       label: 'PO Date'        },
      { match: 'Invoiced',       field: 'invoiceDate',  label: 'Invoice Date'   },
    ];

    const validationErrors = [...bookingValidationErrors.map(item => item.message), ...dateMessages];

    for (const rule of statusDateRules) {
      if (statusName === rule.match && !job[rule.field] && !badDates.includes(rule.field)) {
        badDates.push(rule.field);
        validationErrors.push(
          `Please enter the ${rule.label} before attempting to save`
        );
      }
    }

    const bookingsPayload = buildBookingsSavePayload(bookingDrafts);
    const hasBooking = bookingsPayload.some((b) => b.action !== 'cancel' && Boolean(b.technicianId));
    if (hasBooking && !job.dateBooked && !badDates.includes('dateBooked')) {
      badDates.push('dateBooked');
      validationErrors.push('Please enter the Date Booked before attempting to save');
    }

    setMissing(badDates);
    if (validationErrors.length > 0) {
      setValidation(true);
      const first = bookingValidationErrors[0];
      if (first) focusBookingField(first.clientKey, first.field);
      setError(validationErrors.join('\n'));
      setLoading(false);
      return;
    }
    // ─────────────────────────────────────────────────────────────────────────

    try {
      let payload: any = { ...job };
      delete payload.statusHistory;
      delete payload.createdAt;
      delete payload.updatedAt;
      delete payload.createdBy;
      delete payload.creationSource;
      delete payload.cancelledBookings;
      delete payload._id;
      delete payload.__v;
      if (payload.techBooked && typeof payload.techBooked === 'object') {
        payload.techBooked = payload.techBooked._id;
      }
      if (payload.status && typeof payload.status === 'object') {
        payload.status = payload.status._id;
      }
      if (payload.repCode && typeof payload.repCode === 'object') {
        payload.repCode = payload.repCode._id;
      }
      // Serialize description to ID if it's an object
      if (payload.description && typeof payload.description === 'object') {
        payload.description = payload.description._id;
      }
      // If description is cleared, set to null
      if (!payload.description) {
        payload.description = null;
      }
      // Serialize jobSource to ID if it's an object (only super admin can change)
      if (payload.jobSource && typeof payload.jobSource === 'object') {
        payload.jobSource = payload.jobSource._id;
      }
      // If jobSource is cleared, set to null
      if (!payload.jobSource) {
        payload.jobSource = null;
      }
      // Serialize machines array to IDs only
      if (Array.isArray(payload.machines)) {
        payload.machines = payload.machines.map((m: any) => 
          typeof m === 'object' && m !== null ? m._id : m
        ).filter(Boolean);
        setJobMachineResolution(createResolvingMachineResolution(payload.machines));
        const machineResolution = await resolveCanonicalMachineSelections(payload.machines);
        setJobMachineResolution(machineResolution);
        const resolutionError = machineResolutionMessage(machineResolution);
        if (resolutionError || resolutionBlocksSubmission(machineResolution)) {
          setError(resolutionError || 'One or more selected machines could not be resolved safely.');
          setLoading(false);
          return;
        }
        payload.machines = machineResolution.machineIds;
        setJob((current) => ({
          ...current,
          machines: preserveMachineReferences(current.machines || [], machineResolution),
        }));
      }
      // Explicitly handle date fields - ensure undefined/null dates are sent as null to clear them
      const dateFields = ['startDate', 'registerDate', 'dateBooked', 'dateQuoted', 'poDate', 'invoiceDate'];
      dateFields.forEach(field => {
        if (payload[field] === undefined || payload[field] === null || payload[field] === '') {
          payload[field] = null;
        }
      });
      // Handle customer - serialize to ID if it's an object
      if (payload.customer && typeof payload.customer === 'object') {
        payload.customer = payload.customer._id;
      }
      // If customer is cleared, set to null
      if (!payload.customer) {
        payload.customer = null;
      }
      // If cash customer is set, clear regular customer
      if (payload.cashCustomer && payload.cashCustomer.trim()) {
        payload.customer = null;
      } else if (payload.customer) {
        payload.cashCustomer = null;
      }
      // Include validated, non-empty bookings and explicit cancellation requests
      payload.bookings = bookingsPayload;

      // Reps can only update a limited set of fields.
      // Keep the payload aligned with the backend enforcement, and show a clear warning
      // if the user attempted to change disallowed fields (e.g., Rep Code).
      const isRepUser = !isSuperAdmin && user?.role?.name?.toLowerCase?.() === 'rep';
      let repDisallowedChanges: string[] = [];
      if (isRepUser) {
        const repAllowedKeys = ['status', 'poDate', 'description', 'poNumber', 'feedback', 'machines'];

        // Fields that appear editable in the UI but are not allowed for reps.
        // We use this to give the user clear feedback rather than silently ignoring.
        const repWarnKeys = [
          'repCode',
          'adm',
          'rsrNumber',
          'oilSampleNumber',
          'storePack',
          'invNumber',
          'invoiceDate',
          'valueExVat',
          'branch',
          'customer',
          'cashCustomer',
          'techBooked',
          'bookings',
          'jobSource',
          'dateQuoted',
          'startDate',
          'registerDate',
          'dateBooked',
        ];

        const toComparable = (value: any) => {
          if (value === null || value === undefined) return value;
          if (Array.isArray(value)) {
            return value
              .map((v) => (typeof v === 'object' && v !== null ? (v._id ?? v.id ?? v) : v))
              .filter((v) => v !== undefined);
          }
          if (typeof value === 'object') {
            return value._id ?? value.id ?? value;
          }
          return value;
        };

        if (originalJobBeforeEdit) {
          repDisallowedChanges = repWarnKeys.filter((key) => {
            if (key === 'bookings') {
              const beforePayload = buildBookingsSavePayload(createBookingDraftsFromJob(originalJobBeforeEdit.bookings));
              return JSON.stringify(beforePayload) !== JSON.stringify(bookingsPayload);
            }
            const before = toComparable((originalJobBeforeEdit as any)[key]);
            const after = toComparable((job as any)[key]);
            return JSON.stringify(before) !== JSON.stringify(after);
          });
        }

        const repPayload: any = {};
        repAllowedKeys.forEach((key) => {
          if (payload[key] !== undefined) repPayload[key] = payload[key];
        });

        // If they only changed disallowed fields, don't call the API.
        if (Object.keys(repPayload).length === 0 && repDisallowedChanges.length > 0) {
          const displayNames = repDisallowedChanges
            .map((k) => (k === 'repCode' ? 'Rep Code' : k))
            .join(', ');
          setError(
            `❌ No Access\n\nYou don't have access to change: ${displayNames}.\n\nReps can only update: Status, PO Date, Description, PO Number, Feedback, and Machines.`
          );
          return;
        }

        payload = repPayload;
      }

      const response = await updateJob(job._id, payload);
      
      // Update local job state with the response which includes bookings
      if (response?.job) {
        const normalizedJob = normalizeJob(response.job);
        if (!normalizedJob.bookings) {
          normalizedJob.bookings = [];
        }
        setJob(normalizedJob);
      }
      
      setIsEditing(false);
      setInvalidDates({});
      setMissing([]);
      setOriginalJobBeforeEdit(null);
      setBookingDrafts([]);
      setBookingErrors({});
      setCancelBookingPrompt(null);
      onUpdate();

      // Show a post-save warning if the rep tried to change disallowed fields.
      if (isRepUser && repDisallowedChanges.length > 0) {
        const displayNames = repDisallowedChanges
          .map((k) => (k === 'repCode' ? 'Rep Code' : k))
          .join(', ');
        setError(
          `ℹ️ Some changes were not saved\n\nYou don't have access to change: ${displayNames}.\n\nReps can only update: Status, PO Date, Description, PO Number, Feedback, and Machines.`
        );
      }
    } catch (err: any) {
      // Parse error message for better user feedback
      const problem = describeFailure(err, { user: user?.id, action: 'Save job', job: job.jobNumber, branch: job.branch?.name });
      setFailure(problem);
      if (problem.message) { setError(problem.message); return; }
      const errorMsg = err.message || 'Failed to update job';
      const details = err?.details as {
        field?: BookingFieldKey;
        bookingIndex?: number;
        bookingNumber?: number;
        bookingId?: string;
      } | undefined;

      if (details?.field && (typeof details.bookingIndex === 'number' || details.bookingId)) {
        const activeNonEmpty = bookingDrafts.filter(
          (d) =>
            !d.pendingCancel &&
            (Boolean(d.bookingId) || Boolean(d.technicianId.trim() || d.startDate.trim() || d.endDate.trim())),
        );
        const matchedDraft =
          (details.bookingId ? activeNonEmpty.find((d) => d.bookingId === details.bookingId) : undefined) ||
          (typeof details.bookingIndex === 'number' ? activeNonEmpty[details.bookingIndex] : undefined);
        if (matchedDraft) {
          const bookingNumber = getActiveBookingDrafts(bookingDrafts).indexOf(matchedDraft) + 1;
          const message = errorMsg.replace(/Booking \d+/g, 'Booking ' + bookingNumber);
          setBookingErrors({
            [matchedDraft.clientKey]: [{
              clientKey: matchedDraft.clientKey,
              bookingIndex: details.bookingIndex ?? 0,
              bookingNumber,
              field: details.field,
              message,
            }],
          });
          focusBookingField(matchedDraft.clientKey, details.field);
          setError(message);
          return;
        }
      }
      
      // Check if it's a duplicate job number error from backend
      if (errorMsg.includes('duplicate') && errorMsg.includes('jobNumber')) {
        const jobNum = job.jobNumber?.trim().toUpperCase() || '';
        setError(`❌ Duplicate Job Number\n\nJob number "${jobNum}" already exists in the system.\n\nPlease enter a different job number.`);
      } 
      // Check for other validation errors
      else if (errorMsg.toLowerCase().includes('required')) {
        setError(`❌ Missing Required Information\n\n${errorMsg}\n\nPlease fill in all required fields and try again.`);
      }
      // Generic error
      else {
        setError(`❌ Error Updating Job\n\n${errorMsg}`);
      }
    } finally {
      setLoading(false);
    }
  }

  function formatDate(date: string | Date | undefined): string {
    if (!date) return '-';
    const d = typeof date === 'string' ? new Date(date) : date;
    return d.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
  }

  function formatDateTime(date: string | Date | undefined): string {
    if (!date) return '-';
    const d = typeof date === 'string' ? new Date(date) : date;
    return d.toLocaleString('en-US', { 
      year: 'numeric', 
      month: 'short', 
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  }

  // Allow editing for anyone with jobs.update (reps included)
  const canEdit = isSuperAdmin || hasPermission('jobs.update');

  // Debug logging
  useEffect(() => {
    console.log('LeadDetails - isAdmin:', isAdmin, 'isSuperAdmin:', isSuperAdmin, 'canEdit:', canEdit, 'isEditing:', isEditing);
  }, [isAdmin, isSuperAdmin, canEdit, isEditing]);

  return (
    <>
      {error && <FormProblem title={'Job ' + job.jobNumber} message={error} failure={failure}
        validation={validation} close={() => { setError(''); setFailure(undefined); setValidation(false); }} />}

      <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-50 p-4" onClick={onClose}>
        <div className="bg-white rounded-2xl shadow-2xl max-w-5xl w-full max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="sticky top-0 bg-gradient-to-r from-[#0969a9] to-[#0a7bc4] text-white p-6 rounded-t-2xl z-10">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-2xl font-bold mb-1">{job.jobNumber}</h3>
              {job.inspectionId ? (
                <button
                  type="button"
                  className="mt-2 rounded bg-white/20 px-3 py-1 text-sm font-semibold"
                  onClick={() => void openInspectionPrint(job.inspectionId as string)}
                >
                  Open printable inspection report
                </button>
              ) : null}
              <p className="text-white/90 text-sm">Job Details</p>
            </div>
            <div className="flex items-center gap-2">
              {canEdit && (
                <>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      if (isEditing) {
                        handleSave();
                      } else {
                        startEditing();
                      }
                    }}
                    disabled={loading}
                    className="px-4 py-2 bg-white/20 hover:bg-white/30 rounded-lg transition-all flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed font-bold text-[14px] uppercase"
                    type="button"
                  >
                    {isEditing ? (
                      <>
                        <Save className="w-4 h-4" />
                        {loading ? 'SAVING...' : 'SAVE'}
                      </>
                    ) : (
                      <>
                        <Edit className="w-4 h-4" />
                        EDIT
                      </>
                    )}
                  </button>
                  {isEditing && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        cancelEditing();
                      }}
                      className="px-4 py-2 bg-white/20 hover:bg-white/30 rounded-lg transition-all font-bold text-[14px] uppercase"
                      type="button"
                    >
                      CANCEL
                    </button>
                  )}
                </>
              )}
              <button 
                onClick={(e) => {
                  e.stopPropagation();
                  onClose();
                }} 
                className="p-2 hover:bg-white/20 rounded-lg transition-all"
                type="button"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>
        </div>

        {followUpReminder?.followUpLevel && (
          <div className={`mx-6 mt-4 p-4 border rounded-lg flex flex-col md:flex-row md:items-center md:justify-between gap-4 ${
            followUpReminder.followUpLevel >= 7 
              ? 'bg-red-50 border-red-200' 
              : 'bg-amber-50 border-amber-200'
          }`}>
            <div>
              {/* Follow-up levels 1-6 */}
              {followUpReminder.followUpLevel >= 1 && followUpReminder.followUpLevel <= 6 && (
                <>
                  <p className="text-sm font-semibold text-amber-900 flex items-center gap-1">
                    Follow-up {followUpReminder.followUpLevel} {followUpReminder.isOverdue ? 'is overdue' : 'is due soon'}.
                    <HelpIcon 
                      content={helpContent.followUps.overview}
                      size="sm"
                    />
                  </p>
                  <p className="text-sm text-amber-800 mt-1">
                    Expected next status: {followUpReminder.expectedNextStatus}. Days in current stage: {followUpReminder.daysInStatus}.
                  </p>
                </>
              )}
              
              {/* Level 7: Refresh or Cancel option */}
              {followUpReminder.followUpLevel === 7 && (
                <>
                  <p className="text-sm font-semibold text-red-900">
                    ⚠️ All follow-ups completed. {followUpReminder.isOverdue ? 'Action required!' : 'Action needed soon.'}
                  </p>
                  <p className="text-sm text-red-800 mt-1">
                    Quote refresh {(followUpReminder.quoteRefreshCount || 0) + 1} of 3. 
                    {' '}You can refresh the quote to restart follow-ups or cancel the quotation.
                  </p>
                </>
              )}
              
              {/* Level 8: Cancel only (after 3 refreshes) */}
              {followUpReminder.followUpLevel === 8 && (
                <>
                  <p className="text-sm font-semibold text-red-900">
                    🚨 Maximum quote refreshes reached ({followUpReminder.quoteRefreshCount || 3}/3).
                  </p>
                  <p className="text-sm text-red-800 mt-1">
                    The quotation must now be cancelled. This will notify the Super Admin.
                  </p>
                </>
              )}
            </div>
            
            <div className="flex flex-wrap gap-2">
              {/* Follow-up buttons for levels 1-6 */}
              {followUpReminder.followUpLevel >= 1 && followUpReminder.followUpLevel <= 6 && (
                <button
                  type="button"
                  onClick={() => handleFollowUpCompletion(followUpReminder.followUpLevel!)}
                  disabled={followUpSubmitting}
                  className="px-4 py-2 bg-amber-600 text-white rounded-lg hover:bg-amber-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {followUpSubmitting && activeFollowUpLevel === followUpReminder.followUpLevel 
                    ? 'Saving…' 
                    : `Follow Up ${followUpReminder.followUpLevel}`}
                </button>
              )}
              
              {/* Level 7: Show both Refresh and Cancel buttons */}
              {followUpReminder.followUpLevel === 7 && (
                <>
                  <button
                    type="button"
                    onClick={handleQuoteRefresh}
                    disabled={followUpSubmitting}
                    className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {followUpSubmitting && activeFollowUpLevel === 7 ? 'Refreshing…' : '🔄 Refresh Quote'}
                  </button>
                  <button
                    type="button"
                    onClick={handleCancelQuotation}
                    disabled={followUpSubmitting}
                    className="px-4 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {followUpSubmitting && activeFollowUpLevel === 8 ? 'Cancelling…' : '❌ Cancel Quotation'}
                  </button>
                </>
              )}
              
              {/* Level 8: Only Cancel button */}
              {followUpReminder.followUpLevel === 8 && (
                <button
                  type="button"
                  onClick={handleCancelQuotation}
                  disabled={followUpSubmitting}
                  className="px-4 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {followUpSubmitting && activeFollowUpLevel === 8 ? 'Cancelling…' : '❌ Cancel Quotation'}
                </button>
              )}
            </div>
          </div>
        )}

        {/* Status-based follow-up reminder (Await PO, Register, Parts In Stock, etc.) */}
        {followUpReminder?.reminderType === 'status_followup' && (
          <div className={`mx-6 mt-4 p-4 border rounded-lg flex flex-col md:flex-row md:items-center md:justify-between gap-4 ${
            followUpReminder.isOverdue ? 'bg-orange-50 border-orange-200' : 'bg-amber-50 border-amber-200'
          }`}>
            <div>
              <p className={`text-sm font-semibold flex items-center gap-1 ${followUpReminder.isOverdue ? 'text-orange-900' : 'text-amber-900'}`}>
                📞 Follow-up required for "{followUpReminder.currentStatus}"
                <HelpIcon 
                  content={helpContent.followUps.statusFollowUp}
                  size="sm"
                />
                {followUpReminder.statusFollowUpCount && followUpReminder.statusFollowUpCount > 0 && (
                  <span className="ml-2 text-xs bg-orange-200 text-orange-800 px-2 py-0.5 rounded-full">
                    Follow-up #{followUpReminder.statusFollowUpCount + 1}
                  </span>
                )}
              </p>
              <p className={`text-sm mt-1 ${followUpReminder.isOverdue ? 'text-orange-800' : 'text-amber-800'}`}>
                {followUpReminder.isOverdue 
                  ? `Overdue by ${followUpReminder.daysOverdue} day(s). ` 
                  : `Due soon. `}
                Days since last action: {followUpReminder.daysInStatus}. 
                Interval: every {followUpReminder.maxDaysAllowed} days.
              </p>
            </div>
            
            <button
              type="button"
              onClick={() => setShowStatusFollowUpModal(true)}
              disabled={followUpSubmitting}
              className={`px-4 py-2 text-white rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed font-bold text-[14px] ${
                followUpReminder.isOverdue 
                  ? 'bg-orange-600 hover:bg-orange-700' 
                  : 'bg-amber-600 hover:bg-amber-700'
              }`}
            >
              {followUpSubmitting ? 'SAVING…' : '📝 Record Follow-up'}
            </button>
          </div>
        )}

        {/* Status Follow-up Modal */}
        {showStatusFollowUpModal && (
          <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
            <div className="bg-white rounded-xl shadow-xl max-w-md w-full mx-4 p-6">
              <h3 className="text-lg font-bold text-slate-900 mb-4">
                Record Follow-up for "{followUpReminder?.currentStatus}"
              </h3>
              <p className="text-sm text-slate-600 mb-4">
                This is follow-up #{(job.statusFollowUpCount || 0) + 1}. 
                Please enter notes about your conversation or action taken.
              </p>
              
              <textarea
                value={statusFollowUpNotes}
                onChange={(e) => setStatusFollowUpNotes(e.target.value)}
                placeholder="e.g., Called customer, they will send PO by end of week..."
                className="w-full h-32 px-4 py-3 border border-gray-300 rounded-xl focus:ring-2 focus:ring-ars-primary focus:border-transparent text-[15px] resize-none"
                autoFocus
              />
              
              <div className="flex justify-end gap-3 mt-4">
                <button
                  type="button"
                  onClick={() => {
                    setShowStatusFollowUpModal(false);
                    setStatusFollowUpNotes('');
                  }}
                  className="px-4 py-2 text-slate-600 hover:text-slate-800 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleStatusFollowUp}
                  disabled={followUpSubmitting || !statusFollowUpNotes.trim()}
                  className="px-4 py-2 bg-ars-primary text-white rounded-lg hover:bg-ars-primary/90 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {followUpSubmitting ? 'Saving…' : 'Save Follow-up'}
                </button>
              </div>
            </div>
          </div>
        )}

        <div className="p-6 space-y-6">
          {job.salesRequestData?.requestNumber && (
            <OriginatingRfqPanel
              job={job}
              onJobUpdated={(next) => setJob(normalizeJob(next))}
            />
          )}
          {/* Basic Information */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="space-y-4">
              <h3 className="text-lg font-bold text-slate-900 border-b border-slate-200 pb-2">Basic Information</h3>

              <div className="space-y-3">
                <div>
                  <label className="block text-[14px] font-semibold text-slate-900 mb-2">Status</label>
                  {isEditing ? (
                    <select
                      value={job.status?._id || ''}
                      onChange={(e) => {
                        const status = statuses.find(s => s._id === e.target.value);
                        setJob({
                          ...job,
                          status: status ? { _id: status._id, name: status.name, sortOrder: status.sortOrder } : undefined,
                        });
                      }}
                      style={{ fontSize: '15px' }}
                      className="w-full px-4 py-3 border border-gray-300 rounded-[8px] focus:ring-2 focus:ring-ars-primary focus:border-transparent"
                    >
                      <option value="">Select Status</option>
                      {statuses.map((status) => (
                        <option key={status._id} value={status._id}>
                          {status.name}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <div className="px-4 py-3 bg-gray-50 rounded-[8px]">
                      <span className="text-ars-heading text-[15px]">{job.status?.name || '-'}</span>
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-[14px] font-semibold text-slate-900 mb-2">Branch</label>
                  {isEditing ? (
                    <select
                      value={job.branch?._id || ''}
                      onChange={(e) => {
                        const branch = branches.find(b => b._id === e.target.value);
                        if (branch) {
                          setJob({ ...job, branch: { _id: branch._id, name: branch.name } });
                        }
                      }}
                      style={{ fontSize: '15px' }} className="w-full px-4 py-3 border border-gray-300 rounded-[8px] focus:ring-2 focus:ring-ars-primary focus:border-transparent"
                    >
                      {branches.map((branch) => (
                        <option key={branch._id} value={branch._id}>
                          {branch.name}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <div className="px-4 py-3 bg-gray-50 rounded-[8px]">
                      <span className="text-ars-heading text-[15px]">{job.branch?.name || '-'}</span>
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-[14px] font-semibold text-slate-900 mb-2">Customer</label>
                  {isEditing && (isAdmin || isSuperAdmin) ? (
                    <select
                      value={job.customer && typeof job.customer === 'object' ? job.customer._id : ''}
                      onChange={(e) => handleCustomerSelect(e.target.value)}
                      style={{ fontSize: '15px' }} className="w-full px-4 py-3 border border-gray-300 rounded-[8px] focus:ring-2 focus:ring-ars-primary focus:border-transparent"
                    >
                      <option value="">Select Customer</option>
                      {(() => {
                        const retained = originalJobBeforeEdit?.customer && typeof originalJobBeforeEdit.customer === 'object'
                          ? originalJobBeforeEdit.customer
                          : null;
                        if (!retained || customers.some((customer) => customer._id === retained._id)) return null;
                        const archived = retained.isActive === false || customers.length > 0;
                        return (
                          <option value={retained._id}>
                            {retained.name}{archived ? ' (Archived)' : ''}
                          </option>
                        );
                      })()}
                      {customers && customers.length > 0 ? (
                        customers.map((customer) => (
                          <option key={customer._id} value={customer._id}>
                            {customer.name}
                          </option>
                        ))
                      ) : (
                        <option value="" disabled>Loading customers...</option>
                      )}
                    </select>
                  ) : (
                    <div className="px-4 py-3 bg-gray-50 rounded-[8px]">
                      <span className="text-ars-heading text-[15px]">{job.customer?.name || '-'}{job.customer?.isActive === false ? ' (Archived)' : ''}</span>
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-[14px] font-semibold text-slate-900 mb-2">Cash Customer</label>
                  {isEditing ? (
                    <input
                      type="text"
                      value={job.cashCustomer || ''}
                      onChange={(e) => {
                        const newValue = e.target.value;
                        setJob({ 
                          ...job, 
                          cashCustomer: newValue,
                          customer: newValue.trim() ? undefined : job.customer, // Clear regular customer if cash customer is set
                          machines: newValue.trim() ? [] : job.machines // Clear machines if switching to cash customer
                        });
                      }}
                      style={{ fontSize: '15px' }} className="w-full px-4 py-3 border border-gray-300 rounded-[8px] focus:ring-2 focus:ring-ars-primary focus:border-transparent"
                      placeholder="Enter cash customer name"
                    />
                  ) : (
                    <div className="px-4 py-3 bg-gray-50 rounded-[8px]">
                      <span className="text-ars-heading text-[15px]">{job.cashCustomer || '-'}</span>
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-[14px] font-semibold text-slate-900 mb-2">Notes (Site/Location)</label>
                  {isEditing ? (
                    <input
                      type="text"
                      value={job.notes || ''}
                      onChange={(e) => setJob({ ...job, notes: e.target.value })}
                      maxLength={50}
                      style={{ fontSize: '15px' }} className="w-full px-4 py-3 border border-gray-300 rounded-[8px] focus:ring-2 focus:ring-ars-primary focus:border-transparent"
                      placeholder="e.g. Sandton Branch"
                    />
                  ) : (
                    <div className="px-4 py-3 bg-gray-50 rounded-[8px]">
                      <span className="text-ars-heading text-[15px]">{job.notes || '-'}</span>
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-[14px] font-semibold text-slate-900 mb-2">Admin (ADM)</label>
                  {isEditing ? (
                    adminCodes.length > 0 ? (
                      <select
                        value={job.adm || ''}
                        onChange={(e) => setJob({ ...job, adm: e.target.value })}
                        style={{ fontSize: '15px' }} className="w-full px-4 py-3 border border-gray-300 rounded-[8px] focus:ring-2 focus:ring-ars-primary focus:border-transparent"
                      >
                        <option value="">Select Admin</option>
                        {adminCodes.map((code) => (
                          <option key={code} value={code}>
                            {code}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        type="text"
                        value={job.adm || ''}
                        onChange={(e) => setJob({ ...job, adm: e.target.value })}
                        style={{ fontSize: '15px' }} className="w-full px-4 py-3 border border-gray-300 rounded-[8px] focus:ring-2 focus:ring-ars-primary focus:border-transparent"
                        placeholder="Enter admin code"
                      />
                    )
                  ) : (
                    <div className="px-4 py-3 bg-gray-50 rounded-[8px]">
                      <span className="text-ars-heading text-[15px]">{job.adm || '-'}</span>
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-[14px] font-semibold text-slate-900 mb-2">Assisting Admin (ADM)</label>
                  {isEditing ? (
                    adminCodes.length > 0 ? (
                      <select
                        value={job.assistingAdm || ''}
                        onChange={(e) => setJob({ ...job, assistingAdm: e.target.value })}
                        style={{ fontSize: '15px' }} className="w-full px-4 py-3 border border-gray-300 rounded-[8px] focus:ring-2 focus:ring-ars-primary focus:border-transparent"
                      >
                        <option value="">Select Admin</option>
                        {adminCodes.map((code) => (
                          <option key={code} value={code}>
                            {code}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        type="text"
                        value={job.assistingAdm || ''}
                        onChange={(e) => setJob({ ...job, assistingAdm: e.target.value })}
                        style={{ fontSize: '15px' }} className="w-full px-4 py-3 border border-gray-300 rounded-[8px] focus:ring-2 focus:ring-ars-primary focus:border-transparent"
                        placeholder="Enter assisting admin code"
                      />
                    )
                  ) : (
                    <div className="px-4 py-3 bg-gray-50 rounded-[8px]">
                      <span className="text-ars-heading text-[15px]">{job.assistingAdm || '-'}</span>
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-[14px] font-semibold text-slate-900 mb-2">Value (ex VAT)</label>
                  {isEditing ? (
                    <input
                      type="number"
                      step="0.01"
                      value={job.valueExVat || ''}
                      onChange={(e) => setJob({ ...job, valueExVat: parseFloat(e.target.value) || undefined })}
                      style={{ fontSize: '15px' }} className="w-full px-4 py-3 border border-gray-300 rounded-[8px] focus:ring-2 focus:ring-ars-primary focus:border-transparent"
                    />
                  ) : (
                    <div className="px-4 py-3 bg-gray-50 rounded-[8px]">
                      <span className="text-ars-heading font-medium">{job.valueExVat ? `R${job.valueExVat.toLocaleString()}` : '-'}</span>
                    </div>
                  )}
                </div>

                <div className="scroll-mt-28">
                  <label className="block text-[14px] font-semibold text-slate-900 mb-2 scroll-mt-28">Technician Bookings</label>
                  {technicianProblem && (
                    <div role="alert" className="mb-3 rounded border border-red-400 bg-red-50 p-3 text-sm text-red-900">
                      The technician list could not load. Try again before changing a booking.
                      <button type="button" className="ml-2 underline" onClick={loadTechnicians}>Retry</button>
                      <button type="button" className="ml-2 underline" onClick={() => {
                        setFailure(technicianProblem);
                        setError('The technician list could not load. Close this message and choose Retry under Technician Bookings.');
                      }}>Show details</button>
                    </div>
                  )}
                  {isEditing ? (
                    <div className="space-y-3">
                      {getActiveBookingDrafts(bookingDrafts).map((booking, idx) => {
                        const rowError = bookingErrors[booking.clientKey];
                        const techErr = rowError?.some(item => item.field === 'technician');
                        const startErr = rowError?.some(item => item.field === 'startDate');
                        const endErr = rowError?.some(item => item.field === 'endDate');
                        const isSavedBooking = Boolean(booking.bookingId);
                        const hasInactiveSavedTech =
                          Boolean(booking.technicianId) &&
                          !technicians.some((t) => t._id === booking.technicianId);

                        return (
                          <div
                            key={booking.clientKey}
                            className={`p-3 rounded-[10px] border space-y-2.5 ${
                              rowError ? 'border-red-400 bg-red-50/40' : 'border-slate-200 bg-slate-50/60'
                            }`}
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                                Booking {idx + 1}
                                {isSavedBooking ? '' : ' (New)'}
                              </span>
                              {isSavedBooking ? (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    setCancelBookingPrompt(booking);
                                  }}
                                  className="px-3 py-1.5 text-red-700 bg-red-50 hover:bg-red-100 border border-red-300 rounded-[8px] text-xs font-semibold transition-colors cursor-pointer"
                                >
                                  Cancel Booking
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    setBookingDrafts((prev) =>
                                      prev.filter((d) => d.clientKey !== booking.clientKey),
                                    );
                                    clearBookingError(booking.clientKey);
                                  }}
                                  className="px-3 py-1.5 text-red-600 hover:bg-red-50 rounded-[8px] text-xs font-semibold transition-colors cursor-pointer"
                                >
                                  Remove
                                </button>
                              )}
                            </div>

                            <div className="flex flex-col sm:flex-row sm:items-center gap-2 flex-wrap">
                              <select
                                ref={(el) => {
                                  bookingFieldRefs.current[`${booking.clientKey}:technician`] = el;
                                }}
                                aria-label={`Technician for Booking ${idx + 1}`}
                                aria-invalid={techErr || undefined}
                                value={booking.technicianId || ''}
                                onChange={(e) => updateDraftTechnician(booking.clientKey, e.target.value)}
                                onClick={(e) => e.stopPropagation()}
                                onFocus={(e) => e.stopPropagation()}
                                style={{ fontSize: '15px' }}
                                className={`px-3 py-2 border rounded-[8px] bg-white min-w-[180px] flex-1 ${
                                  techErr
                                    ? 'border-red-500 ring-2 ring-red-200'
                                    : 'border-gray-300 focus:ring-2 focus:ring-ars-primary focus:border-transparent'
                                }`}
                              >
                                <option value="">Select Technician</option>
                                {hasInactiveSavedTech && (
                                  <option value={booking.technicianId}>
                                    {booking.technicianName || 'Previous Technician'} (Inactive)
                                  </option>
                                )}
                                {technicians.map((tech) => (
                                  <option key={tech._id} value={tech._id}>
                                    {tech.name}
                                  </option>
                                ))}
                              </select>

                              <div className="flex items-center gap-2 flex-wrap">
                                <div className="flex items-center gap-1.5">
                                  <label className="text-xs font-medium text-gray-600 flex-shrink-0">From:</label>
                                  <SmartDateInput
                                    inputRef={(el) => {
                                      bookingFieldRefs.current[`${booking.clientKey}:startDate`] = el;
                                    }}
                                    ariaLabel={`From date for Booking ${idx + 1}`}
                                    ariaInvalid={startErr}
                                    value={booking.startDate}
                                    onChange={(e) => updateDraftFromDate(booking.clientKey, e.target.value)}
                                    onInvalidChange={(invalid) =>
                                      markDraftDateInvalid(booking.clientKey, 'startDate', invalid)
                                    }
                                    wrapperClassName="relative w-40"
                                    style={{ fontSize: '15px' }}
                                    className={`w-full px-3 py-2 border rounded-[8px] bg-white ${
                                      startErr
                                        ? 'border-red-500 ring-2 ring-red-200'
                                        : 'border-gray-300 focus:ring-2 focus:ring-ars-primary focus:border-transparent'
                                    }`}
                                  />
                                </div>

                                <div className="flex items-center gap-1.5">
                                  <label className="text-xs font-medium text-gray-600 flex-shrink-0">To:</label>
                                  <SmartDateInput
                                    inputRef={(el) => {
                                      bookingFieldRefs.current[`${booking.clientKey}:endDate`] = el;
                                    }}
                                    ariaLabel={`To date for Booking ${idx + 1}`}
                                    ariaInvalid={endErr}
                                    value={booking.endDate}
                                    onChange={(e) => updateDraftToDate(booking.clientKey, e.target.value)}
                                    onInvalidChange={(invalid) =>
                                      markDraftDateInvalid(booking.clientKey, 'endDate', invalid)
                                    }
                                    wrapperClassName="relative w-40"
                                    style={{ fontSize: '15px' }}
                                    className={`w-full px-3 py-2 border rounded-[8px] bg-white ${
                                      endErr
                                        ? 'border-red-500 ring-2 ring-red-200'
                                        : 'border-gray-300 focus:ring-2 focus:ring-ars-primary focus:border-transparent'
                                    }`}
                                  />
                                </div>
                              </div>
                            </div>

                            {rowError && (
                              <p role="alert" className="text-xs font-medium text-red-700">
                                {rowError.map(item => <span className="block" key={item.field}>{item.message}</span>)}
                              </p>
                            )}
                          </div>
                        );
                      })}

                      {getPendingCancelDrafts(bookingDrafts).length > 0 && (
                        <div className="space-y-2 pt-1">
                          {getPendingCancelDrafts(bookingDrafts).map((cancelled) => (
                            <div
                              key={cancelled.clientKey}
                              className="p-3 rounded-[10px] border border-amber-300 bg-amber-50 flex flex-wrap items-center justify-between gap-2"
                            >
                              <div className="text-sm text-amber-950">
                                <span className="line-through font-medium">
                                  {resolveBookingTechnicianName(cancelled)} —{' '}
                                  {formatBookingDateRangeLabel(cancelled.startDate, cancelled.endDate)}
                                </span>
                                <p className="text-xs text-amber-800 mt-0.5">
                                  Pending cancellation — takes effect when you click Save.
                                </p>
                              </div>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  undoPendingCancelBooking(cancelled.clientKey);
                                }}
                                className="px-3 py-1.5 bg-white border border-amber-400 text-amber-900 hover:bg-amber-100 rounded-[8px] text-xs font-semibold transition-colors cursor-pointer"
                              >
                                Keep Booking
                              </button>
                            </div>
                          ))}
                        </div>
                      )}

                      <button
                        type="button"
                        onClick={() => {
                          setBookingDrafts((prev) => [...prev, createEmptyBookingDraft()]);
                        }}
                        className="px-4 py-2 bg-blue-600 text-white rounded-[8px] hover:bg-blue-700 transition-colors text-sm font-medium"
                      >
                        Add Booking
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <div className="px-4 py-3 bg-gray-50 rounded-[8px]">
                        {(job.bookings || []).length > 0 ? (
                          <ul className="space-y-1">
                            {job.bookings?.map((booking, idx) => {
                              const tech = technicians.find((t) => t._id === booking.technicianId);
                              const techName = tech?.name || booking.technicianName || 'Unknown';
                              return (
                                <li key={booking.bookingId || idx} className="text-ars-heading">
                                  <span className="font-medium">{techName}</span> -{' '}
                                  {formatBookingDateRangeLabel(booking.startDate, booking.endDate)}
                                </li>
                              );
                            })}
                          </ul>
                        ) : (
                          <span className="text-ars-heading">No bookings</span>
                        )}
                      </div>

                      {(job.cancelledBookings || []).length > 0 && (
                        <div className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-[8px]">
                          <button
                            type="button"
                            onClick={() => setShowCancelledBookings((prev) => !prev)}
                            className="flex items-center justify-between w-full text-xs font-semibold text-slate-600 hover:text-slate-900"
                          >
                            <span>
                              Cancelled booking history ({job.cancelledBookings?.length})
                            </span>
                            {showCancelledBookings ? (
                              <ChevronUp className="w-4 h-4" />
                            ) : (
                              <ChevronDown className="w-4 h-4" />
                            )}
                          </button>
                          {showCancelledBookings && (
                            <ul className="mt-2 space-y-1.5 border-t border-slate-200 pt-2">
                              {job.cancelledBookings?.map((cb) => (
                                <li key={cb.bookingId} className="text-xs text-slate-600">
                                  <span className="font-medium text-slate-700">
                                    {cb.technicianName || 'Unknown Technician'}
                                  </span>{' '}
                                  ({formatBookingDateRangeLabel(cb.startDate, cb.endDate)}) — Cancelled
                                  {cb.cancelledByName ? ` by ${cb.cancelledByName}` : ''}
                                  {cb.cancelledAt ? ` on ${formatDateTime(cb.cancelledAt)}` : ''}
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className="space-y-4">
              <h3 className="text-lg font-bold text-slate-900 border-b border-slate-200 pb-2">Dates</h3>

              <div className="space-y-3">
                <div>
                  <label className="block text-[14px] font-semibold text-slate-900 mb-2">Start Date</label>
                  {isEditing ? (
                    <SmartDateInput {...dateProps('startDate')}
                      value={job.startDate ? (typeof job.startDate === 'string' ? job.startDate.split('T')[0] : new Date(job.startDate).toISOString().split('T')[0]) : ''}
                      onChange={(e) => setJob({ ...job, startDate: e.target.value ? new Date(e.target.value).toISOString() : undefined })}
                      style={{ fontSize: '15px' }} className="w-full px-4 py-3 border border-gray-300 rounded-[8px] focus:ring-2 focus:ring-ars-primary focus:border-transparent"
                    />
                  ) : (
                    <div className="px-4 py-3 bg-gray-50 rounded-[8px]">
                      <span className="text-ars-heading text-[15px]">{formatDate(job.startDate)}</span>
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-[14px] font-semibold text-slate-900 mb-2">Date Quoted</label>
                  {isEditing ? (
                    <SmartDateInput {...dateProps('dateQuoted')}
                      value={job.dateQuoted ? (typeof job.dateQuoted === 'string' ? job.dateQuoted.split('T')[0] : new Date(job.dateQuoted).toISOString().split('T')[0]) : ''}
                      onChange={(e) => setJob({ ...job, dateQuoted: e.target.value ? new Date(e.target.value).toISOString() : undefined })}
                      style={{ fontSize: '15px' }} className="w-full px-4 py-3 border border-gray-300 rounded-[8px] focus:ring-2 focus:ring-ars-primary focus:border-transparent"
                    />
                  ) : (
                    <div className="px-4 py-3 bg-gray-50 rounded-[8px]">
                      <span className="text-ars-heading text-[15px]">{formatDate(job.dateQuoted)}</span>
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-[14px] font-semibold text-slate-900 mb-2">Register Date</label>
                  {isEditing ? (
                    <SmartDateInput {...dateProps('registerDate')}
                      value={job.registerDate ? (typeof job.registerDate === 'string' ? job.registerDate.split('T')[0] : new Date(job.registerDate).toISOString().split('T')[0]) : ''}
                      onChange={(e) => setJob({ ...job, registerDate: e.target.value ? new Date(e.target.value).toISOString() : undefined })}
                      style={{ fontSize: '15px' }} className="w-full px-4 py-3 border border-gray-300 rounded-[8px] focus:ring-2 focus:ring-ars-primary focus:border-transparent"
                    />
                  ) : (
                    <div className="px-4 py-3 bg-gray-50 rounded-[8px]">
                      <span className="text-ars-heading text-[15px]">{formatDate(job.registerDate)}</span>
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-[14px] font-semibold text-slate-900 mb-2">Date Booked</label>
                  {isEditing ? (
                    <SmartDateInput {...dateProps('dateBooked')}
                      value={job.dateBooked ? (typeof job.dateBooked === 'string' ? job.dateBooked.split('T')[0] : new Date(job.dateBooked).toISOString().split('T')[0]) : ''}
                      onChange={(e) => setJob({ ...job, dateBooked: e.target.value ? new Date(e.target.value).toISOString() : undefined })}
                      style={{ fontSize: '15px' }} className="w-full px-4 py-3 border border-gray-300 rounded-[8px] focus:ring-2 focus:ring-ars-primary focus:border-transparent"
                    />
                  ) : (
                    <div className="px-4 py-3 bg-gray-50 rounded-[8px]">
                      <span className="text-ars-heading text-[15px]">{formatDate(job.dateBooked)}</span>
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-[14px] font-semibold text-slate-900 mb-2">PO Date</label>
                  {isEditing ? (
                    <SmartDateInput {...dateProps('poDate')}
                      value={job.poDate ? (typeof job.poDate === 'string' ? job.poDate.split('T')[0] : new Date(job.poDate).toISOString().split('T')[0]) : ''}
                      onChange={(e) => setJob({ ...job, poDate: e.target.value ? new Date(e.target.value).toISOString() : undefined })}
                      style={{ fontSize: '15px' }} className="w-full px-4 py-3 border border-gray-300 rounded-[8px] focus:ring-2 focus:ring-ars-primary focus:border-transparent"
                    />
                  ) : (
                    <div className="px-4 py-3 bg-gray-50 rounded-[8px]">
                      <span className="text-ars-heading text-[15px]">{formatDate(job.poDate)}</span>
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-[14px] font-semibold text-slate-900 mb-2">Invoice Date</label>
                  {isEditing ? (
                    <SmartDateInput {...dateProps('invoiceDate')}
                      value={job.invoiceDate ? (typeof job.invoiceDate === 'string' ? job.invoiceDate.split('T')[0] : new Date(job.invoiceDate).toISOString().split('T')[0]) : ''}
                      onChange={(e) => setJob({ ...job, invoiceDate: e.target.value ? new Date(e.target.value).toISOString() : undefined })}
                      style={{ fontSize: '15px' }} className="w-full px-4 py-3 border border-gray-300 rounded-[8px] focus:ring-2 focus:ring-ars-primary focus:border-transparent"
                    />
                  ) : (
                    <div className="px-4 py-3 bg-gray-50 rounded-[8px]">
                      <span className="text-ars-heading text-[15px]">{formatDate(job.invoiceDate)}</span>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Additional Information */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="space-y-4">
              <h3 className="text-lg font-bold text-slate-900 border-b border-slate-200 pb-2">Additional Information</h3>

              <div className="space-y-3">
                <div>
                  <label className="block text-[14px] font-semibold text-slate-900 mb-2">Rep Code</label>
                  {isEditing ? (
                    <select
                      value={
                        typeof job.repCode === 'string'
                          ? job.repCode
                          : job.repCode?._id || ''
                      }
                      onChange={(e) => {
                        const selectedId = e.target.value || '';
                        if (!selectedId) {
                          setJob({ ...job, repCode: undefined });
                          return;
                        }
                        const rep = repCodes.find((code) => code._id === selectedId);
                        setJob({
                          ...job,
                          repCode: rep
                            ? { _id: rep._id, code: rep.code }
                            : {
                                _id: selectedId,
                                code: '',
                              },
                        });
                      }}
                      style={{ fontSize: '15px' }} className="w-full px-4 py-3 border border-gray-300 rounded-[8px] focus:ring-2 focus:ring-ars-primary focus:border-transparent"
                    >
                      <option value="">Select Rep Code</option>
                      {repCodes.length > 0 ? (
                        repCodes
                          .filter((code) => code.isActive && code.dbStatus !== 'deleted')
                          .map((code) => (
                            <option key={code._id} value={code._id}>
                              {code.code} {code.description ? `- ${code.description}` : ''}
                            </option>
                          ))
                      ) : (
                        <option value="" disabled>
                          Loading rep codes...
                        </option>
                      )}
                    </select>
                  ) : (
                    <div className="px-4 py-3 bg-gray-50 rounded-[8px]">
                      <span className="text-ars-heading text-[15px]">{job.repCode?.code || '-'}</span>
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-[14px] font-semibold text-slate-900 mb-2">RSR #</label>
                  {isEditing ? (
                    <input
                      type="text"
                      value={job.rsrNumber || ''}
                      onChange={(e) => setJob({ ...job, rsrNumber: e.target.value })}
                      style={{ fontSize: '15px' }} className="w-full px-4 py-3 border border-gray-300 rounded-[8px] focus:ring-2 focus:ring-ars-primary focus:border-transparent"
                    />
                  ) : (
                    <div className="px-4 py-3 bg-gray-50 rounded-[8px]">
                      <span className="text-ars-heading text-[15px]">{job.rsrNumber || '-'}</span>
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-[14px] font-semibold text-slate-900 mb-2">PO Number</label>
                  {isEditing ? (
                    <input
                      type="text"
                      value={job.poNumber || ''}
                      onChange={(e) => setJob({ ...job, poNumber: e.target.value })}
                      style={{ fontSize: '15px' }} className="w-full px-4 py-3 border border-gray-300 rounded-[8px] focus:ring-2 focus:ring-ars-primary focus:border-transparent"
                    />
                  ) : (
                    <div className="px-4 py-3 bg-gray-50 rounded-[8px]">
                      <span className="text-ars-heading text-[15px]">{job.poNumber || '-'}</span>
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-[14px] font-semibold text-slate-900 mb-2">Oil Sample #</label>
                  {isEditing ? (
                    <input
                      type="text"
                      value={job.oilSampleNumber || ''}
                      onChange={(e) => setJob({ ...job, oilSampleNumber: e.target.value })}
                      style={{ fontSize: '15px' }} className="w-full px-4 py-3 border border-gray-300 rounded-[8px] focus:ring-2 focus:ring-ars-primary focus:border-transparent"
                    />
                  ) : (
                    <div className="px-4 py-3 bg-gray-50 rounded-[8px]">
                      <span className="text-ars-heading text-[15px]">{job.oilSampleNumber || '-'}</span>
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-[14px] font-semibold text-slate-900 mb-2">Store Pack</label>
                  {isEditing ? (
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={job.storePack || ''}
                        onChange={(e) => setJob({ ...job, storePack: e.target.value })}
                        style={{ fontSize: '15px' }} className="flex-1 px-4 py-3 border border-gray-300 rounded-[8px] focus:ring-2 focus:ring-ars-primary focus:border-transparent"
                        placeholder="Store Pack"
                      />
                      <SmartDateInput {...dateProps('storePackDate')}
                        value={job.storePackDate ? new Date(job.storePackDate).toISOString().split('T')[0] : ''}
                        onChange={(e) => setJob({ ...job, storePackDate: e.target.value || undefined })}
                        style={{ fontSize: '15px' }} className="w-40 px-3 py-3 border border-gray-300 rounded-[8px] focus:ring-2 focus:ring-ars-primary focus:border-transparent"
                      />
                    </div>
                  ) : (
                    <div className="px-4 py-3 bg-gray-50 rounded-[8px] flex items-center gap-2">
                      <span className="text-ars-heading text-[15px]">{job.storePack || '-'}</span>
                      {job.storePackDate && (
                        <span className="text-ars-body text-[13px]">({new Date(job.storePackDate).toLocaleDateString()})</span>
                      )}
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-[14px] font-semibold text-slate-900 mb-2">Inv #</label>
                  {isEditing ? (
                    <input
                      type="text"
                      value={job.invNumber || ''}
                      onChange={(e) => setJob({ ...job, invNumber: e.target.value })}
                      style={{ fontSize: '15px' }} className="w-full px-4 py-3 border border-gray-300 rounded-[8px] focus:ring-2 focus:ring-ars-primary focus:border-transparent"
                    />
                  ) : (
                    <div className="px-4 py-3 bg-gray-50 rounded-[8px]">
                      <span className="text-ars-heading text-[15px]">{job.invNumber || '-'}</span>
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className="space-y-4">
              <h3 className="text-lg font-bold text-slate-900 border-b border-slate-200 pb-2">Description & Feedback</h3>

              <div className="space-y-3">
                <div>
                  <label className="block text-[14px] font-semibold text-slate-900 mb-2">Description</label>
                  {isEditing && (isAdmin || isSuperAdmin) ? (
                    <select
                      value={job.description && typeof job.description === 'object' ? job.description._id : (typeof job.description === 'string' ? job.description : '')}
                      onChange={(e) => {
                        const selectedId = e.target.value || '';
                        if (!selectedId) {
                          setJob({ ...job, description: undefined });
                          return;
                        }
                        const selectedDescription = serviceDescriptions.find((desc) => desc._id === selectedId);
                        setJob({
                          ...job,
                          description: selectedDescription ? { _id: selectedDescription._id, name: selectedDescription.name } : undefined,
                        });
                      }}
                      style={{ fontSize: '15px' }} className="w-full px-4 py-3 border border-gray-300 rounded-[8px] focus:ring-2 focus:ring-ars-primary focus:border-transparent"
                    >
                      <option value="">Select Description</option>
                      {serviceDescriptions && serviceDescriptions.length > 0 ? (
                        serviceDescriptions.map((desc) => (
                          <option key={desc._id} value={desc._id}>
                            {desc.name}
                          </option>
                        ))
                      ) : (
                        <option value="" disabled>Loading descriptions...</option>
                      )}
                    </select>
                  ) : (
                    <div className="px-4 py-3 bg-gray-50 rounded-[8px]">
                      <span className="text-ars-heading text-[15px]">{typeof job.description === 'object' ? job.description?.name : '-'}</span>
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-[14px] font-semibold text-slate-900 mb-2">
                    Job Source
                    {!isSuperAdmin && job.jobSource && (
                      <span className="ml-2 text-xs text-gray-500 font-normal">(Read-only)</span>
                    )}
                  </label>
                  {isEditing && isSuperAdmin ? (
                    <select
                      value={job.jobSource && typeof job.jobSource === 'object' ? job.jobSource._id : (typeof job.jobSource === 'string' ? job.jobSource : '')}
                      onChange={(e) => {
                        const selectedId = e.target.value || '';
                        if (!selectedId) {
                          setJob({ ...job, jobSource: undefined });
                          return;
                        }
                        const selectedSource = jobSources.find((src) => src._id === selectedId);
                        setJob({
                          ...job,
                          jobSource: selectedSource ? { _id: selectedSource._id, name: selectedSource.name } : undefined,
                        });
                      }}
                      style={{ fontSize: '15px' }} className="w-full px-4 py-3 border border-gray-300 rounded-[8px] focus:ring-2 focus:ring-ars-primary focus:border-transparent"
                    >
                      <option value="">Select Job Source</option>
                      {jobSources && jobSources.length > 0 ? (
                        jobSources.map((src) => (
                          <option key={src._id} value={src._id}>
                            {src.name}
                          </option>
                        ))
                      ) : (
                        <option value="" disabled>Loading job sources...</option>
                      )}
                    </select>
                  ) : (
                    <div className="px-4 py-3 bg-gray-50 rounded-[8px]">
                      <span className="text-ars-heading text-[15px]">
                        {job.jobSource && typeof job.jobSource === 'object' ? job.jobSource.name : (typeof job.jobSource === 'string' ? job.jobSource : '-')}
                      </span>
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-[14px] font-semibold text-slate-900 mb-2">Feedback</label>
                  {isEditing ? (
                    <textarea
                      rows={6}
                      value={job.feedback || ''}
                      onChange={(e) => setJob({ ...job, feedback: e.target.value })}
                      style={{ fontSize: '15px' }} className="w-full px-4 py-3 border border-gray-300 rounded-[8px] focus:ring-2 focus:ring-ars-primary focus:border-transparent resize-none"
                      placeholder="Enter feedback..."
                    />
                  ) : (
                    <div className="px-4 py-3 bg-gray-50 rounded-[8px] min-h-[100px]">
                      <span className="text-ars-heading whitespace-pre-wrap">{job.feedback || '-'}</span>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Machines Section - Full Width Block */}
          {((job.customer && typeof job.customer === 'object' && job.customer._id) || (job.cashCustomer && job.cashCustomer.trim())) && (
            <div className="mt-6 space-y-4">
              <h3 className="text-lg font-bold text-slate-900 border-b border-slate-200 pb-2">Machines</h3>
              {isEditing ? (
                <div className="space-y-3">
                  {/* Display selected machines */}
                  {Array.isArray(job.machines) && job.machines.length > 0 && (
                    <div className="space-y-2 max-h-48 overflow-y-auto">
                      {job.machines.map((machineRef, index) => {
                        const machine = typeof machineRef === 'object' && machineRef !== null
                          ? machineRef
                          : machines.find(m => m._id === machineRef);
                        if (!machine) {
                          const originalMachineId = typeof machineRef === 'string' ? machineRef : machineRef?._id;
                          const resolution = entryForMachineReference(jobMachineResolution, machineRef);
                          const invalid = resolution?.status === 'UNRESOLVED_INVALID';
                          const resolving = resolution?.status === 'RESOLVING';
                          return (
                            <div key={originalMachineId || index} className="p-3 bg-amber-50 rounded-lg border border-amber-200 flex items-center justify-between gap-3">
                              <div className="min-w-0">
                                <div className="font-semibold text-amber-900">{invalid ? 'Invalid machine association' : resolving ? 'Resolving machine association' : 'Machine resolution failed; retry required'}</div>
                                <div className="text-xs text-amber-800 break-all">Stored machine ID: {originalMachineId}</div>
                              </div>
                              <button
                                type="button"
                                onClick={() => setJob({ ...job, machines: (job.machines || []).filter((entry) => (typeof entry === 'string' ? entry : entry._id) !== originalMachineId) })}
                                className="px-2 py-1 text-red-600 hover:bg-red-50 rounded transition-colors font-bold text-[14px] uppercase"
                              >
                                Unlink from job
                              </button>
                            </div>
                          );
                        }
                        
                        // Auto-detect service type from Make or machineType field if not explicitly set
                        const makeLC = (machine.make || '').toLowerCase();
                        const typeLC = (machine.machineType || '').toLowerCase();
                        const isDateBased = machine.serviceType === 'date' || 
                          (!machine.serviceType && (typeLC.includes('dryer') || typeLC.includes('blower') || typeLC.includes('vacuum') || makeLC.includes('dryer') || makeLC.includes('blower') || makeLC.includes('vacuum')));
                        const serviceInfo = isDateBased
                          ? `Next Service: ${machine.nextServiceDate ? new Date(machine.nextServiceDate).toLocaleDateString() : 'N/A'}`
                          : `Hours: ${machine.machineHours?.toLocaleString() || 0} • Next: ${machine.nextServiceHours?.toLocaleString() || 0}`;
                        
                        return (
                          <div key={machine._id || index} className="p-3 bg-gray-50 rounded-lg border border-gray-200 flex flex-wrap gap-2 items-center justify-between">
                            <div className="flex-1 min-w-0">
                              <div className="font-semibold text-ars-heading flex items-center gap-2">
                                {machine.make} {machine.model}
                                {isDateBased && (
                                  <span className="text-[10px] font-medium text-blue-700 bg-blue-100 px-1.5 py-0.5 rounded">DATE</span>
                                )}
                              </div>
                              <div className="text-xs text-ars-body mt-1">
                                Serial: {machine.serialNumber} • {serviceInfo}
                              </div>
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                              <select
                                aria-label={'Replace machine ' + machine.serialNumber}
                                className="max-w-[12rem] rounded border border-gray-300 p-2 text-sm text-ars-primary"
                                value=""
                                disabled={loading || !availableMachines.length}
                                onChange={e => replaceLink(index, machine, e.target.value)}
                              >
                                <option value="" disabled>{availableMachines.length ? 'Replace machine' : 'No other machines'}</option>
                                {availableMachines.map(m => (
                                  <option key={m._id} value={m._id}>
                                    {m.make} {m.model} - {m.serialNumber} {m.assetNumber}
                                  </option>
                                ))}
                              </select>
                              <button
                                type="button"
                                onClick={() => {
                                  const updatedMachines = job.machines?.filter((m) => {
                                    const mId = typeof m === 'object' && m !== null ? m._id : m;
                                    const refId = typeof machineRef === 'object' && machineRef !== null ? machineRef._id : machineRef;
                                    return mId !== refId;
                                  }) || [];
                                  setJob({ ...job, machines: updatedMachines });
                                }}
                                className="px-2 py-1 text-red-600 hover:bg-red-50 rounded transition-colors font-bold text-[14px] uppercase"
                              >
                                Unlink from job
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                  
                  {/* Add machine dropdown and button - Always visible */}
                  <div className="flex gap-2">
                    <select
                      value=""
                      aria-label="Add machine to job"
                      onChange={(e) => {
                        if (e.target.value) {
                          const currentMachines = Array.isArray(job.machines) ? job.machines : [];
                          const machineIds = currentMachines.map(m => typeof m === 'object' && m !== null ? m._id : m).filter(Boolean);
                          if (!machineIds.includes(e.target.value)) {
                            setJob({ ...job, machines: [...machineIds, e.target.value] });
                          }
                          e.target.value = '';
                        }
                      }}
                      className="flex-1 px-4 py-3 border border-gray-300 rounded-[8px] focus:ring-2 focus:ring-ars-primary focus:border-transparent bg-white"
                    >
                      <option value="">Select Machine to Add</option>
                      {availableMachines.map((machine) => (
                          <option key={machine._id} value={machine._id}>
                            {machine.make} {machine.model} - {machine.serialNumber} ({machine.machineHours} hrs)
                          </option>
                        ))}
                    </select>
                    <p className="text-sm text-ars-body" role="note">
                      Save applies these links to this job only. Unlinking keeps the machine and its history.
                      Use the Machines tab to create or edit a machine.
                    </p>
                  </div>
                  
                </div>
              ) : (
                <div className="space-y-2">
                  {Array.isArray(job.machines) && job.machines.length > 0 ? (
                    job.machines.map((machineRef, index) => {
                      const machine = typeof machineRef === 'object' && machineRef !== null
                        ? machineRef
                        : machines.find(m => m._id === machineRef);
                      if (!machine) {
                        const originalMachineId = typeof machineRef === 'string' ? machineRef : machineRef?._id;
                        const resolution = entryForMachineReference(jobMachineResolution, machineRef);
                        const invalid = resolution?.status === 'UNRESOLVED_INVALID';
                        const resolving = resolution?.status === 'RESOLVING';
                        return (
                          <div key={originalMachineId || index} className="px-4 py-3 bg-amber-50 rounded-[8px] border border-amber-200">
                            <div className="font-semibold text-amber-900">{invalid ? 'Invalid machine association' : resolving ? 'Resolving machine association' : 'Machine resolution failed temporarily'}</div>
                            <div className="text-sm text-amber-800 break-all">Stored machine ID retained: {originalMachineId}</div>
                          </div>
                        );
                      }
                      return (
                        <div key={machine._id || index} className="px-4 py-3 bg-gray-50 rounded-[8px] border border-gray-200">
                          <div className="space-y-1">
                            <div className="text-ars-heading font-semibold">
                              {machine.make} {machine.model}
                            </div>
                            <div className="text-sm text-ars-body">
                              Serial: {machine.serialNumber}
                            </div>
                            <div className="flex items-center gap-4 text-sm text-ars-body">
                              {(() => {
                                const makeLC = (machine.make || '').toLowerCase();
                                const typeLC = (machine.machineType || '').toLowerCase();
                                const isDateBased = machine.serviceType === 'date' || 
                                  (!machine.serviceType && (typeLC.includes('dryer') || typeLC.includes('blower') || typeLC.includes('vacuum') || makeLC.includes('dryer') || makeLC.includes('blower') || makeLC.includes('vacuum')));
                                if (isDateBased) {
                                  return (
                                    <>
                                      <span>Last Service: <span className="font-medium">{machine.lastServiceDate ? new Date(machine.lastServiceDate).toLocaleDateString() : 'N/A'}</span></span>
                                      <span>Next Service: <span className="font-medium">{machine.nextServiceDate ? new Date(machine.nextServiceDate).toLocaleDateString() : 'N/A'}</span></span>
                                    </>
                                  );
                                }
                                return (
                                  <>
                                    <span>Hours: <span className="font-medium">{machine.machineHours?.toLocaleString() || 0}</span></span>
                                    <span>Next Service: <span className="font-medium">{machine.nextServiceHours?.toLocaleString() || 0}</span></span>
                                  </>
                                );
                              })()}
                            </div>
                          </div>
                        </div>
                      );
                    })
                  ) : (
                    <div className="px-4 py-3 bg-gray-50 rounded-[8px]">
                      <span className="text-ars-heading text-[15px]">-</span>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Follow-up Dates */}
          {(job.followUp1Date || job.followUp2Date || job.followUp3Date || job.followUp4Date) && (
            <div className="space-y-4">
              <h3 className="text-lg font-bold text-slate-900 border-b border-slate-200 pb-2">Follow-up Dates</h3>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                {job.followUp1Date && (
                  <div className="bg-slate-50 p-3 rounded-lg">
                    <p className="text-xs font-medium text-slate-600 mb-1">Follow-up 1</p>
                    <p className="text-sm text-slate-900">{formatDate(job.followUp1Date)}</p>
                  </div>
                )}
                {job.followUp2Date && (
                  <div className="bg-slate-50 p-3 rounded-lg">
                    <p className="text-xs font-medium text-slate-600 mb-1">Follow-up 2</p>
                    <p className="text-sm text-slate-900">{formatDate(job.followUp2Date)}</p>
                  </div>
                )}
                {job.followUp3Date && (
                  <div className="bg-slate-50 p-3 rounded-lg">
                    <p className="text-xs font-medium text-slate-600 mb-1">Follow-up 3</p>
                    <p className="text-sm text-slate-900">{formatDate(job.followUp3Date)}</p>
                  </div>
                )}
                {job.followUp4Date && (
                  <div className="bg-slate-50 p-3 rounded-lg">
                    <p className="text-xs font-medium text-slate-600 mb-1">Follow-up 4</p>
                    <p className="text-sm text-slate-900">{formatDate(job.followUp4Date)}</p>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* RSR Documents Section */}
          <div className="border-t border-gray-200 pt-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-bold text-slate-900 border-b border-slate-200 pb-2 flex-1">
                RSR Documents {rsrDocuments.length > 0 && <span className="text-sm font-normal text-gray-500">({rsrDocuments.length})</span>}
              </h3>
            </div>

            <div className="mb-4 p-3 bg-blue-50 border border-blue-200 rounded-lg text-sm text-blue-800">
              RSRs are now uploaded from the <span className="font-semibold">Machines</span> tab using the
              <span className="font-semibold"> Upload RSR</span> button. Enter this job number there and the
              RSR is attached to every machine on the job. Existing documents below remain available to view.
            </div>

            {loadingRSR ? (
              <div className="text-center py-8 text-gray-500">Loading RSR documents...</div>
            ) : rsrDocuments.length === 0 ? (
              <div className="text-center py-8 text-gray-500 bg-gray-50 rounded-lg border border-gray-200">
                <FileText className="w-12 h-12 text-gray-400 mx-auto mb-2" />
                <p className="text-sm">No RSR documents uploaded yet</p>
                <p className="text-xs text-gray-400 mt-1">At least one RSR document is required before sending to invoice</p>
              </div>
            ) : (
              <div className="space-y-3">
                {rsrDocuments.map((doc) => {
                  const uploadedBy = typeof doc.uploadedBy === 'object' ? doc.uploadedBy : null;
                  
                  return (
                    <div key={doc._id} className="p-4 bg-gray-50 rounded-lg border border-gray-200 flex items-center justify-between">
                      <div className="flex-1">
                        <div className="flex items-center gap-2 mb-1">
                          <FileText className="w-5 h-5 text-blue-600" />
                          <span className="font-semibold text-gray-900">{doc.title}</span>
                          <span className={`px-2 py-0.5 rounded text-xs ${
                            doc.visibility === 'private' 
                              ? 'bg-orange-100 text-orange-700' 
                              : 'bg-green-100 text-green-700'
                          }`}>
                            {doc.visibility === 'private' ? 'Private' : 'All'}
                          </span>
                        </div>
                        <div className="text-xs text-gray-500 ml-7">
                          {uploadedBy && `${uploadedBy.firstName} ${uploadedBy.lastName}`} • {new Date(doc.createdAt).toLocaleDateString()}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => {
                            setPreviewRSR(doc);
                            setShowRSRPreview(true);
                          }}
                          className="p-2 text-green-600 hover:bg-green-50 rounded-lg transition-colors"
                          title="View"
                          type="button"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                        <a
                          href={getRSRDocumentUrl(doc._id)}
                          download={doc.originalName}
                          className="p-2 text-blue-600 hover:bg-blue-50 rounded-lg transition-colors"
                          title="Download"
                        >
                          <Download className="w-4 h-4" />
                        </a>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Notes Section */}
          <div className="border-t border-gray-200 pt-6">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2 flex-1">
                <h3 className="text-lg font-bold text-slate-900 border-b border-slate-200 pb-2 flex-1">
                  Notes {notes.length > 0 && <span className="text-sm font-normal text-gray-500">({notes.length})</span>}
                </h3>
                <button
                  onClick={() => setNotesMinimized(!notesMinimized)}
                  className="p-2 text-gray-600 hover:bg-gray-100 rounded-lg transition-colors"
                  type="button"
                  title={notesMinimized ? 'Expand Notes' : 'Minimize Notes'}
                >
                  {notesMinimized ? <ChevronDown className="w-4 h-4" /> : <ChevronUp className="w-4 h-4" />}
                </button>
              </div>
              {isEditing && !notesMinimized && (
                <button
                  onClick={() => setShowNoteForm(!showNoteForm)}
                  className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors flex items-center gap-2 text-sm"
                  type="button"
                >
                  <Plus className="w-4 h-4" />
                  Add Note
                </button>
              )}
            </div>

            {!notesMinimized && showNoteForm && (
                <div className="mb-4 p-4 bg-gray-50 rounded-lg border border-gray-200">
                  <div className="space-y-4">
                    <div>
                      <label className="block text-sm font-semibold text-gray-700 mb-1">
                        Note Text <span className="text-red-500">*</span>
                      </label>
                      <textarea
                        value={noteText}
                        onChange={(e) => setNoteText(e.target.value)}
                        placeholder="Enter your note..."
                        rows={4}
                        className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent resize-none"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-semibold text-gray-700 mb-1">
                        Attachments (Optional)
                      </label>
                      <input
                        type="file"
                        multiple
                        onChange={(e) => {
                          if (e.target.files) {
                            Array.from(e.target.files).forEach(file => handleUploadNoteAttachment(file));
                          }
                        }}
                        className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                      />
                      {noteAttachments.length > 0 && (
                        <div className="mt-2 space-y-1">
                          {noteAttachments.map((att) => (
                            <div key={att._id} className="flex items-center gap-2 text-sm text-gray-600 bg-white p-2 rounded border">
                              <Paperclip className="w-4 h-4" />
                              <span className="flex-1 truncate">{att.originalName}</span>
                              <button
                                onClick={() => setNoteAttachments(prev => prev.filter(a => a._id !== att._id))}
                                className="text-red-600 hover:text-red-700"
                                type="button"
                              >
                                <X className="w-4 h-4" />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                    <div>
                      <label className="block text-sm font-semibold text-gray-700 mb-1">
                        Visibility
                      </label>
                      <select
                        value={noteVisibility}
                        onChange={(e) => setNoteVisibility(e.target.value as 'all' | 'private')}
                        className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                      >
                        <option value="all">Show to everyone</option>
                        <option value="private">Show to me and super admin only</option>
                      </select>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        onClick={handleCreateNote}
                        disabled={uploadingNote || !noteText.trim()}
                        className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
                        type="button"
                      >
                        {uploadingNote ? 'Creating...' : 'Create Note'}
                      </button>
                      <button
                        onClick={() => {
                          setShowNoteForm(false);
                          setNoteText('');
                          setNoteAttachments([]);
                          setNoteVisibility('all');
                        }}
                        className="px-4 py-2 bg-gray-200 text-gray-700 rounded-lg hover:bg-gray-300 transition-colors"
                        type="button"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                </div>
              )}

            {!notesMinimized && (
              <>
                {showNoteForm && (
                  <div className="mb-4 p-4 bg-gray-50 rounded-lg border border-gray-200">
                    <div className="space-y-4">
                      <div>
                        <label className="block text-sm font-semibold text-gray-700 mb-1">
                          Note Text <span className="text-red-500">*</span>
                        </label>
                        <textarea
                          value={noteText}
                          onChange={(e) => setNoteText(e.target.value)}
                          placeholder="Enter your note..."
                          rows={4}
                          className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent resize-none"
                        />
                      </div>
                      <div>
                        <label className="block text-sm font-semibold text-gray-700 mb-1">
                          Attachments (Optional)
                        </label>
                        <input
                          type="file"
                          multiple
                          onChange={(e) => {
                            if (e.target.files) {
                              Array.from(e.target.files).forEach(file => handleUploadNoteAttachment(file));
                            }
                          }}
                          className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                        />
                        {noteAttachments.length > 0 && (
                          <div className="mt-2 space-y-1">
                            {noteAttachments.map((att) => (
                              <div key={att._id} className="flex items-center gap-2 text-sm text-gray-600 bg-white p-2 rounded border">
                                <Paperclip className="w-4 h-4" />
                                <span className="flex-1 truncate">{att.originalName}</span>
                                <button
                                  onClick={() => setNoteAttachments(prev => prev.filter(a => a._id !== att._id))}
                                  className="text-red-600 hover:text-red-700"
                                  type="button"
                                >
                                  <X className="w-4 h-4" />
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                      <div>
                        <label className="block text-sm font-semibold text-gray-700 mb-1">
                          Visibility
                        </label>
                        <select
                          value={noteVisibility}
                          onChange={(e) => setNoteVisibility(e.target.value as 'all' | 'private')}
                          className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                        >
                          <option value="all">Show to everyone</option>
                          <option value="private">Show to me and super admin only</option>
                        </select>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          onClick={handleCreateNote}
                          disabled={uploadingNote || !noteText.trim()}
                          className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
                          type="button"
                        >
                          {uploadingNote ? 'Creating...' : 'Create Note'}
                        </button>
                        <button
                          onClick={() => {
                            setShowNoteForm(false);
                            setNoteText('');
                            setNoteAttachments([]);
                            setNoteVisibility('all');
                          }}
                          className="px-4 py-2 bg-gray-200 text-gray-700 rounded-lg hover:bg-gray-300 transition-colors"
                          type="button"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {loadingNotes ? (
                  <div className="text-center py-8 text-gray-500">Loading notes...</div>
                ) : notes.length === 0 ? (
                  <div className="text-center py-8 text-gray-500 bg-gray-50 rounded-lg border border-gray-200">
                    <FileText className="w-12 h-12 text-gray-400 mx-auto mb-2" />
                    <p className="text-sm">No notes yet</p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {notes.map((note) => {
                      const createdBy = typeof note.createdBy === 'object' ? note.createdBy : null;
                      
                      return (
                        <div key={note._id} className="p-4 bg-gray-50 rounded-lg border border-gray-200">
                          <div className="flex items-start justify-between mb-2">
                            <div className="flex-1">
                              <div className="flex items-center gap-2 mb-1">
                                <User className="w-4 h-4 text-blue-600" />
                                <span className="font-semibold text-gray-900">
                                  {createdBy ? `${createdBy.firstName} ${createdBy.lastName}` : 'Unknown'}
                                </span>
                                <span className="text-xs text-gray-400">•</span>
                                <span className="text-xs text-gray-500">
                                  {new Date(note.createdAt).toLocaleDateString('en-US', {
                                    year: 'numeric',
                                    month: 'short',
                                    day: 'numeric',
                                    hour: '2-digit',
                                    minute: '2-digit'
                                  })}
                                </span>
                                <span className={`px-2 py-0.5 rounded text-xs ${
                                  note.visibility === 'private' 
                                    ? 'bg-orange-100 text-orange-700' 
                                    : 'bg-green-100 text-green-700'
                                }`}>
                                  {note.visibility === 'private' ? 'Private' : 'All'}
                                </span>
                              </div>
                            </div>
                            
                          </div>
                          <p className="text-sm text-gray-700 whitespace-pre-wrap ml-6 mb-2">{note.text}</p>
                          {note.attachments && note.attachments.length > 0 && (
                            <div className="ml-6 space-y-1">
                              {note.attachments.map((att) => (
                                <a
                                  key={att._id}
                                  href={getJobNoteAttachmentUrl(att._id)}
                                  target={att.mimeType === 'text/html' ? '_blank' : undefined}
                                  rel="noreferrer"
                                  download={att.mimeType === 'text/html' ? undefined : att.originalName}
                                  className="flex items-center gap-2 text-sm text-blue-600 hover:text-blue-700 p-2 bg-white rounded border border-gray-200 hover:bg-gray-50 transition-colors"
                                >
                                  <Paperclip className="w-4 h-4" />
                                  <span className="flex-1 truncate">
                                    {att.mimeType === 'text/html' ? `Print inspection report (${att.originalName})` : att.originalName}
                                  </span>
                                  <Download className="w-4 h-4" />
                                </a>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </div>

          {/* Activity History */}
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900 pb-2 flex-1">Activity History</h3>
              <button
                onClick={() => setShowActivityHistory(!showActivityHistory)}
                className="px-3 py-1.5 text-sm bg-gray-100 hover:bg-gray-200 rounded-lg transition-colors font-bold text-[14px] uppercase"
              >
                {showActivityHistory ? 'HIDE' : 'SHOW'} HISTORY
              </button>
            </div>
            
            {showActivityHistory && (
              <div className="space-y-3 max-h-96 overflow-y-auto">
                {loadingActivities ? (
                  <div className="text-center py-8 text-ars-body">Loading activity history...</div>
                ) : activities.filter(a => a.action !== 'view').length === 0 ? (
                  <div className="text-center py-8 text-ars-body">No changes have been made to this job yet.</div>
                ) : (
                  activities
                    // Filter out "view" activities - we only want to see actual changes
                    .filter((activity) => activity.action !== 'view')
                    .map((activity) => {
                    const userName = activity.userId && typeof activity.userId === 'object'
                      ? `${activity.userId.firstName || ''} ${activity.userId.lastName || ''}`.trim() || activity.userId.email
                      : 'System';
                    const formattedDate = formatDateTime(activity.createdAt);

                    // Helper to convert ISO dates to friendly format (Dec 2, 2025)
                    const formatISODateInText = (text: string): string => {
                      return text.replace(/(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}.\d{3}Z)/g, (match) => {
                        try {
                          const date = new Date(match);
                          return date.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
                        } catch {
                          return match;
                        }
                      });
                    };

                    // Simple helper to check if a change line is a "false change" (same from/to value)
                    // Helper to normalize a value for comparison (especially dates)
                    // Uses LOCAL date parts to avoid timezone issues
                    const normalizeForCompare = (val: string): string => {
                      if (!val) return '';
                      const trimmed = val.trim();
                      
                      // Check if it's an ISO date string (2025-11-21T00:00:00.000Z)
                      if (/^\d{4}-\d{2}-\d{2}T/.test(trimmed)) {
                        // Extract just the date part directly from the string (no timezone conversion)
                        const datePart = trimmed.split('T')[0];
                        return datePart; // Returns "2025-11-21"
                      }
                      
                      // Check if it's a friendly date format (Nov 21, 2025)
                      const dateMatch = trimmed.match(/^([A-Za-z]{3})\s+(\d{1,2}),?\s+(\d{4})$/);
                      if (dateMatch) {
                        const [, monthStr, day, year] = dateMatch;
                        // Convert month name to number
                        const months: Record<string, string> = {
                          'Jan': '01', 'Feb': '02', 'Mar': '03', 'Apr': '04',
                          'May': '05', 'Jun': '06', 'Jul': '07', 'Aug': '08',
                          'Sep': '09', 'Oct': '10', 'Nov': '11', 'Dec': '12'
                        };
                        const month = months[monthStr] || '01';
                        const dayPadded = day.padStart(2, '0');
                        return `${year}-${month}-${dayPadded}`; // Returns "2025-11-21"
                      }
                      
                      // For non-date values, normalize: trim, lowercase, collapse whitespace
                      return trimmed.toLowerCase().replace(/\s+/g, ' ');
                    };

                    const isFalseChange = (text: string): boolean => {
                      const fromMatch = text.match(/from\s+"([^"]+)"/i);
                      const toMatch = text.match(/to\s+"([^"]+)"/i);
                      
                      if (fromMatch && toMatch) {
                        const fromVal = normalizeForCompare(fromMatch[1]);
                        const toVal = normalizeForCompare(toMatch[1]);
                        
                        if (fromVal === toVal) {
                          return true;
                        }
                      }
                      
                      return false;
                    };

                    // Filter false changes from description text
                    const filterDescription = (desc: string): string => {
                      const parts = desc.split(';').filter(part => {
                        const trimmed = part.trim();
                        if (!trimmed) return false;
                        if (trimmed.toLowerCase().startsWith('changed') && isFalseChange(trimmed)) {
                          return false; // Remove this false change
                        }
                        return true;
                      });
                      return parts.map(p => p.trim()).join('; ');
                    };

                    // Filter false changes from the changes array
                    const filterChanges = (changes: string[]): string[] => {
                      return changes.filter(change => {
                        if (change.toLowerCase().startsWith('changed') && isFalseChange(change)) {
                          return false;
                        }
                        return true;
                      }).map(change => formatISODateInText(change));
                    };

                    // Process the description
                    const processedDescription = formatISODateInText(filterDescription(activity.description));
                    
                    // Get meaningful changes for this activity
                    const meaningfulChanges = activity.metadata?.changes && Array.isArray(activity.metadata.changes)
                      ? filterChanges(activity.metadata.changes)
                      : [];
                    
                    // For "update" actions, skip if there are no meaningful changes
                    // (This happens when user clicked save without making real changes)
                    if (activity.action === 'update' && meaningfulChanges.length === 0) {
                      return null; // Skip this activity entirely
                    }

                    return (
                      <div
                        key={activity._id}
                        className="p-4 bg-gray-50 rounded-[8px] border border-gray-200 hover:bg-gray-100 transition-colors"
                      >
                        <div className="flex items-start justify-between gap-4">
                          <div className="flex-1">
                            <div className="flex items-center gap-2 mb-2">
                              <User className="w-4 h-4 text-ars-primary" />
                              <span className="font-semibold text-ars-heading">{userName}</span>
                              <span className="text-xs text-ars-body">•</span>
                              <span className="text-xs text-ars-body">{formattedDate}</span>
                            </div>
                            <p className="text-sm text-ars-body mb-2">{processedDescription}</p>
                            {meaningfulChanges.length > 0 && (
                              <div className="mt-2 space-y-1">
                                <p className="text-xs font-semibold text-ars-heading">Changes:</p>
                                <ul className="list-disc list-inside text-xs text-ars-body space-y-0.5">
                                  {meaningfulChanges.map((change: string, idx: number) => (
                                    <li key={idx}>{change}</li>
                                  ))}
                                </ul>
                              </div>
                            )}
                          </div>
                          <div className="flex items-center gap-2 text-xs text-ars-body">
                            <Clock className="w-3 h-3" />
                            <span>{activity.action}</span>
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>

      {/* Cancel Booking Confirmation Modal */}
      {cancelBookingPrompt && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="cancel-booking-modal-title"
          onClick={() => setCancelBookingPrompt(null)}
        >
          <div
            className="bg-white rounded-2xl shadow-2xl max-w-md w-full p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <h3 id="cancel-booking-modal-title" className="text-lg font-bold text-slate-900">
                Cancel Booking
              </h3>
              <button
                type="button"
                onClick={() => setCancelBookingPrompt(null)}
                className="p-1 text-slate-400 hover:text-slate-600 rounded-lg"
                aria-label="Close confirmation"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 text-sm space-y-1">
              <div>
                <span className="font-semibold text-slate-700">Job:</span>{' '}
                <span className="text-slate-900 font-medium">{job.jobNumber}</span>
              </div>
              <div>
                <span className="font-semibold text-slate-700">Technician:</span>{' '}
                <span className="text-slate-900">{resolveBookingTechnicianName(cancelBookingPrompt)}</span>
              </div>
              <div>
                <span className="font-semibold text-slate-700">Booking Dates:</span>{' '}
                <span className="text-slate-900">
                  {formatBookingDateRangeLabel(cancelBookingPrompt.startDate, cancelBookingPrompt.endDate)}
                </span>
              </div>
            </div>

            <div className="text-sm text-slate-700 space-y-2">
              <p className="font-medium text-slate-900">
                Are you sure you want to cancel this booking?
              </p>
              <p>
                This will remove the technician&apos;s booking from the active schedule. The original booking will remain in the job history.
              </p>
              <p className="text-xs text-slate-500">
                The cancellation will take effect when you click Save.
              </p>
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setCancelBookingPrompt(null)}
                className="px-4 py-2.5 border border-slate-300 text-slate-700 hover:bg-slate-50 rounded-lg text-sm font-semibold transition-colors"
              >
                Keep Booking
              </button>
              <button
                type="button"
                onClick={confirmPendingCancelBooking}
                className="px-4 py-2.5 bg-red-600 hover:bg-red-700 text-white rounded-lg text-sm font-semibold transition-colors"
              >
                Cancel Booking
              </button>
            </div>
          </div>
        </div>
      )}

      {/* RSR Document Preview Modal */}
      {showRSRPreview && previewRSR && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/70">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-4xl max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between p-4 border-b border-slate-200">
              <div>
                <h3 className="text-lg font-semibold text-slate-800">{previewRSR.title}</h3>
                <p className="text-sm text-slate-500">{previewRSR.originalName}</p>
              </div>
              <div className="flex items-center gap-2">
                <a
                  href={getRSRDocumentUrl(previewRSR._id)}
                  download={previewRSR.originalName}
                  className="p-2 text-blue-600 hover:bg-blue-50 rounded-lg transition-colors"
                  title="Download"
                >
                  <Download className="w-5 h-5" />
                </a>
                <button
                  onClick={() => {
                    setShowRSRPreview(false);
                    setPreviewRSR(null);
                  }}
                  className="p-2 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-lg"
                  type="button"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-auto p-4 bg-slate-100">
              {previewRSR.mimeType?.startsWith('image/') ? (
                <img
                  src={`${getRSRDocumentUrl(previewRSR._id)}&inline=1`}
                  alt={previewRSR.title}
                  className="max-w-full h-auto mx-auto rounded-lg shadow-lg"
                />
              ) : (
                <iframe
                  src={`${getRSRDocumentUrl(previewRSR._id)}&inline=1`}
                  className="w-full h-full min-h-[70vh] rounded-lg bg-white"
                  title={previewRSR.title}
                />
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
