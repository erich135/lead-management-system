import { MachineReadingTimestamps } from './MachineReadingTimestamps';
import { useState, useEffect, useRef, useCallback } from 'react';
import {
  getMachines,
  createMachine,
  updateMachine,
  archiveMachine,
  restoreMachine,
  relinkMachineToCustomer,
  getMachineRSRs,
  getMachineTechnicianReports,
  openInspectionPrint,
  uploadRSR,
  getMachineRSRUrl,
  getRSRDocumentUrl,
  getAuthToken,
  getCustomers,
  getCustomersWithMachines,
  downloadMachinePlannerReport,
  getMachineTypes,
  previewDedupMachines,
  confirmDedupMachines,
  sendWhatsAppTest,
  sendMachineWhatsAppTest,
  getJobs,
  getJob,
  resolveCanonicalMachineSelections,
  type Machine,
  type MachineRSR,
  type MachineTechnicianReport,
  type Customer,
  type CustomerWithMachines,
  type MachineType,
  type Job,
} from '../lib/api';
import { useAuth } from '../contexts/AuthContext';
import { canAccessMachineReadingWorkflow } from '../lib/readingAccess';
import { loadHoursPayload } from '../lib/loadHours';
import { MachineQrPanel } from './MachineQrPanel';
import { BulkMachineQrPrint } from './BulkMachineQrPrint';
import { MachineActivityHistory } from './MachineActivityHistory';
import { MachineRSRMetadataEditModal } from './MachineRSRMetadataEditModal';
import { PendingMachineReadings } from './PendingMachineReadings';
import { UnifiedMachineImport } from './UnifiedMachineImport';
import { ContactReminderImport } from './ContactReminderImport';
import {
  contactReminderXlsxArrayBuffer,
  csvEscapePlainText,
  generalExportProtectedPrefix,
} from '../lib/machineContactReminderExport';
import { copyWhatsAppRemindersEnabled } from '../lib/machineWhatsAppReminders';
import { readingScheduleDraftForMachine, readingScheduleEditPayload, readingScheduleLabel } from '../lib/readingReminderSchedule';
import { ReadingReminderScheduleFields } from './ReadingReminderScheduleFields';
import {
  Search,
  Building2,
  Cog,
  FileText,
  Upload,
  Download,
  X,
  Calendar,
  AlertCircle,
  CheckCircle2,
  Loader2,
  Eye,
  Image,
  Edit3,
  ChevronDown,
  ChevronUp,
  Filter,
  Clock,
  Save,
  FileSpreadsheet,
  Plus,
  ShieldAlert,
  QrCode,
  Link,
  Bell,
} from 'lucide-react';
import { SmartDateInput } from './SmartDateInput';
import {
  createMachineActionContext,
  hasConfirmedCanonicalResolution,
  isCurrentMachineActionRequest,
  isOfficeArchivedMachine,
  isRetiredMachine,
  type MachineActionContext,
} from '../lib/machineActionState';
import {
  clearCommittedRSRUploadAttempt,
  createResolvingMachineResolution,
  createOrReuseRSRUploadAttempt,
  entryForMachineReference,
  machineResolutionMessage,
  preserveIntendedMachineIds,
  preserveMachineReferences,
  retainRSRUploadOperation,
  resolutionBlocksMachineIds,
  type MachineResolutionSnapshot,
  type RSRUploadAttempt,
} from '../lib/machineAssociationSafety';

export function Machines() {
  const { user, isSuperAdmin, hasPermission } = useAuth();

  // Top-level tab inside the Machines page
  const [activeTab, setActiveTab] = useState<'list' | 'verify'>('list');
  const canVerifyReadings = canAccessMachineReadingWorkflow(user);
  const canManageMachines = isSuperAdmin || hasPermission('machines.manage');

  // Machine list state
  const [machines, setMachines] = useState<Machine[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [customerFilter, setCustomerFilter] = useState('');
  const [showBulkQrPrint, setShowBulkQrPrint] = useState(false);
  const [ownershipFilter, setOwnershipFilter] = useState<'ars_rental' | 'customer' | '' | 'archived'>('ars_rental');
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [machineTypes, setMachineTypes] = useState<MachineType[]>([]);
  const [pagination, setPagination] = useState({ page: 1, limit: 50, total: 0, pages: 0 });
  const [sortField, setSortField] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');

  // Selected / expanded machine
  const [expandedMachineId, setExpandedMachineId] = useState<string | null>(null);
  const [selectedMachine, setSelectedMachine] = useState<Machine | null>(null);
  const machineRequestGenerationRef = useRef(0);

  // Edit state
  const [editingMachine, setEditingMachine] = useState<Machine | null>(null);
  const [reminderScheduleDraft, setReminderScheduleDraft] = useState(readingScheduleDraftForMachine());
  // Load Hours is edited as raw input text; loadHoursPayload() turns it into number | null on save.
  const [editForm, setEditForm] = useState<Partial<Omit<Machine, 'loadHours'>> & { loadHours?: string | number | null }>({});
  const [saving, setSaving] = useState(false);
  const [whatsAppTesting, setWhatsAppTesting] = useState(false);
  const [whatsAppTestResult, setWhatsAppTestResult] = useState<{ ok: boolean; message: string } | null>(null);

  // RSR state
  const [machineRSRs, setMachineRSRs] = useState<MachineRSR[]>([]);
  const [technicianReports, setTechnicianReports] = useState<MachineTechnicianReport[]>([]);
  const [loadingTechnicianReports, setLoadingTechnicianReports] = useState(false);
  const [loadingRSRs, setLoadingRSRs] = useState(false);
  const [machineRSRContext, setMachineRSRContext] = useState<MachineActionContext | null>(null);

  // Preview state
  const [previewRSR, setPreviewRSR] = useState<{ rsr: MachineRSR; context: MachineActionContext } | null>(null);
  const [showPreview, setShowPreview] = useState(false);

  // RSR metadata correction state
  const [editingRSR, setEditingRSR] = useState<{ rsr: MachineRSR; context: MachineActionContext } | null>(null);

  // Report generation state
  const [showReportModal, setShowReportModal] = useState(false);
  const [reportCustomers, setReportCustomers] = useState<CustomerWithMachines[]>([]);
  const [reportCustomerId, setReportCustomerId] = useState('');
  const [generatingReport, setGeneratingReport] = useState(false);

  // Import wizard state
  const [showImportWizard, setShowImportWizard] = useState(false);
  const [showContactReminderImport, setShowContactReminderImport] = useState(false);
  const [reportError, setReportError] = useState<string | null>(null);
  const [loadingReportCustomers, setLoadingReportCustomers] = useState(false);

  // Dedup state
  type DedupGroup = { serialNumber: string; count: number; masterId: string; duplicateIds: string[]; totalRSRDocs: number };
  const [showDedupModal, setShowDedupModal] = useState(false);
  const [dedupPreview, setDedupPreview] = useState<{ totalMachines: number; duplicateGroups: number; duplicateRecords: number; groups: DedupGroup[] } | null>(null);
  const [dedupLoading, setDedupLoading] = useState(false);
  const [dedupConfirming, setDedupConfirming] = useState(false);
  const [dedupResult, setDedupResult] = useState<{ merged: number; jobsRelinked: number } | null>(null);
  const [dedupError, setDedupError] = useState<string | null>(null);

  // Create machine state
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [createForm, setCreateForm] = useState<any>({
    make: '', model: '', serialNumber: '', assetNumber: '', machineType: '',
    ownershipType: 'customer', serviceType: 'hours',
    machineHours: 0, nextServiceHours: 0, loadHours: '',
    lastServiceDate: '', nextServiceDate: '',
    currentLocation: '', lastOilSampleDate: '', oilSampleComment: '', yearOfManufacture: '',
    customerId: '', cashCustomer: '', isRental: false,
    contactPerson: '', whatsAppNumber: '', readingFrequencyDays: 30, whatsAppRemindersEnabled: true,
  });
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  // Job-linked RSR upload modal (top-level, fans out to a job's machines)
  const [showJobRSRModal, setShowJobRSRModal] = useState(false);
  const [jobRsrSearch, setJobRsrSearch] = useState('');
  const [jobRsrResults, setJobRsrResults] = useState<Job[]>([]);
  const [jobRsrSearching, setJobRsrSearching] = useState(false);
  const [jobRsrSelectedJob, setJobRsrSelectedJob] = useState<Job | null>(null);
  const [jobRsrPinnedMachine, setJobRsrPinnedMachine] = useState<MachineActionContext | null>(null);
  const [jobRsrMachineIds, setJobRsrMachineIds] = useState<string[]>([]);
  const [jobRsrMachineResolution, setJobRsrMachineResolution] = useState<MachineResolutionSnapshot<Machine> | null>(null);
  const [jobRsrQuoteDate, setJobRsrQuoteDate] = useState('');
  const [jobRsrJobNumber, setJobRsrJobNumber] = useState('');
  const [jobRsrValue, setJobRsrValue] = useState('');
  const [jobRsrDescription, setJobRsrDescription] = useState('');
  const [jobRsrRsrNumber, setJobRsrRsrNumber] = useState('');
  const [jobRsrPoNumber, setJobRsrPoNumber] = useState('');
  const [jobRsrInvNumber, setJobRsrInvNumber] = useState('');
  const [jobRsrFile, setJobRsrFile] = useState<File | null>(null);
  const [jobRsrWorkDate, setJobRsrWorkDate] = useState('');
  const [jobRsrCurrentHours, setJobRsrCurrentHours] = useState('');
  const [jobRsrNextServiceHours, setJobRsrNextServiceHours] = useState('');
  const [jobRsrNextServiceDate, setJobRsrNextServiceDate] = useState('');
  const [jobRsrTech, setJobRsrTech] = useState('');
  const [jobRsrHoursWorked, setJobRsrHoursWorked] = useState('');
  const [jobRsrComments, setJobRsrComments] = useState('');
  const [jobRsrUploading, setJobRsrUploading] = useState(false);
  const [jobRsrUploadAttempt, setJobRsrUploadAttempt] = useState<RSRUploadAttempt | null>(null);
  const jobRsrUploadInFlightRef = useRef(false);
  const [jobRsrError, setJobRsrError] = useState<string | null>(null);
  const [jobRsrSuccess, setJobRsrSuccess] = useState<{ message: string; machineIds: string[] } | null>(null);
  const jobRsrFileInputRef = useRef<HTMLInputElement>(null);

  // Re-link state (cash customer to proper customer)
  const [relinkMachine, setRelinkMachine] = useState<Machine | null>(null);
  const [relinkCustomerId, setRelinkCustomerId] = useState('');
  const [relinkSaving, setRelinkSaving] = useState(false);
  const [relinkError, setRelinkError] = useState<string | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<Machine | null>(null);
  const [archiveReason, setArchiveReason] = useState('');
  const [archiveBusy, setArchiveBusy] = useState(false);
  const [archiveError, setArchiveError] = useState<string | null>(null);
  const [restoreTarget, setRestoreTarget] = useState<Machine | null>(null);
  const [restoreBusy, setRestoreBusy] = useState(false);
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);

  const handleRelink = async () => {
    if (!relinkMachine || !relinkCustomerId || isRetiredMachine(relinkMachine)) return;
    setRelinkSaving(true);
    setRelinkError(null);
    try {
      const response = await relinkMachineToCustomer(relinkMachine._id, relinkCustomerId);
      setMachines(prev => prev.map(machine => (
        machine._id === relinkMachine._id ? { ...machine, ...response.machine } : machine
      )));
      setRelinkMachine(null);
      setRelinkCustomerId('');
    } catch (err: any) {
      setRelinkError(err.message || 'Failed to re-link machine');
    } finally {
      setRelinkSaving(false);
    }
  };

  const confirmArchive = async () => {
    if (!archiveTarget || !canManageMachines || isRetiredMachine(archiveTarget)) return;
    const reason = archiveReason.trim();
    if (!reason) {
      setArchiveError('An archive reason is required.');
      return;
    }
    setArchiveBusy(true);
    setArchiveError(null);
    try {
      await archiveMachine(archiveTarget._id, reason);
      setActionMessage(`${archiveTarget.make} ${archiveTarget.model} is office-archived. Its history is unchanged.`);
      setArchiveTarget(null);
      setArchiveReason('');
      setExpandedMachineId(null);
      await loadMachines(1);
    } catch (err: any) {
      setArchiveError(err.message || 'Could not archive this machine');
    } finally {
      setArchiveBusy(false);
    }
  };

  const confirmRestore = async () => {
    if (!restoreTarget || !canManageMachines || !isOfficeArchivedMachine(restoreTarget)) return;
    setRestoreBusy(true);
    setRestoreError(null);
    try {
      await restoreMachine(restoreTarget._id);
      setActionMessage(`${restoreTarget.make} ${restoreTarget.model} is restored to its active category.`);
      setRestoreTarget(null);
      setExpandedMachineId(null);
      await loadMachines(1);
    } catch (err: any) {
      setRestoreError(err.message || 'Could not restore this machine');
    } finally {
      setRestoreBusy(false);
    }
  };

  const handleSort = (field: string) => {
    if (sortField === field) {
      setSortDir(d => d === 'asc' ? 'desc' : 'asc');
    } else {
      setSortField(field);
      setSortDir('asc');
    }
  };

  const machineQuery = useCallback((page: number, limit: number) => {
    const params: any = { page, limit };
    if (searchQuery.trim()) params.search = searchQuery.trim();
    if (customerFilter) params.customerId = customerFilter;
    if (ownershipFilter === 'archived') {
      params.dbStatus = 'archived';
    } else {
      params.officeArchive = 'exclude';
      if (ownershipFilter) params.ownershipType = ownershipFilter;
    }
    return params;
  }, [searchQuery, customerFilter, ownershipFilter]);

  // Load all machines on mount and when filters change
  const loadMachines = useCallback(async (page = 1) => {
    setLoading(true);
    try {
      const params = machineQuery(page, 50);
      if (sortField) {
        params.sortField = sortField;
        params.sortDir = sortDir;
      }
      const response = await getMachines(params);
      setMachines(response.machines || []);
      setPagination(response.pagination || { page: 1, limit: 50, total: 0, pages: 0 });
    } catch (error) {
      console.error('Error loading machines:', error);
    } finally {
      setLoading(false);
    }
  }, [machineQuery, sortField, sortDir]);

  useEffect(() => {
    const debounce = setTimeout(() => loadMachines(1), 300);
    return () => clearTimeout(debounce);
  }, [loadMachines]);

  useEffect(() => {
    const refresh = (e: Event) => {
      const d=(e as CustomEvent).detail;
      setMachines(rows=>rows.map(m=>m._id===d.machineId?{...m,machineHours:d.hours}:m));
      if (expandedMachineId===d.machineId) setEditForm(form=>({...form,machineHours:d.hours}));
    };
    window.addEventListener('ars-reading-captured',refresh);
    return ()=>window.removeEventListener('ars-reading-captured',refresh);
  }, [expandedMachineId]);

  // Load customers for filter dropdown
  useEffect(() => {
    const loadCustomers = async () => {
      try {
        const response = await getCustomers({ limit: 10000 });
        setCustomers(response.customers || []);
      } catch (error) {
        console.error('Error loading customers:', error);
      }
    };
    loadCustomers();
  }, []);

  // Load machine types for dropdown
  useEffect(() => {
    const loadMachineTypes = async () => {
      try {
        const response = await getMachineTypes();
        setMachineTypes(response.machineTypes || []);
      } catch (error) {
        console.error('Error loading machine types:', error);
      }
    };
    loadMachineTypes();
  }, []);

  // Load retained RSRs only for the immutable row context that requested them.
  useEffect(() => {
    if (!machineRSRContext) {
      setMachineRSRs([]);
      setTechnicianReports([]);
      setLoadingRSRs(false);
      setLoadingTechnicianReports(false);
      return;
    }
    let cancelled = false;
    const context = machineRSRContext;
    setMachineRSRs([]);
    setTechnicianReports([]);
    setLoadingRSRs(true);
    setLoadingTechnicianReports(true);
    void getMachineTechnicianReports(context.requestedMachineId)
      .then((result) => {
        if (!cancelled && isCurrentMachineActionRequest(context, machineRequestGenerationRef.current)) {
          setTechnicianReports(result.reports || []);
        }
      })
      .catch((error) => {
        if (!cancelled && isCurrentMachineActionRequest(context, machineRequestGenerationRef.current)) {
          console.error('Error loading technician reports:', error);
        }
      })
      .finally(() => {
        if (!cancelled && isCurrentMachineActionRequest(context, machineRequestGenerationRef.current)) {
          setLoadingTechnicianReports(false);
        }
      });
    void getMachineRSRs(context.requestedMachineId)
      .then((rsrs) => {
        if (!cancelled && isCurrentMachineActionRequest(context, machineRequestGenerationRef.current)) {
          setMachineRSRs(rsrs);
        }
      })
      .catch((error) => {
        if (!cancelled && isCurrentMachineActionRequest(context, machineRequestGenerationRef.current)) {
          console.error('Error loading RSRs:', error);
        }
      })
      .finally(() => {
        if (!cancelled && isCurrentMachineActionRequest(context, machineRequestGenerationRef.current)) {
          setLoadingRSRs(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [machineRSRContext]);

  // Handlers
  const handleRowClick = (machine: Machine) => {
    const generation = ++machineRequestGenerationRef.current;
    if (expandedMachineId === machine._id) {
      setExpandedMachineId(null);
      setSelectedMachine(null);
      setEditingMachine(null);
      setMachineRSRContext(null);
    } else {
      setExpandedMachineId(machine._id);
      setSelectedMachine(machine);
      setEditingMachine(null);
      setMachineRSRContext(createMachineActionContext(machine, generation));
    }
  };

  const handleEdit = (machine: Machine) => {
    if (isRetiredMachine(machine)) return;
    setEditingMachine(machine);
    setWhatsAppTestResult(null);
    setEditForm({
      make: machine.make,
      model: machine.model,
      serialNumber: machine.serialNumber,
      assetNumber: machine.assetNumber || '',
      machineType: machine.machineType || '',
      ownershipType: machine.ownershipType || 'customer',
      serviceType: machine.serviceType || 'hours',
      machineHours: machine.machineHours || 0,
      nextServiceHours: machine.nextServiceHours || 0,
      // Load Hours is optional: keep blank as blank (never coerce to 0).
      loadHours: typeof machine.loadHours === 'number' ? String(machine.loadHours) : '',
      lastServiceDate: machine.lastServiceDate ? machine.lastServiceDate.split('T')[0] : '',
      nextServiceDate: machine.nextServiceDate ? machine.nextServiceDate.split('T')[0] : '',
      lastOilSampleDate: machine.lastOilSampleDate ? machine.lastOilSampleDate.split('T')[0] : '',
      oilSampleComment: machine.oilSampleComment || '',
      yearOfManufacture: (machine as any).yearOfManufacture || '',
      cashCustomer: machine.cashCustomer || '',
      currentLocation: machine.currentLocation || '',
      customerId: machine.customer && typeof machine.customer === 'object' ? (machine.customer as any)._id || '' : machine.customer || '',
      contactPerson: (machine as any).contactPerson || '',
      whatsAppNumber: (machine as any).whatsAppNumber || '',
      readingFrequencyDays: (machine as any).readingFrequencyDays || 30,
      whatsAppRemindersEnabled: copyWhatsAppRemindersEnabled(machine),
      checklistEnabled: machine.checklistEnabled === true,
    } as any);
    setReminderScheduleDraft(readingScheduleDraftForMachine(machine));
  };

  const handleFindCanonicalMachine = (machine: Machine) => {
    if (!hasConfirmedCanonicalResolution(machine)) return;
    machineRequestGenerationRef.current += 1;
    setExpandedMachineId(null);
    setSelectedMachine(null);
    setEditingMachine(null);
    setMachineRSRContext(null);
    setOwnershipFilter('');
    setSearchQuery(machine.serialNumber);
  };

  const handleSave = async () => {
    if (!editingMachine || isRetiredMachine(editingMachine)) return;
    setSaving(true);
    try {
      const payload: any = { ...editForm, expectedMachineVersion: (editingMachine as Machine & {__v?:number}).__v ?? 0 };
      // Promote customerId → customer field
      if (payload.customerId) {
        payload.customer = payload.customerId;
        delete payload.cashCustomer; // customer takes precedence
      } else {
        delete payload.customer;
      }
      delete payload.customerId;
      // Clean empty strings
      if (!payload.assetNumber) delete payload.assetNumber;
      if (!payload.machineType) delete payload.machineType;
      if (!payload.lastServiceDate) delete payload.lastServiceDate;
      if (!payload.nextServiceDate) delete payload.nextServiceDate;
      if (!payload.lastOilSampleDate) delete payload.lastOilSampleDate;
      if (!payload.oilSampleComment) delete payload.oilSampleComment;
      if (!payload.yearOfManufacture) delete payload.yearOfManufacture;
      if (payload.contactPerson) payload.contactPerson = payload.contactPerson.trim();
      if (payload.whatsAppNumber) payload.whatsAppNumber = payload.whatsAppNumber.trim();
      payload.readingFrequencyDays = Number(payload.readingFrequencyDays) || 30;
      Object.assign(payload, readingScheduleEditPayload(reminderScheduleDraft, editingMachine));
      if (!payload.cashCustomer) delete payload.cashCustomer;
      if (!payload.currentLocation) delete payload.currentLocation;
      // Load Hours: blank clears the value (null); otherwise send the number as entered (0 and decimals allowed).
      payload.loadHours = loadHoursPayload(payload.loadHours);

      const response = await updateMachine(editingMachine._id, payload);
      // Update local state
      setMachines(prev => prev.map(m => m._id === editingMachine._id ? { ...m, ...response.machine } : m));
      setSelectedMachine(response.machine);
      setEditingMachine(null);
    } catch (error: any) {
      alert(error.message || 'Failed to save machine');
    } finally {
      setSaving(false);
    }
  };

  const handleCancelEdit = () => {
    setEditingMachine(null);
    setEditForm({});
  };

  const handleCreate = async () => {
    setCreating(true);
    setCreateError(null);
    try {
      const payload: any = {
        make: createForm.make.trim(),
        model: createForm.model.trim(),
        serialNumber: createForm.serialNumber.trim(),
        ownershipType: createForm.ownershipType,
        serviceType: createForm.serviceType,
        isRental: createForm.ownershipType === 'ars_rental',
      };
      if (createForm.assetNumber.trim()) payload.assetNumber = createForm.assetNumber.trim();
      if (createForm.machineType) payload.machineType = createForm.machineType;
      if (createForm.currentLocation.trim()) payload.currentLocation = createForm.currentLocation.trim();
      if (createForm.oilSampleComment.trim()) payload.oilSampleComment = createForm.oilSampleComment.trim();
      if (createForm.yearOfManufacture) payload.yearOfManufacture = parseInt(createForm.yearOfManufacture, 10);
      if (createForm.serviceType === 'hours') {
        payload.machineHours = Number(createForm.machineHours) || 0;
        payload.nextServiceHours = Number(createForm.nextServiceHours) || 0;
      } else {
        if (createForm.lastServiceDate) payload.lastServiceDate = createForm.lastServiceDate;
        if (createForm.nextServiceDate) payload.nextServiceDate = createForm.nextServiceDate;
      }
      if (createForm.lastOilSampleDate) payload.lastOilSampleDate = createForm.lastOilSampleDate;
      {
        const loadHours = loadHoursPayload(createForm.loadHours);
        if (loadHours !== null) payload.loadHours = loadHours;
      }
      if (createForm.contactPerson?.trim()) payload.contactPerson = createForm.contactPerson.trim();
      if (createForm.whatsAppNumber?.trim()) payload.whatsAppNumber = createForm.whatsAppNumber.trim();
      payload.readingFrequencyDays = Number(createForm.readingFrequencyDays) || 30;
      // Customer assignment
      if (createForm.customerId) {
        payload.customer = createForm.customerId;
      } else if (createForm.cashCustomer.trim()) {
        payload.cashCustomer = createForm.cashCustomer.trim();
      }
      // For rental machines, customer is not required
      await createMachine(payload);
      setShowCreateModal(false);
      setCreateForm({
        make: '', model: '', serialNumber: '', assetNumber: '', machineType: '',
        ownershipType: 'customer', serviceType: 'hours',
        machineHours: 0, nextServiceHours: 0, loadHours: '',
        lastServiceDate: '', nextServiceDate: '',
        currentLocation: '', lastOilSampleDate: '', oilSampleComment: '', yearOfManufacture: '',
        customerId: '', cashCustomer: '', isRental: false,
        contactPerson: '', whatsAppNumber: '', readingFrequencyDays: 30, whatsAppRemindersEnabled: true,
      });
      await loadMachines(1);
    } catch (error: any) {
      setCreateError(error.message || 'Failed to create machine');
    } finally {
      setCreating(false);
    }
  };

  const handleExportCSV = async () => {
    try {
      const params = machineQuery(1, 99999);
      const response = await getMachines(params);
      const rows = response.machines || [];

      const headers = [
        'Machine ID', 'Record Updated At',
        'Make', 'Model', 'Serial Number', 'Asset Number', 'Machine Type',
        'Customer', 'Cash Customer', 'Ownership Type', 'Is Rental', 'Service Type',
        'Machine Hours', 'Next Service Hours', 'Load Hours',
        'Last Service Date', 'Next Service Date',
        'Current Location', 'Last Oil Sample Date', 'Oil Sample Comment',
        'Year of Manufacture',
        'Contact Person', 'WhatsApp Number', 'Reading Frequency (Days)', 'Reminders Enabled',
      ];

      const escape = (v: unknown) => {
        const s = v == null ? '' : String(v);
        return s.includes(',') || s.includes('"') || s.includes('\n')
          ? `"${s.replace(/"/g, '""')}"` : s;
      };
      // Force Excel to treat as text (prevents phone → scientific notation, asset → date)
      const escapeText = (v: unknown) => {
        const s = v == null ? '' : String(v).trim();
        if (!s) return '';
        return `="` + s.replace(/"/g, '""') + `"`;
      };

      const csvLines = [
        headers.join(','),
        ...rows.map((m) => [
          ...generalExportProtectedPrefix(m).map(csvEscapePlainText),
          m.make,
          m.model,
          escape(m.serialNumber),
          escapeText(m.assetNumber ?? ''),
          m.machineType ?? '',
          typeof m.customer === 'object' && m.customer !== null ? m.customer.name : (m.customer ?? ''),
          m.cashCustomer ?? '',
          m.ownershipType ?? '',
          m.isRental ? 'Yes' : 'No',
          m.serviceType ?? '',
          m.machineHours ?? '',
          m.nextServiceHours ?? '',
          m.loadHours ?? '',
          m.lastServiceDate ? new Date(m.lastServiceDate).toLocaleDateString('en-ZA') : '',
          m.nextServiceDate ? new Date(m.nextServiceDate).toLocaleDateString('en-ZA') : '',
          m.currentLocation ?? '',
          m.lastOilSampleDate ? new Date(m.lastOilSampleDate).toLocaleDateString('en-ZA') : '',
          m.oilSampleComment ?? '',
          (m as any).yearOfManufacture ?? '',
          m.contactPerson ?? '',
          escapeText(m.whatsAppNumber ?? ''),
          m.readingFrequencyDays ?? '',
          m.whatsAppRemindersEnabled !== false ? 'Yes' : 'No',
        ].join(',')),
      ];

      const blob = new Blob([csvLines.join('\n')], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `machines_export_${new Date().toISOString().split('T')[0]}.csv`;
      document.body.appendChild(a);
      a.click();
      URL.revokeObjectURL(url);
      a.remove();
    } catch (error) {
      console.error('Export failed:', error);
    }
  };

  const handleExportContactReminders = async () => {
    try {
      const params = machineQuery(1, 99999);
      const response = await getMachines(params);
      const rows = response.machines || [];
      const stamp = new Date().toISOString().split('T')[0];
      const buffer = await contactReminderXlsxArrayBuffer(rows);
      const blob = new Blob([buffer], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `machine_contact_reminders_${stamp}.xlsx`;
      document.body.appendChild(a);
      a.click();
      URL.revokeObjectURL(url);
      a.remove();
    } catch (error) {
      console.error('Contact reminder export failed:', error);
    }
  };

  const handleDownloadRSR = (rsr: MachineRSR, context: MachineActionContext) => {
    const token = getAuthToken();
    const href = rsr.source === 'job'
      ? getRSRDocumentUrl(rsr._id) // already contains ?token=
      : `${getMachineRSRUrl(context.requestedMachineId, rsr._id)}?token=${token}`;
    const link = document.createElement('a');
    link.href = `${href}&disposition=attachment`;
    link.download = rsr.fileName;
    link.target = '_blank';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleViewRSR = (rsr: MachineRSR, context: MachineActionContext) => {
    setPreviewRSR({ rsr, context });
    setShowPreview(true);
  };

  // Only machine-native RSRs carry correctable report metadata, and a retired
  // machine row is never a write target.
  const canEditRSRMetadata = (rsr: MachineRSR, isReadOnlyMachine: boolean) =>
    canManageMachines && !isReadOnlyMachine && rsr.source !== 'job';

  const handleEditRSR = (rsr: MachineRSR, context: MachineActionContext) => {
    setEditingRSR({ rsr, context });
  };

  const handleRSRMetadataSaved = (updated: MachineRSR) => {
    setMachineRSRs((current) =>
      current.map((candidate) =>
        candidate._id === updated._id ? { ...candidate, ...updated } : candidate,
      ),
    );
    setPreviewRSR((current) =>
      current && current.rsr._id === updated._id
        ? { ...current, rsr: { ...current.rsr, ...updated } }
        : current,
    );
    setEditingRSR(null);
  };

  const getPreviewUrl = ({ rsr, context }: { rsr: MachineRSR; context: MachineActionContext }) => {
    const token = getAuthToken();
    if (rsr.source === 'job') {
      // getRSRDocumentUrl already includes ?token=...; append inline flag
      return `${getRSRDocumentUrl(rsr._id)}&inline=1`;
    }
    const url = getMachineRSRUrl(context.requestedMachineId, rsr._id);
    return `${url}?token=${token}&inline=1`;
  };

  const isImageFile = (mimeType: string) => mimeType.startsWith('image/');

  const formatFileSize = (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  const formatDate = (dateString?: string) => {
    if (!dateString) return 'N/A';
    return new Date(dateString).toLocaleDateString('en-ZA', {
      year: 'numeric', month: 'short', day: 'numeric',
    });
  };

  const getCustomerName = (machine: Machine) => {
    if (machine.customer && typeof machine.customer === 'object') return machine.customer.name;
    if (machine.cashCustomer) return machine.cashCustomer;
    if (machine.isRental) return 'Rental Fleet';
    return '—';
  };

  const getCustomerType = (machine: Machine) => {
    if (machine.customer && typeof machine.customer === 'object') return 'regular';
    if (machine.cashCustomer) return 'cash';
    if (machine.isRental) return 'rental';
    return 'unknown';
  };

  const handleOpenReportModal = async () => {
    setShowReportModal(true);
    setReportError(null);
    setReportCustomerId('');
    setLoadingReportCustomers(true);
    try {
      const result = await getCustomersWithMachines();
      setReportCustomers(result.customers || []);
    } catch (err: any) {
      setReportError(err.message || 'Failed to load customers');
    } finally {
      setLoadingReportCustomers(false);
    }
  };

  const handleGenerateReport = async () => {
    if (!reportCustomerId) return;
    const customer = reportCustomers.find(c => c._id === reportCustomerId);
    if (!customer) return;
    setGeneratingReport(true);
    setReportError(null);
    try {
      await downloadMachinePlannerReport(reportCustomerId, customer.name);
      setShowReportModal(false);
    } catch (err: any) {
      setReportError(err.message || 'Failed to generate report');
    } finally {
      setGeneratingReport(false);
    }
  };

  // ---- Job-linked RSR upload (top-level) ----
  const resetJobRSRModal = () => {
    setShowJobRSRModal(false);
    setJobRsrSearch('');
    setJobRsrResults([]);
    setJobRsrSelectedJob(null);
    setJobRsrPinnedMachine(null);
    setJobRsrMachineIds([]);
    setJobRsrMachineResolution(null);
    setJobRsrUploadAttempt(null);
    jobRsrUploadInFlightRef.current = false;
    setJobRsrQuoteDate('');
    setJobRsrJobNumber('');
    setJobRsrValue('');
    setJobRsrDescription('');
    setJobRsrRsrNumber('');
    setJobRsrPoNumber('');
    setJobRsrInvNumber('');
    setJobRsrFile(null);
    setJobRsrWorkDate('');
    setJobRsrCurrentHours('');
    setJobRsrNextServiceHours('');
    setJobRsrNextServiceDate('');
    setJobRsrTech('');
    setJobRsrHoursWorked('');
    setJobRsrComments('');
    setJobRsrError(null);
    if (jobRsrFileInputRef.current) jobRsrFileInputRef.current.value = '';
  };

  const openJobRSRModal = (machine?: Machine, context?: MachineActionContext) => {
    if (machine && (!context || context.isReadOnly || isRetiredMachine(machine))) return;
    setJobRsrSuccess(null);
    setJobRsrPinnedMachine(context || null);
    setShowJobRSRModal(true);
  };

  // Debounced job search
  useEffect(() => {
    if (jobRsrSelectedJob) return; // don't search once a job is picked
    const term = jobRsrSearch.trim();
    if (term.length < 2) {
      setJobRsrResults([]);
      return;
    }
    let cancelled = false;
    setJobRsrSearching(true);
    const handle = setTimeout(async () => {
      try {
        const res = await getJobs({ search: term, limit: 100, allTime: 'true' });
        if (!cancelled) setJobRsrResults(res.jobs || []);
      } catch {
        if (!cancelled) setJobRsrResults([]);
      } finally {
        if (!cancelled) setJobRsrSearching(false);
      }
    }, 300);
    return () => { cancelled = true; clearTimeout(handle); };
  }, [jobRsrSearch, jobRsrSelectedJob]);

  const handleSelectJobForRSR = async (job: Job) => {
    setJobRsrError(null);
    try {
      // Fetch full job to get populated machine details.
      const { job: fullJob } = await getJob(job._id);
      const ids = (fullJob.machines || [])
        .map((m) => (typeof m === 'string' ? m : m?._id))
        .filter(Boolean) as string[];
      setJobRsrMachineResolution(createResolvingMachineResolution(ids));
      const machineResolution = await resolveCanonicalMachineSelections(ids);
      setJobRsrMachineResolution(machineResolution);
      const intendedMachineIds = jobRsrPinnedMachine
        ? [jobRsrPinnedMachine.canonicalMachineId]
        : preserveIntendedMachineIds(ids, machineResolution);
      const resolutionError = machineResolutionMessage(machineResolution, intendedMachineIds);
      if (resolutionBlocksMachineIds(intendedMachineIds, machineResolution)) {
        setJobRsrError(resolutionError || 'One or more job machines could not be resolved safely.');
      }
      if (jobRsrPinnedMachine && !machineResolution.machineIds.includes(jobRsrPinnedMachine.canonicalMachineId)) {
        setJobRsrError(
          `Job ${fullJob.jobNumber} is not linked to the expanded machine. Select a job that contains this machine.`,
        );
        return;
      }
      setJobRsrSelectedJob({ ...fullJob, machines: preserveMachineReferences(fullJob.machines || [], machineResolution) });
      setJobRsrMachineIds(intendedMachineIds);
      // Pre-fill the technician from the job's bookings (still editable).
      const techNames = Array.from(
        new Set(
          (fullJob.bookings || [])
            .map((b: any) => (b.technicianName || '').trim())
            .filter((n: string) => n.length > 0)
        )
      ) as string[];
      if (techNames.length === 0 && fullJob.techBooked && typeof fullJob.techBooked === 'object') {
        const tb = (fullJob.techBooked as any).name;
        if (tb) techNames.push(tb);
      }
      setJobRsrTech(techNames.join(', '));
      // Pre-fill the report fields from the job (all editable).
      setJobRsrQuoteDate(fullJob.dateQuoted ? new Date(fullJob.dateQuoted).toISOString().split('T')[0] : '');
      setJobRsrJobNumber(fullJob.jobNumber || '');
      setJobRsrValue(fullJob.valueExVat != null ? String(fullJob.valueExVat) : '');
      setJobRsrDescription(
        typeof fullJob.description === 'object'
          ? (fullJob.description?.name || '')
          : (fullJob.description || '')
      );
      setJobRsrRsrNumber(fullJob.rsrNumber || '');
      setJobRsrPoNumber(fullJob.poNumber || '');
      setJobRsrInvNumber(fullJob.invNumber || '');
      setJobRsrComments(fullJob.feedback || fullJob.notes || '');
      const totalHrs = (fullJob.bookings || []).reduce((s: number, b: any) => s + (b.hoursWorked || 0), 0);
      setJobRsrHoursWorked(totalHrs ? String(totalHrs) : '');
      setJobRsrResults([]);
    } catch (err: any) {
      setJobRsrError(err.message || 'Failed to load job');
    }
  };

  const toggleJobRsrMachine = (id: string) => {
    setJobRsrMachineIds(prev =>
      prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
    );
  };

  const retryJobRsrMachineResolution = async () => {
    if (!jobRsrSelectedJob) return;
    const intendedMachineIds = [...jobRsrMachineIds];
    setJobRsrError(null);
    try {
      setJobRsrMachineResolution(createResolvingMachineResolution(intendedMachineIds));
      const resolution = await resolveCanonicalMachineSelections(intendedMachineIds);
      setJobRsrMachineResolution(resolution);
      const retainedMachineIds = preserveIntendedMachineIds(intendedMachineIds, resolution);
      setJobRsrMachineIds(retainedMachineIds);
      if (resolutionBlocksMachineIds(retainedMachineIds, resolution)) {
        setJobRsrError(machineResolutionMessage(resolution, retainedMachineIds) || 'One or more intended machines could not be resolved safely.');
      }
    } catch (err: unknown) {
      setJobRsrError(`${err instanceof Error ? err.message : 'Machine resolution failed'} The complete intended target set was retained for retry.`);
    }
  };

  const handleUploadJobRSR = async () => {
    const uploadContext = jobRsrPinnedMachine;
    if (!jobRsrSelectedJob) {
      setJobRsrError('Select a job first');
      return;
    }
    if (!jobRsrFile) {
      setJobRsrError('Please attach the RSR file');
      return;
    }
    if (!jobRsrWorkDate) {
      setJobRsrError('Date on RSR is required');
      return;
    }
    if (jobRsrMachineIds.length === 0) {
      setJobRsrError('Select at least one machine to receive the RSR');
      return;
    }
    let machineResolution: MachineResolutionSnapshot<Machine>;
    try {
      setJobRsrMachineResolution(createResolvingMachineResolution(jobRsrMachineIds));
      machineResolution = await resolveCanonicalMachineSelections(jobRsrMachineIds);
    } catch (err: unknown) {
      setJobRsrError(`${err instanceof Error ? err.message : 'Machine resolution failed'} The complete intended target set was retained for retry.`);
      return;
    }
    setJobRsrMachineResolution(machineResolution);
    const resolutionError = machineResolutionMessage(machineResolution, jobRsrMachineIds);
    if (resolutionBlocksMachineIds(jobRsrMachineIds, machineResolution) || machineResolution.machineIds.length === 0) {
      setJobRsrMachineIds(preserveIntendedMachineIds(jobRsrMachineIds, machineResolution));
      setJobRsrError(resolutionError || 'At least one resolved machine target is required before uploading an RSR.');
      return;
    }
    const expectedMachineIds = machineResolution.machineIds;
    if (expectedMachineIds.join(',') !== jobRsrMachineIds.join(',')) {
      setJobRsrMachineIds(expectedMachineIds);
    }
    if (
      jobRsrPinnedMachine &&
      (expectedMachineIds.length !== 1 || expectedMachineIds[0] !== jobRsrPinnedMachine.canonicalMachineId)
    ) {
      setJobRsrError('The expanded machine is no longer the selected RSR target. Reopen the upload form and try again.');
      return;
    }
    if (jobRsrUploadInFlightRef.current) return;
    const attempt = createOrReuseRSRUploadAttempt(jobRsrUploadAttempt, {
      routeType: 'unified_machine',
      file: jobRsrFile,
      jobId: jobRsrSelectedJob._id,
      targetMachineIds: expectedMachineIds,
      metadata: {
        title: jobRsrRsrNumber.trim() ? `RSR ${jobRsrRsrNumber.trim()} · Job ${jobRsrSelectedJob.jobNumber}` : `Job ${jobRsrSelectedJob.jobNumber}`,
        workDate: jobRsrWorkDate,
        jobNumber: jobRsrJobNumber.trim() || undefined,
        quoteDate: jobRsrQuoteDate || undefined,
        value: jobRsrValue || undefined,
        description: jobRsrDescription.trim() || undefined,
        rsrNumber: jobRsrRsrNumber.trim() || undefined,
        poNumber: jobRsrPoNumber.trim() || undefined,
        invNumber: jobRsrInvNumber.trim() || undefined,
        currentHours: jobRsrCurrentHours || undefined,
        nextServiceHours: jobRsrNextServiceHours || undefined,
        nextServiceDate: jobRsrNextServiceDate || undefined,
        tech: jobRsrTech.trim() || undefined,
        hoursWorked: jobRsrHoursWorked || undefined,
        comments: jobRsrComments.trim() || undefined,
      },
    });
    jobRsrUploadInFlightRef.current = true;
    setJobRsrUploadAttempt(attempt);
    setJobRsrUploading(true);
    setJobRsrError(null);
    setJobRsrSuccess(null);
    try {
      const result = await uploadRSR({
        file: jobRsrFile,
        jobId: jobRsrSelectedJob._id,
        machineIds: expectedMachineIds,
        title: jobRsrRsrNumber.trim()
          ? `RSR ${jobRsrRsrNumber.trim()} · Job ${jobRsrSelectedJob.jobNumber}`
          : `Job ${jobRsrSelectedJob.jobNumber}`,
        workDate: jobRsrWorkDate,
        jobNumber: jobRsrJobNumber.trim() || undefined,
        quoteDate: jobRsrQuoteDate || undefined,
        value: jobRsrValue ? Number(jobRsrValue) : undefined,
        description: jobRsrDescription.trim() || undefined,
        rsrNumber: jobRsrRsrNumber.trim() || undefined,
        poNumber: jobRsrPoNumber.trim() || undefined,
        invNumber: jobRsrInvNumber.trim() || undefined,
        currentHours: jobRsrCurrentHours ? Number(jobRsrCurrentHours) : undefined,
        nextServiceHours: jobRsrNextServiceHours ? Number(jobRsrNextServiceHours) : undefined,
        nextServiceDate: jobRsrNextServiceDate || undefined,
        tech: jobRsrTech.trim() || undefined,
        hoursWorked: jobRsrHoursWorked ? Number(jobRsrHoursWorked) : undefined,
        comments: jobRsrComments.trim() || undefined,
        attempt,
      });
      const retainedAttempt = retainRSRUploadOperation(attempt, result.operationId);
      setJobRsrUploadAttempt(retainedAttempt);
      if (result.state !== 'COMMITTED') {
        setJobRsrError('RSR upload is pending recovery. Retry will use the same upload attempt.');
        return;
      }

      await loadMachines(pagination.page);
      // Refresh only the immutable expanded-row context that initiated this upload.
      if (
        uploadContext
        && isCurrentMachineActionRequest(uploadContext, machineRequestGenerationRef.current)
        && result.targetMachineIds.includes(uploadContext.canonicalMachineId)
      ) {
        const rsrs = await getMachineRSRs(uploadContext.requestedMachineId);
        if (isCurrentMachineActionRequest(uploadContext, machineRequestGenerationRef.current)) {
          setMachineRSRs(rsrs);
        }
      }

      const attachedMachineIds = new Set(result.targetMachineIds);
      const missingMachineIds = expectedMachineIds.filter((machineId) => !attachedMachineIds.has(machineId));
      if (
        result.attachedCount !== expectedMachineIds.length ||
        result.documents.length !== expectedMachineIds.length ||
        result.rsrDocumentIds.length !== expectedMachineIds.length ||
        missingMachineIds.length > 0
      ) {
        setJobRsrError(
          `RSR upload was incomplete: attached to ${result.attachedCount} of ${expectedMachineIds.length} selected machines. The upload form has been kept open.`,
        );
        return;
      }

      setJobRsrSuccess({
        message: `RSR uploaded successfully to ${result.attachedCount} ${result.attachedCount === 1 ? 'machine' : 'machines'}.`,
        machineIds: result.targetMachineIds,
      });
      setJobRsrUploadAttempt(clearCommittedRSRUploadAttempt(retainedAttempt, result.state));
      resetJobRSRModal();
    } catch (err: any) {
      setJobRsrError(`${err.message || 'Failed to upload RSR'} The complete target set and upload attempt were retained for retry.`);
    } finally {
      jobRsrUploadInFlightRef.current = false;
      setJobRsrUploading(false);
    }
  };

  // Machine dedup is hidden for now: merging duplicate machines can orphan RSR /
  // job links. Re-enable once the dedup-on-create work is in place.
  const SHOW_DEDUP_TOOL = false;

  return (
    <div className="p-6 max-w-7xl mx-auto">
      {/* Header */}
      <div className="mb-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold text-slate-800 flex items-center gap-2">
              <Cog className="w-7 h-7 text-amber-600" />
              Machines
            </h1>
            <p className="text-slate-600 mt-1">
              View, manage, and edit all machines. Click a row to view details and RSR documents.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {isSuperAdmin && (
              <button
                onClick={() => setShowCreateModal(true)}
                className="flex items-center justify-center gap-2 w-40 h-14 px-3 bg-gradient-to-r from-amber-500 to-amber-600 text-white rounded-lg hover:from-amber-600 hover:to-amber-700 shadow-sm transition-all text-sm font-medium text-center leading-tight"
              >
                <Plus className="w-4 h-4 shrink-0" />
                Add Machine
              </button>
            )}
            {isSuperAdmin && (
              <button
                onClick={() => setShowImportWizard(true)}
                className="flex items-center justify-center gap-2 w-40 h-14 px-3 bg-gradient-to-r from-blue-600 to-blue-700 text-white rounded-lg hover:from-blue-700 hover:to-blue-800 shadow-sm transition-all text-sm font-medium text-center leading-tight"
              >
                <Upload className="w-4 h-4 shrink-0" />
                Import Machines
              </button>
            )}
            {isSuperAdmin && (
              <button
                onClick={() => setShowContactReminderImport(true)}
                className="flex items-center justify-center gap-2 w-40 h-14 px-3 bg-gradient-to-r from-indigo-600 to-indigo-700 text-white rounded-lg hover:from-indigo-700 hover:to-indigo-800 shadow-sm transition-all text-sm font-medium text-center leading-tight"
              >
                <Bell className="w-4 h-4 shrink-0" />
                Import Contact Reminders
              </button>
            )}
            {isSuperAdmin && SHOW_DEDUP_TOOL && (
              <button
                onClick={async () => {
                  setShowDedupModal(true);
                  setDedupPreview(null);
                  setDedupResult(null);
                  setDedupError(null);
                  setDedupLoading(true);
                  try {
                    const res = await previewDedupMachines();
                    setDedupPreview(res.data);
                  } catch (err: any) {
                    setDedupError(err.message || 'Failed to load dedup preview');
                  } finally {
                    setDedupLoading(false);
                  }
                }}
                className="flex items-center justify-center gap-2 w-40 h-14 px-3 bg-gradient-to-r from-orange-500 to-orange-600 text-white rounded-lg hover:from-orange-600 hover:to-orange-700 shadow-sm transition-all text-sm font-medium text-center leading-tight"
              >
                <ShieldAlert className="w-4 h-4 shrink-0" />
                Deduplicate
              </button>
            )}
            <button
              onClick={() => openJobRSRModal()}
              className="flex items-center justify-center gap-2 w-40 h-14 px-3 bg-gradient-to-r from-purple-600 to-purple-700 text-white rounded-lg hover:from-purple-700 hover:to-purple-800 shadow-sm transition-all text-sm font-medium text-center leading-tight"
            >
              <Upload className="w-4 h-4 shrink-0" />
              Upload RSR
            </button>
            <button
              onClick={handleOpenReportModal}
              className="flex items-center justify-center gap-2 w-40 h-14 px-3 bg-gradient-to-r from-green-600 to-green-700 text-white rounded-lg hover:from-green-700 hover:to-green-800 shadow-sm transition-all text-sm font-medium text-center leading-tight"
            >
              <FileSpreadsheet className="w-4 h-4 shrink-0" />
              Generate Machine Report
            </button>
            <button
              onClick={handleExportCSV}
              className="flex items-center justify-center gap-2 w-40 h-14 px-3 bg-gradient-to-r from-teal-600 to-teal-700 text-white rounded-lg hover:from-teal-700 hover:to-teal-800 shadow-sm transition-all text-sm font-medium text-center leading-tight"
            >
              <Download className="w-4 h-4 shrink-0" />
              Export Machine List
            </button>
            {isSuperAdmin && (
              <button
                onClick={handleExportContactReminders}
                className="flex items-center justify-center gap-2 w-40 h-14 px-3 bg-gradient-to-r from-cyan-600 to-cyan-700 text-white rounded-lg hover:from-cyan-700 hover:to-cyan-800 shadow-sm transition-all text-sm font-medium text-center leading-tight"
              >
                <Download className="w-4 h-4 shrink-0" />
                Export Contact Reminders
              </button>
            )}
          </div>
        </div>
      </div>

      {showBulkQrPrint && <BulkMachineQrPrint customers={customers} onClose={() => setShowBulkQrPrint(false)} />}
      {canManageMachines && <button type="button" onClick={() => setShowBulkQrPrint(true)} className="mb-4 inline-flex items-center gap-2 rounded-lg bg-slate-800 px-4 py-3 text-white"><QrCode className="w-4 h-4" />Bulk Print QR Codes</button>}

      {jobRsrSuccess && (
        <div className="mb-6 flex items-center gap-2 rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-700">
          <CheckCircle2 className="h-4 w-4 flex-shrink-0" />
          {jobRsrSuccess.message}
        </div>
      )}

      {/* Tabs */}
      {canVerifyReadings && (
        <div className="mb-6 border-b border-slate-200 flex gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('list')}
            className={`px-4 py-2 text-sm font-medium border-b-2 -mb-px transition-colors flex items-center gap-2 ${
              activeTab === 'list'
                ? 'border-amber-500 text-amber-700'
                : 'border-transparent text-slate-500 hover:text-slate-700'
            }`}
          >
            <Cog className="w-4 h-4" />
            Machines
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('verify')}
            className={`px-4 py-2 text-sm font-medium border-b-2 -mb-px transition-colors flex items-center gap-2 ${
              activeTab === 'verify'
                ? 'border-amber-500 text-amber-700'
                : 'border-transparent text-slate-500 hover:text-slate-700'
            }`}
          >
            <QrCode className="w-4 h-4" />
            Verify Readings
          </button>
        </div>
      )}

      {activeTab === 'verify' && canVerifyReadings && (
        <PendingMachineReadings />
      )}

      <div className={activeTab === 'list' ? '' : 'hidden'}>
      {/* Filters Bar */}
      <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-4 mb-6">
        {/* Ownership Toggle */}
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit mb-3">
          <button
            onClick={() => setOwnershipFilter('ars_rental')}
            className={`px-4 py-1.5 rounded-md text-sm font-medium transition-colors ${
              ownershipFilter === 'ars_rental'
                ? 'bg-white text-blue-700 shadow-sm'
                : 'text-slate-500 hover:text-slate-700'
            }`}
          >
            ARS Rental Units
          </button>
          <button
            onClick={() => setOwnershipFilter('customer')}
            className={`px-4 py-1.5 rounded-md text-sm font-medium transition-colors ${
              ownershipFilter === 'customer'
                ? 'bg-white text-blue-700 shadow-sm'
                : 'text-slate-500 hover:text-slate-700'
            }`}
          >
            Customer's Own
          </button>
          <button
            onClick={() => setOwnershipFilter('')}
            className={`px-4 py-1.5 rounded-md text-sm font-medium transition-colors ${
              ownershipFilter === ''
                ? 'bg-white text-blue-700 shadow-sm'
                : 'text-slate-500 hover:text-slate-700'
            }`}
          >
            All Machines
          </button>
          <button
            onClick={() => setOwnershipFilter('archived')}
            className={`px-4 py-1.5 rounded-md text-sm font-medium transition-colors ${
              ownershipFilter === 'archived'
                ? 'bg-white text-amber-600 shadow-sm'
                : 'text-slate-500 hover:text-slate-700'
            }`}
          >
            Archived
          </button>
        </div>

        <div className="flex flex-col sm:flex-row gap-3">
          {/* Search */}
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by make, model, or serial number..."
              className="w-full pl-10 pr-4 py-2.5 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent text-sm"
            />
          </div>

          {/* Customer Filter */}
          <div className="relative sm:w-64">
            <Filter className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
            <select
              value={customerFilter}
              onChange={(e) => setCustomerFilter(e.target.value)}
              className="w-full pl-10 pr-4 py-2.5 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent text-sm appearance-none bg-white"
            >
              <option value="">All Customers</option>
              {customers.map(c => (
                <option key={c._id} value={c._id}>{c.name}</option>
              ))}
            </select>
          </div>

          {/* Clear Filters */}
          {(searchQuery || customerFilter) && (
            <button
              onClick={() => { setSearchQuery(''); setCustomerFilter(''); }}
              className="flex items-center gap-1.5 px-3 py-2.5 text-sm text-slate-600 hover:text-slate-800 border border-slate-300 rounded-lg hover:bg-slate-50"
            >
              <X className="w-4 h-4" />
              Clear
            </button>
          )}
        </div>

        {/* Results count */}
        <div className="mt-3 text-sm text-slate-500">
          {loading ? 'Loading...' : `${pagination.total} machine${pagination.total !== 1 ? 's' : ''} found`}
        </div>
        {actionMessage && (
          <p className="mt-2 text-sm font-medium text-green-700">{actionMessage}</p>
        )}
      </div>

      {/* Machines Table */}
      <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
        {loading ? (
          <div className="flex items-center justify-center py-16">
            <Loader2 className="w-8 h-8 text-slate-400 animate-spin" />
          </div>
        ) : machines.length === 0 ? (
          <div className="text-center py-16 text-slate-500">
            <Cog className="w-14 h-14 mx-auto mb-3 text-slate-300" />
            <p className="text-lg font-medium">No machines found</p>
            <p className="text-sm mt-1">Try adjusting your search or filters</p>
          </div>
        ) : (
          <>
            {/* Table Header */}
            <div className="grid grid-cols-12 gap-2 px-4 py-3 bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-500 uppercase tracking-wider">
              {(['make', 'serialNumber', 'customer', 'machineHours'] as const).map((field, i) => {
                const labels: Record<string, string> = { make: 'Machine', serialNumber: 'Serial Number', customer: 'Customer', machineHours: 'Service Info' };
                const spans = [3, 2, 3, 2];
                const isActive = sortField === field;
                return (
                  <div
                    key={field}
                    className={`col-span-${spans[i]} flex items-center gap-1 cursor-pointer select-none hover:text-slate-800 transition-colors ${isActive ? 'text-amber-600' : ''}`}
                    onClick={() => handleSort(field)}
                  >
                    {labels[field]}
                    <span className="inline-flex flex-col leading-none">
                      <ChevronUp className={`w-2.5 h-2.5 -mb-0.5 ${isActive && sortDir === 'asc' ? 'text-amber-600' : 'text-slate-300'}`} />
                      <ChevronDown className={`w-2.5 h-2.5 ${isActive && sortDir === 'desc' ? 'text-amber-600' : 'text-slate-300'}`} />
                    </span>
                  </div>
                );
              })}
              <div className="col-span-1">RSRs</div>
              <div className="col-span-1"></div>
            </div>

            {/* Table Body */}
            {machines.map((machine) => {
              const isExpanded = expandedMachineId === machine._id;
              const isEditing = editingMachine?._id === machine._id;
              const custType = getCustomerType(machine);
              const isReadOnlyMachine = isRetiredMachine(machine);
              const officeArchived = isOfficeArchivedMachine(machine);
              const hasCanonicalResolution = hasConfirmedCanonicalResolution(machine);
              const rsrContext = machineRSRContext?.requestedMachineId === machine._id
                ? machineRSRContext
                : null;

              return (
                <div key={machine._id} className={`border-b border-slate-100 last:border-0 ${isExpanded ? 'bg-amber-50/40' : ''}`}>
                  {/* Row */}
                  <div
                    data-machine-id={machine._id}
                    onClick={() => handleRowClick(machine)}
                    className={`grid grid-cols-12 gap-2 px-4 py-3.5 cursor-pointer hover:bg-slate-50 transition-colors items-center ${
                      isExpanded ? 'bg-amber-50/60 hover:bg-amber-50/80' : ''
                    }`}
                  >
                    {/* Machine Make/Model */}
                    <div className="col-span-3 flex items-center gap-2.5">
                      <Cog className={`w-5 h-5 flex-shrink-0 ${isExpanded ? 'text-amber-600' : 'text-slate-400'}`} />
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-800 truncate flex items-center gap-1.5">
                          {machine.make} {machine.model}
                          {isReadOnlyMachine && (
                            <span className="text-[10px] font-medium text-amber-700 bg-amber-100 border border-amber-200 px-1.5 py-0.5 rounded-full flex-shrink-0">
                              Dedup retired
                            </span>
                          )}
                          {officeArchived && (
                            <span className="text-[10px] font-medium text-slate-700 bg-slate-100 border border-slate-300 px-1.5 py-0.5 rounded-full flex-shrink-0">
                              Office archived
                            </span>
                          )}
                        </div>
                        {machine.assetNumber && (
                          <div className="text-xs text-slate-400">Asset: {machine.assetNumber}</div>
                        )}
                        {machine.currentLocation && (
                          <div className="text-xs text-slate-400">Loc: {machine.currentLocation}</div>
                        )}
                      </div>
                    </div>

                    {/* Serial Number */}
                    <div className="col-span-2 text-sm text-slate-600 font-mono truncate">
                      {machine.serialNumber}
                    </div>

                    {/* Customer */}
                    <div className="col-span-3 flex items-center gap-2 min-w-0">
                      <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium truncate ${
                        custType === 'regular' ? 'bg-blue-100 text-blue-700' :
                        custType === 'cash' ? 'bg-green-100 text-green-700' :
                        custType === 'rental' ? 'bg-purple-100 text-purple-700' :
                        'bg-slate-100 text-slate-500'
                      }`}>
                        {custType === 'regular' ? <Building2 className="w-3 h-3 flex-shrink-0" /> : null}
                        <span className="truncate">{getCustomerName(machine)}</span>
                      </span>
                    </div>

                    {/* Service Info */}
                    <div className="col-span-2 text-sm text-slate-500">
                      {machine.serviceType === 'date' ? (
                        <span className="flex items-center gap-1">
                          <Calendar className="w-3.5 h-3.5 flex-shrink-0" />
                          <span className="truncate">
                            {machine.nextServiceDate ? formatDate(machine.nextServiceDate) : 'Not set'}
                          </span>
                        </span>
                      ) : (
                        <span className="flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5 flex-shrink-0" />
                          {machine.machineHours || 0}h / {machine.nextServiceHours || 0}h
                        </span>
                      )}
                    </div>

                    {/* RSR Count */}
                    <div className="col-span-1">
                      {(() => {
                        const total =
                          (machine.rsrDocuments?.length || 0) +
                          (machine.jobRSRDocumentsCount || 0);
                        return total > 0 ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-red-100 text-red-700">
                            <FileText className="w-3 h-3" />
                            {total}
                          </span>
                        ) : (
                          <span className="text-xs text-slate-400">—</span>
                        );
                      })()}
                    </div>

                    {/* Expand Arrow */}
                    <div className="col-span-1 flex justify-end">
                      {isExpanded ? (
                        <ChevronUp className="w-5 h-5 text-amber-600" />
                      ) : (
                        <ChevronDown className="w-5 h-5 text-slate-400" />
                      )}
                    </div>
                  </div>

                  {/* Expanded Detail Panel */}
                  {isExpanded && (
                    <div className="px-4 pb-4">
                      <div className="bg-white rounded-lg border border-slate-200 overflow-hidden">
                        {/* Detail Header */}
                        <div className="flex items-center justify-between px-5 py-3 bg-slate-50 border-b border-slate-200">
                          <h3 className="font-semibold text-slate-800 flex items-center gap-2">
                            <Cog className="w-4 h-4 text-amber-600" />
                            {machine.make} {machine.model}
                            <span className="text-sm font-normal text-slate-500">— S/N: {machine.serialNumber}</span>
                          </h3>
                          <div className="flex items-center gap-2">
                            {!isEditing ? (
                              <>
                               {!isReadOnlyMachine && !officeArchived && (
                              <button
                                onClick={(e) => { e.stopPropagation(); handleEdit(machine); }}
                                className="flex items-center gap-1.5 px-3 py-1.5 text-sm bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                                Edit
                              </button>
                              )}
                               {canManageMachines && !isReadOnlyMachine && !officeArchived && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setArchiveTarget(machine);
                                    setArchiveReason('');
                                    setArchiveError(null);
                                  }}
                                  className="flex items-center gap-1.5 px-3 py-1.5 text-sm border border-slate-300 text-slate-700 rounded-lg hover:bg-slate-100 transition-colors"
                                >
                                  Archive
                                </button>
                               )}
                               {canManageMachines && officeArchived && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setRestoreTarget(machine);
                                    setRestoreError(null);
                                  }}
                                  className="flex items-center gap-1.5 px-3 py-1.5 text-sm bg-amber-500 text-white rounded-lg hover:bg-amber-600 transition-colors"
                                >
                                  Restore
                                </button>
                               )}
                               {!isReadOnlyMachine && !officeArchived && machine.cashCustomer && (
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setRelinkMachine(machine);
                                    setRelinkCustomerId('');
                                    setRelinkError(null);
                                  }}
                                  className="flex items-center gap-1.5 px-3 py-1.5 text-sm bg-amber-500 text-white rounded-lg hover:bg-amber-600 transition-colors"
                                  title="Re-link this machine from a cash customer to a proper customer record"
                                >
                                  <Link className="w-3.5 h-3.5" />
                                  Re-Link
                                </button>
                              )}
                              </>
                            ) : (
                              <>
                                <button
                                  onClick={(e) => { e.stopPropagation(); handleSave(); }}
                                  disabled={saving}
                                  className="flex items-center gap-1.5 px-3 py-1.5 text-sm bg-green-600 text-white rounded-lg hover:bg-green-700 disabled:opacity-50 transition-colors"
                                >
                                  {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                                  Save
                                </button>
                                <button
                                  onClick={(e) => { e.stopPropagation(); handleCancelEdit(); }}
                                  className="flex items-center gap-1.5 px-3 py-1.5 text-sm text-slate-600 border border-slate-300 rounded-lg hover:bg-slate-100 transition-colors"
                                >
                                  Cancel
                                </button>
                              </>
                            )}
                          </div>
                        </div>

                        {/* Detail Body */}
                        <div className="p-5">
                          {hasCanonicalResolution && (
                            <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                              <div>
                                <p className="font-medium">This retired machine has been consolidated into the canonical machine.</p>
                                <p className="mt-0.5 text-xs text-amber-800">Retained documents and history remain available here for audit.</p>
                              </div>
                              <button
                                type="button"
                                onClick={() => handleFindCanonicalMachine(machine)}
                                className="rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-medium text-amber-800 hover:bg-amber-100"
                              >
                                Find canonical machine
                              </button>
                            </div>
                          )}
                          {isEditing ? (
                            /* Edit Form */
                            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                              <div>
                                <label className="block text-xs font-semibold text-slate-500 uppercase mb-1">Make</label>
                                <input
                                  type="text"
                                  value={editForm.make || ''}
                                  onChange={(e) => setEditForm({ ...editForm, make: e.target.value })}
                                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                                />
                              </div>
                              <div>
                                <label className="block text-xs font-semibold text-slate-500 uppercase mb-1">Model</label>
                                <input
                                  type="text"
                                  value={editForm.model || ''}
                                  onChange={(e) => setEditForm({ ...editForm, model: e.target.value })}
                                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                                />
                              </div>
                              <div>
                                <label className="block text-xs font-semibold text-slate-500 uppercase mb-1">Serial Number</label>
                                <input
                                  type="text"
                                  value={editForm.serialNumber || ''}
                                  onChange={(e) => setEditForm({ ...editForm, serialNumber: e.target.value })}
                                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                                />
                              </div>
                              <div>
                                <label className="block text-xs font-semibold text-slate-500 uppercase mb-1">Asset Number</label>
                                <input
                                  type="text"
                                  value={editForm.assetNumber || ''}
                                  onChange={(e) => setEditForm({ ...editForm, assetNumber: e.target.value })}
                                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                                />
                              </div>
                              <div>
                                <label className="block text-xs font-semibold text-slate-500 uppercase mb-1">Year of Manufacture</label>
                                <input
                                  type="number"
                                  min={1800}
                                  max={new Date().getFullYear()}
                                  value={(editForm as any).yearOfManufacture || ''}
                                  onChange={(e) => setEditForm({ ...editForm, yearOfManufacture: e.target.value } as any)}
                                  placeholder="e.g. 2015"
                                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                                />
                              </div>
                              {editingMachine?._id && (
                                <div className="md:col-span-2">
                                  <MachineQrPanel
                                    machineId={editingMachine._id}
                                    make={editForm.make || editingMachine.make}
                                    model={editForm.model || editingMachine.model}
                                    serialNumber={editForm.serialNumber || editingMachine.serialNumber}
                                    assetNumber={editForm.assetNumber || editingMachine.assetNumber}
                                  />
                                </div>
                              )}
                              <div>
                                <label className="block text-xs font-semibold text-slate-500 uppercase mb-1">Current Location</label>
                                <input
                                  type="text"
                                  value={(editForm as any).currentLocation || ''}
                                  onChange={(e) => setEditForm({ ...editForm, currentLocation: e.target.value } as any)}
                                  placeholder="e.g. Site A, Workshop, Client premises"
                                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                                />
                              </div>
                              <div>
                                <label className="block text-xs font-semibold text-slate-500 uppercase mb-1">Machine Type</label>
                                <select
                                  value={(editForm as any).machineType || ''}
                                  onChange={(e) => setEditForm({ ...editForm, machineType: e.target.value } as any)}
                                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                                >
                                  <option value="">Select type</option>
                                  {machineTypes.length > 0
                                    ? machineTypes.map(mt => (
                                        <option key={mt._id} value={mt.name}>{mt.name}</option>
                                      ))
                                    : (
                                      <>
                                        <option value="Generator">Generator</option>
                                        <option value="Genset">Genset</option>
                                        <option value="Compressor oil free">Compressor oil free</option>
                                        <option value="Compressor oil injection">Compressor oil injection</option>
                                        <option value="Diesel reciprocating compressor">Diesel reciprocating compressor</option>
                                        <option value="Dryer">Dryer</option>
                                        <option value="Blower">Blower</option>
                                        <option value="Vacuum pump">Vacuum pump</option>
                                        <option value="Air Receiver">Air Receiver</option>
                                      </>
                                    )
                                  }
                                </select>
                              </div>
                              <div>
                                <label className="block text-xs font-semibold text-slate-500 uppercase mb-1">Unit Ownership</label>
                                <select
                                  value={(editForm as any).ownershipType || 'customer'}
                                  onChange={(e) => setEditForm({ ...editForm, ownershipType: e.target.value as 'customer' | 'ars_rental' } as any)}
                                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:border-transparent bg-white"
                                >
                                  <option value="customer">Customer's Own Machine</option>
                                  <option value="ars_rental">ARS Rental Unit</option>
                                </select>
                              </div>
                              <div>
                                <label className="block text-xs font-semibold text-slate-500 uppercase mb-1">Linked Customer</label>
                                <select
                                  value={(editForm as any).customerId || ''}
                                  onChange={(e) => setEditForm({ ...editForm, customerId: e.target.value, cashCustomer: '' } as any)}
                                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:border-transparent bg-white"
                                >
                                  <option value="">— No linked customer —</option>
                                  {(() => {
                                    const linked = editingMachine?.customer && typeof editingMachine.customer === 'object'
                                      ? editingMachine.customer
                                      : null;
                                    const linkedId = linked?._id || (typeof editingMachine?.customer === 'string' ? editingMachine.customer : '');
                                    if (!linkedId || customers.some((customer) => customer._id === linkedId)) return null;
                                    const linkedName = linked?.name || 'Current customer';
                                    return (
                                      <option value={linkedId}>
                                        {linkedName}{customers.length > 0 ? ' (Archived)' : ''}
                                      </option>
                                    );
                                  })()}
                                  {customers.map(c => (
                                    <option key={c._id} value={c._id}>{c.name}</option>
                                  ))}
                                </select>
                                <p className="text-xs text-slate-400 mt-0.5">Selecting a customer clears the Cash Customer field</p>
                              </div>
                              <div>
                                <label className="block text-xs font-semibold text-slate-500 uppercase mb-1">Cash Customer</label>
                                <input
                                  type="text"
                                  value={editForm.cashCustomer || ''}
                                  onChange={(e) => setEditForm({ ...editForm, cashCustomer: e.target.value, customerId: '' } as any)}
                                  placeholder="Only if not a linked customer"
                                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                                />
                              </div>
                              <div>
                                <label className="block text-xs font-semibold text-slate-500 uppercase mb-1">Service Type</label>
                                <select
                                  value={editForm.serviceType || 'hours'}
                                  onChange={(e) => setEditForm({ ...editForm, serviceType: e.target.value as 'hours' | 'date' })}
                                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:border-transparent bg-white"
                                >
                                  <option value="hours">Hours Based</option>
                                  <option value="date">Date Based</option>
                                </select>
                              </div>
                              {editForm.serviceType !== 'date' && (
                                <>
                                  <div>
                                    <label className="block text-xs font-semibold text-slate-500 uppercase mb-1">Machine Hours</label>
                                    <input
                                      type="number"
                                      value={editForm.machineHours || 0}
                                      onChange={(e) => setEditForm({ ...editForm, machineHours: parseInt(e.target.value) || 0 })}
                                      className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                                    />
                                    <p className="mt-1 text-xs text-slate-500">Editing hours here corrects stored data. Use Capture meter reading below for a new observation.</p>
                                    <MachineReadingTimestamps machineId={machine._id} />
                                  </div>
                                  <div>
                                    <label className="block text-xs font-semibold text-slate-500 uppercase mb-1">Next Service Hours</label>
                                    <input
                                      type="number"
                                      value={editForm.nextServiceHours || 0}
                                      onChange={(e) => setEditForm({ ...editForm, nextServiceHours: parseInt(e.target.value) || 0 })}
                                      className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                                    />
                                  </div>
                                  <div>
                                    <label className="block text-xs font-semibold text-slate-500 uppercase mb-1">Load Hours</label>
                                    <input
                                      type="number"
                                      min="0"
                                      step="any"
                                      placeholder="Optional"
                                      value={editForm.loadHours ?? ''}
                                      onChange={(e) => setEditForm({ ...editForm, loadHours: e.target.value })}
                                      className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                                    />
                                  </div>
                                </>
                              )}
                              {editForm.serviceType === 'date' && (
                                <>
                                  <div>
                                    <label className="block text-xs font-semibold text-slate-500 uppercase mb-1">Last Service Date</label>
                                    <SmartDateInput
                                      value={editForm.lastServiceDate || ''}
                                      onChange={(e) => setEditForm({ ...editForm, lastServiceDate: e.target.value })}
                                      className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                                    />
                                  </div>
                                  <div>
                                    <label className="block text-xs font-semibold text-slate-500 uppercase mb-1">Next Service Date</label>
                                    <SmartDateInput
                                      value={editForm.nextServiceDate || ''}
                                      onChange={(e) => setEditForm({ ...editForm, nextServiceDate: e.target.value })}
                                      className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                                    />
                                  </div>
                                </>
                              )}
                              <div>
                                <label className="block text-xs font-semibold text-slate-500 uppercase mb-1">Last Oil Sample Date</label>
                                <SmartDateInput
                                  value={editForm.lastOilSampleDate || ''}
                                  onChange={(e) => setEditForm({ ...editForm, lastOilSampleDate: e.target.value })}
                                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                                />
                              </div>
                              <div className="md:col-span-3">
                                <label className="block text-xs font-semibold text-slate-500 uppercase mb-1">Oil Sample Comment</label>
                                <input
                                  type="text"
                                  value={editForm.oilSampleComment || ''}
                                  onChange={(e) => setEditForm({ ...editForm, oilSampleComment: e.target.value })}
                                  placeholder="Feedback on oil sample result..."
                                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                                />
                              </div>
                              <div className="md:col-span-3">
                                <div className="border-t border-slate-200 pt-4 mb-3">
                                  <h4 className="text-xs font-bold text-slate-500 uppercase tracking-wide flex items-center gap-1.5">
                                    <span>📱</span> WhatsApp Reading Reminders
                                  </h4>
                                </div>
                              </div>
                              <div>
                                <label className="block text-xs font-semibold text-slate-500 uppercase mb-1">Contact Person</label>
                                <input
                                  type="text"
                                  value={(editForm as any).contactPerson || ''}
                                  onChange={(e) => setEditForm({ ...editForm, contactPerson: e.target.value } as any)}
                                  placeholder="e.g. John Smith"
                                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                                />
                                {!(editForm as any).contactPerson && editingMachine?.customer && typeof editingMachine.customer === 'object' && (editingMachine.customer as any).defaultContactPerson && (
                                  <p className="text-xs text-blue-500 mt-0.5">Fallback: {(editingMachine.customer as any).defaultContactPerson}</p>
                                )}
                              </div>
                              <div>
                                <label className="block text-xs font-semibold text-slate-500 uppercase mb-1">WhatsApp Number</label>
                                <div className="flex gap-2">
                                  <input
                                    type="text"
                                    value={(editForm as any).whatsAppNumber || ''}
                                    onChange={(e) => { setEditForm({ ...editForm, whatsAppNumber: e.target.value } as any); setWhatsAppTestResult(null); }}
                                    placeholder="+27831234567"
                                    className="flex-1 px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                                  />
                                  <button
                                    type="button"
                                    disabled={whatsAppTesting || !(editForm as any).whatsAppNumber}
                                    onClick={async () => {
                                      const num = (editForm as any).whatsAppNumber?.trim();
                                      if (!num) return;
                                      setWhatsAppTesting(true);
                                      setWhatsAppTestResult(null);
                                      try {
                                        // Send the real production message so the layout can be previewed
                                        if (editingMachine?._id) {
                                          await sendMachineWhatsAppTest(editingMachine._id, num);
                                        } else {
                                          await sendWhatsAppTest(num);
                                        }
                                        setWhatsAppTestResult({ ok: true, message: `Real reminder sent to ${num} — check your phone!` });
                                      } catch (err: any) {
                                        setWhatsAppTestResult({ ok: false, message: err.message || 'Failed to send test' });
                                      } finally {
                                        setWhatsAppTesting(false);
                                      }
                                    }}
                                    className="px-3 py-2 bg-green-600 hover:bg-green-700 disabled:opacity-40 disabled:cursor-not-allowed text-white rounded-lg text-xs font-medium transition-colors whitespace-nowrap flex items-center gap-1"
                                  >
                                    {whatsAppTesting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <span>📱</span>}
                                    {whatsAppTesting ? 'Sending…' : 'Test'}
                                  </button>
                                </div>
                                {!(editForm as any).whatsAppNumber && editingMachine?.customer && typeof editingMachine.customer === 'object' && (editingMachine.customer as any).defaultWhatsAppNumber && (
                                  <p className="text-xs text-blue-500 mt-0.5">Fallback: {(editingMachine.customer as any).defaultWhatsAppNumber}</p>
                                )}
                                {whatsAppTestResult && (
                                  <p className={`text-xs mt-1 font-medium ${whatsAppTestResult.ok ? 'text-green-600' : 'text-red-600'}`}>
                                    {whatsAppTestResult.ok ? '✓' : '✗'} {whatsAppTestResult.message}
                                  </p>
                                )}
                              </div>
                              <ReadingReminderScheduleFields value={reminderScheduleDraft} onChange={setReminderScheduleDraft} />
                              <div className="md:col-span-3">
                                <label className="flex items-center gap-3 cursor-pointer select-none">
                                  <div className="relative">
                                    <input
                                      type="checkbox"
                                      className="sr-only"
                                      checked={(editForm as any).whatsAppRemindersEnabled !== false}
                                      onChange={(e) => setEditForm({ ...editForm, whatsAppRemindersEnabled: e.target.checked } as any)}
                                    />
                                    <div className={`w-10 h-6 rounded-full transition-colors ${(editForm as any).whatsAppRemindersEnabled !== false ? 'bg-green-500' : 'bg-slate-300'}`} />
                                    <div className={`absolute top-1 left-1 w-4 h-4 bg-white rounded-full shadow transition-transform ${(editForm as any).whatsAppRemindersEnabled !== false ? 'translate-x-4' : ''}`} />
                                  </div>
                                  <div>
                                    <p className="text-sm font-medium text-slate-700">WhatsApp reminders enabled</p>
                                    <p className="text-xs text-slate-400">Disable if customer no longer requires reminders</p>
                                  </div>
                                </label>
                              </div>
                              <div className="md:col-span-3">
                                <label className="flex items-center gap-3 cursor-pointer select-none">
                                  <div className="relative">
                                    <input
                                      type="checkbox"
                                      className="sr-only"
                                      aria-label="Checklist"
                                      checked={(editForm as any).checklistEnabled === true}
                                      onChange={(e) => setEditForm({ ...editForm, checklistEnabled: e.target.checked } as any)}
                                    />
                                    <div className={`w-10 h-6 rounded-full transition-colors ${(editForm as any).checklistEnabled === true ? 'bg-green-500' : 'bg-slate-300'}`} />
                                    <div className={`absolute top-1 left-1 w-4 h-4 bg-white rounded-full shadow transition-transform ${(editForm as any).checklistEnabled === true ? 'translate-x-4' : ''}`} />
                                  </div>
                                  <div>
                                    <p className="text-sm font-medium text-slate-700">Checklist</p>
                                    <p className="text-xs text-slate-400">{(editForm as any).checklistEnabled === true ? 'Enabled for this machine only' : 'Disabled. Existing machines stay off until switched on here.'}</p>
                                  </div>
                                </label>
                              </div>
                            </div>
                          ) : (
                            /* Read-Only Details */
                            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                              <div>
                                <div className="text-xs font-semibold text-slate-400 uppercase">Make</div>
                                <div className="text-sm font-medium text-slate-800 mt-0.5">{machine.make}</div>
                              </div>
                              <div>
                                <div className="text-xs font-semibold text-slate-400 uppercase">Model</div>
                                <div className="text-sm font-medium text-slate-800 mt-0.5">{machine.model}</div>
                              </div>
                              <div>
                                <div className="text-xs font-semibold text-slate-400 uppercase">Serial Number</div>
                                <div className="text-sm font-medium text-slate-800 mt-0.5 font-mono">{machine.serialNumber}</div>
                              </div>
                              <div>
                                <div className="text-xs font-semibold text-slate-400 uppercase">Asset Number</div>
                                <div className="text-sm font-medium text-slate-800 mt-0.5">{machine.assetNumber || '—'}</div>
                              </div>
                              <div>
                                <div className="text-xs font-semibold text-slate-400 uppercase">Year of Manufacture</div>
                                <div className="text-sm font-medium text-slate-800 mt-0.5">{(machine as any).yearOfManufacture || '—'}</div>
                              </div>
                              <div>
                                <div className="text-xs font-semibold text-slate-400 uppercase">Current Location</div>
                                <div className="text-sm font-medium text-slate-800 mt-0.5">{machine.currentLocation || '—'}</div>
                              </div>
                              {machine.machineType && (
                                <div>
                                  <div className="text-xs font-semibold text-slate-400 uppercase">Machine Type</div>
                                  <div className="text-sm font-medium text-slate-800 mt-0.5">{machine.machineType}</div>
                                </div>
                              )}
                              <div>
                                <div className="text-xs font-semibold text-slate-400 uppercase">Customer</div>
                                <div className="text-sm font-medium text-slate-800 mt-0.5">{getCustomerName(machine)}</div>
                              </div>
                              <div>
                                <div className="text-xs font-semibold text-slate-400 uppercase">Ownership</div>
                                <div className="text-sm mt-0.5">
                                  {machine.ownershipType === 'ars_rental' ? (
                                    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-purple-100 text-purple-700">ARS Rental Unit</span>
                                  ) : (
                                    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-slate-100 text-slate-600">Customer's Own</span>
                                  )}
                                </div>
                              </div>
                              <div>
                                <div className="text-xs font-semibold text-slate-400 uppercase">Service Type</div>
                                <div className="text-sm font-medium text-slate-800 mt-0.5 capitalize">{machine.serviceType || 'Hours'}</div>
                              </div>
                              <div>
                                <div className="text-xs font-semibold text-slate-400 uppercase">Checklist</div>
                                <div className="text-sm font-medium text-slate-800 mt-0.5">{machine.checklistEnabled === true ? 'Enabled' : 'Disabled'}</div>
                              </div>
                              {machine.serviceType === 'date' ? (
                                <>
                                  <div>
                                    <div className="text-xs font-semibold text-slate-400 uppercase">Last Service</div>
                                    <div className="text-sm font-medium text-slate-800 mt-0.5">{formatDate(machine.lastServiceDate)}</div>
                                  </div>
                                  <div>
                                    <div className="text-xs font-semibold text-slate-400 uppercase">Next Service</div>
                                    <div className="text-sm font-medium text-slate-800 mt-0.5">{formatDate(machine.nextServiceDate)}</div>
                                  </div>
                                </>
                              ) : (
                                <>
                                  <div>
                                    <div className="text-xs font-semibold text-slate-400 uppercase">Machine Hours</div>
                                    <div className="text-sm font-medium text-slate-800 mt-0.5">{machine.machineHours || 0}</div>
                                    <MachineReadingTimestamps machineId={machine._id} />
                                  </div>
                                  <div>
                                    <div className="text-xs font-semibold text-slate-400 uppercase">Next Service Hours</div>
                                    <div className="text-sm font-medium text-slate-800 mt-0.5">{machine.nextServiceHours || 0}</div>
                                  </div>
                                  <div>
                                    <div className="text-xs font-semibold text-slate-400 uppercase">Load Hours</div>
                                    <div className="text-sm font-medium text-slate-800 mt-0.5">{typeof machine.loadHours === 'number' ? machine.loadHours : '—'}</div>
                                  </div>
                                </>
                              )}
                              <div>
                                <div className="text-xs font-semibold text-slate-400 uppercase">Last Oil Sample Date</div>
                                <div className="text-sm font-medium text-slate-800 mt-0.5">{machine.lastOilSampleDate ? formatDate(machine.lastOilSampleDate) : '—'}</div>
                              </div>
                              <div className="md:col-span-3">
                                <div className="text-xs font-semibold text-slate-400 uppercase">Oil Sample Comment</div>
                                <div className="text-sm font-medium text-slate-800 mt-0.5">{machine.oilSampleComment || '—'}</div>
                              </div>
                              {((machine as any).contactPerson || (machine as any).whatsAppNumber) && (
                                <div className="md:col-span-4 border-t border-slate-200 pt-3">
                                  <div className="text-xs font-bold text-slate-400 uppercase mb-2">📱 WhatsApp Reminders</div>
                                  <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                                    {(machine as any).contactPerson && (
                                      <div>
                                        <div className="text-xs font-semibold text-slate-400 uppercase">Contact Person</div>
                                        <div className="text-sm font-medium text-slate-800 mt-0.5">{(machine as any).contactPerson}</div>
                                      </div>
                                    )}
                                    {(machine as any).whatsAppNumber && (
                                      <div>
                                        <div className="text-xs font-semibold text-slate-400 uppercase">WhatsApp</div>
                                        <div className="text-sm font-medium text-slate-800 mt-0.5">{(machine as any).whatsAppNumber}</div>
                                      </div>
                                    )}
                                    <div>
                                      <div className="text-xs font-semibold text-slate-400 uppercase">Reading Schedule</div>
                                      <div className="text-sm font-medium text-slate-800 mt-0.5">{readingScheduleLabel(machine)}</div>
                                    </div>
                                  </div>
                                </div>
                              )}
                            </div>
                          )}

                          {officeArchived && (
                            <div className="mb-4 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm text-slate-700">
                              <p className="font-medium">This machine is office-archived.</p>
                              <p className="mt-0.5 text-xs text-slate-600">The same record, customer, ownership and history are kept. Restore returns it to its active category.</p>
                              {machine.officeArchiveReason && (
                                <p className="mt-1 text-xs text-slate-600">Reason: {machine.officeArchiveReason}</p>
                              )}
                            </div>
                          )}
                          {Array.isArray(machine.officeArchiveHistory) && machine.officeArchiveHistory.length > 0 && (
                            <div className="mb-4">
                              <div className="text-xs font-bold text-slate-400 uppercase mb-1">Office archive history</div>
                              <ul className="space-y-1 text-sm text-slate-700">
                                {machine.officeArchiveHistory.map((event, index) => (
                                  <li key={`${event.at}-${event.action}-${index}`}>
                                    {event.action === 'archive' ? 'Archived' : 'Restored'} by {event.actorName || 'Office user'}
                                    {event.at ? ` on ${new Date(event.at).toLocaleString('en-ZA', { dateStyle: 'medium', timeStyle: 'short' })}` : ''}
                                    {event.reason ? ` — ${event.reason}` : ''}
                                  </li>
                                ))}
                              </ul>
                            </div>
                          )}

                          {/* QR creation remains available only for active canonical machines. */}
                          {!isReadOnlyMachine && !officeArchived && machine._id && (
                            <div className="mt-4">
                              <MachineQrPanel
                                machineId={machine._id}
                                make={machine.make}
                                model={machine.model}
                                serialNumber={machine.serialNumber}
                                assetNumber={machine.assetNumber}
                              />
                            </div>
                          )}

                          {/* Canonical-group history is read-only; retired records resolve to the confirmed target. */}
                          {machine._id && (!isReadOnlyMachine || hasCanonicalResolution) && (
                            <MachineActivityHistory machineId={hasCanonicalResolution ? machine.canonicalMachineId! : machine._id} />
                          )}
                        </div>

                        <div className="border-t border-slate-200 px-5 py-4">
                          <h4 className="mb-3 text-sm font-semibold text-slate-700">Technician Reports</h4>
                          {rsrContext && loadingTechnicianReports ? (
                            <div className="flex items-center justify-center py-4">
                              <Loader2 className="h-5 w-5 animate-spin text-slate-400" />
                            </div>
                          ) : !rsrContext || technicianReports.length === 0 ? (
                            <p className="text-sm text-slate-500">No technician reports are associated with this machine.</p>
                          ) : (
                            <div className="space-y-2">
                              {technicianReports.map((report) => (
                                <div key={`${report.kind}-${report.id}`} className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
                                  <div className="min-w-0">
                                    <p className="text-sm font-medium text-slate-800">{report.kind === 'inspection' ? 'Inspection' : 'Technician RSR'} {report.reference}</p>
                                    <p className="text-xs text-slate-500">{report.technicianName}{report.submittedAt ? ` · ${new Date(report.submittedAt).toLocaleDateString('en-ZA', { timeZone: 'Africa/Johannesburg' })}` : ''}</p>
                                  </div>
                                  {report.kind === 'inspection' ? (
                                    <button type="button" className="text-sm font-semibold text-[#0969a9]" onClick={() => void openInspectionPrint(report.id)}>View</button>
                                  ) : (
                                    <a className="text-sm font-semibold text-[#0969a9]" href={`/job-card-submissions?submission=${report.id}`}>View</a>
                                  )}
                                </div>
                              ))}
                            </div>
                          )}
                        </div>

                        {/* RSR Documents Section */}
                        <div className="border-t border-slate-200 px-5 py-4">
                          <div className="flex items-center justify-between mb-3">
                            <h4 className="text-sm font-semibold text-slate-700 flex items-center gap-2">
                              <FileText className="w-4 h-4 text-red-600" />
                              RSR Documents
                              {machineRSRs.length > 0 && (
                                <span className="text-xs font-normal text-slate-400">({machineRSRs.length})</span>
                              )}
                            </h4>
                            {!isReadOnlyMachine && !officeArchived && rsrContext && (
                              <button
                                type="button"
                                onClick={(event) => {
                                  event.stopPropagation();
                                  openJobRSRModal(machine, rsrContext);
                                }}
                                className="flex items-center gap-1.5 rounded-lg bg-purple-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-purple-700"
                              >
                                <Upload className="h-3.5 w-3.5" />
                                Upload RSR
                              </button>
                            )}
                          </div>

                          {jobRsrSuccess?.machineIds.includes(machine._id) && (
                            <div className="mb-3 flex items-center gap-2 rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-700">
                              <CheckCircle2 className="h-4 w-4 flex-shrink-0" />
                              {jobRsrSuccess.message}
                            </div>
                          )}

                          {loadingRSRs ? (
                            <div className="flex items-center justify-center py-6">
                              <Loader2 className="w-6 h-6 text-slate-400 animate-spin" />
                            </div>
                          ) : machineRSRs.length > 0 ? (
                            <div className="space-y-2">
                              {machineRSRs.map((rsr) => (
                                <div
                                  key={rsr._id}
                                  className="flex items-center gap-3 p-3 bg-slate-50 rounded-lg border border-slate-200"
                                >
                                  <div className={`p-1.5 rounded-lg ${isImageFile(rsr.mimeType) ? 'bg-purple-100' : 'bg-red-100'}`}>
                                    {isImageFile(rsr.mimeType) ? (
                                      <Image className="w-4 h-4 text-purple-600" />
                                    ) : (
                                      <FileText className="w-4 h-4 text-red-600" />
                                    )}
                                  </div>
                                  <div className="flex-1 min-w-0">
                                    <div className="text-sm font-medium text-slate-800">
                                      {(() => {
                                        const parts: string[] = [];
                                        if (rsr.rsrNumber) parts.push(`RSR ${rsr.rsrNumber}`);
                                        if (rsr.jobNumber) parts.push(`Job ${rsr.jobNumber}`);
                                        if (rsr.fileName) parts.push(rsr.fileName);
                                        else if (rsr.title) parts.push(rsr.title as string);
                                        else if (rsr.uploadedAt) parts.push(new Date(rsr.uploadedAt).toLocaleString('en-ZA'));
                                        else if (rsr._id) parts.push(String(rsr._id).slice(0, 8));
                                        return parts.length > 0 ? parts.join(' · ') : 'RSR document';
                                      })()}
                                    </div>
                                    <div className="flex items-center gap-3 text-xs text-slate-400">
                                      <span>{formatDate(rsr.uploadedAt)}</span>
                                      <span>{formatFileSize(rsr.fileSize)}</span>
                                      {rsr.source === 'job' && (
                                        <span className="px-1.5 py-0.5 bg-blue-100 text-blue-600 rounded text-xs">From Job</span>
                                      )}
                                    </div>
                                  </div>
                                  <div className="flex items-center gap-1">
                                    <button onClick={(e) => { e.stopPropagation(); if (rsrContext) handleViewRSR(rsr, rsrContext); }} className="p-1.5 text-green-600 hover:bg-green-50 rounded-lg" title="View">
                                      <Eye className="w-4 h-4" />
                                    </button>
                                    <button onClick={(e) => { e.stopPropagation(); if (rsrContext) handleDownloadRSR(rsr, rsrContext); }} className="p-1.5 text-blue-600 hover:bg-blue-50 rounded-lg" title="Download">
                                      <Download className="w-4 h-4" />
                                    </button>
                                    {canEditRSRMetadata(rsr, isReadOnlyMachine) && (
                                      <button
                                        onClick={(e) => { e.stopPropagation(); if (rsrContext) handleEditRSR(rsr, rsrContext); }}
                                        className="p-1.5 text-purple-600 hover:bg-purple-50 rounded-lg"
                                        title="Edit RSR details"
                                        aria-label="Edit RSR details"
                                      >
                                        <Edit3 className="w-4 h-4" />
                                      </button>
                                    )}
                                  </div>
                                </div>
                              ))}
                            </div>
                          ) : (
                            <div className="text-center py-4 text-slate-400 text-sm">
                              No RSR documents uploaded yet
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </>
        )}

        {/* Pagination */}
        {pagination.pages > 1 && (
          <div className="flex items-center justify-between px-4 py-3 border-t border-slate-200 bg-slate-50">
            <div className="text-sm text-slate-500">
              Page {pagination.page} of {pagination.pages} ({pagination.total} total)
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => loadMachines(pagination.page - 1)}
                disabled={pagination.page <= 1}
                className="px-3 py-1.5 text-sm border border-slate-300 rounded-lg hover:bg-white disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Previous
              </button>
              <button
                onClick={() => loadMachines(pagination.page + 1)}
                disabled={pagination.page >= pagination.pages}
                className="px-3 py-1.5 text-sm border border-slate-300 rounded-lg hover:bg-white disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>
      </div>

      {/* Preview Modal */}
      {showPreview && previewRSR && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-4xl max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between p-4 border-b border-slate-200">
              <div>
                <h3 className="text-lg font-semibold text-slate-800">{previewRSR.rsr.title || previewRSR.rsr.fileName}</h3>
                <p className="text-sm text-slate-500">{previewRSR.rsr.fileName}</p>
              </div>
              <div className="flex items-center gap-2">
                <button onClick={() => handleDownloadRSR(previewRSR.rsr, previewRSR.context)} className="p-2 text-blue-600 hover:bg-blue-50 rounded-lg transition-colors" title="Download">
                  <Download className="w-5 h-5" />
                </button>
                <button onClick={() => { setShowPreview(false); setPreviewRSR(null); }} className="p-2 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-lg">
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-auto p-4 bg-slate-100">
              {isImageFile(previewRSR.rsr.mimeType) ? (
                <img src={getPreviewUrl(previewRSR)} alt={previewRSR.rsr.title || previewRSR.rsr.fileName} className="max-w-full h-auto mx-auto rounded-lg shadow-lg" />
              ) : (
                <iframe src={getPreviewUrl(previewRSR)} className="w-full h-full min-h-[70vh] rounded-lg bg-white" title={previewRSR.rsr.title || previewRSR.rsr.fileName} />
              )}
            </div>
          </div>
        </div>
      )}

      {/* Job-linked RSR Upload Modal */}
      {showJobRSRModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-2xl max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between p-4 border-b border-slate-200 sticky top-0 bg-white">
              <h3 className="text-lg font-semibold text-slate-800 flex items-center gap-2">
                <Upload className="w-5 h-5 text-purple-600" />
                Upload RSR
              </h3>
              <button onClick={resetJobRSRModal} className="text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              {jobRsrError && (
                <div role="alert" className="flex items-center gap-2 p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">
                  <AlertCircle className="w-4 h-4 flex-shrink-0" />
                  {jobRsrError}
                </div>
              )}

              {/* Step 1: pick a job */}
              {!jobRsrSelectedJob ? (
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    Job number <span className="text-red-500">*</span>
                  </label>
                  <div className="relative">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                    <input
                      type="text"
                      value={jobRsrSearch}
                      onChange={(e) => setJobRsrSearch(e.target.value)}
                      placeholder="Type a job number or customer…"
                      autoFocus
                      className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-purple-500 focus:border-purple-500 text-sm"
                    />
                  </div>
                  {jobRsrSearching && (
                    <p className="text-xs text-slate-400 mt-2 flex items-center gap-1">
                      <Loader2 className="w-3 h-3 animate-spin" /> Searching…
                    </p>
                  )}
                  {jobRsrResults.length > 0 && (
                    <div className="mt-2 border border-slate-200 rounded-lg divide-y divide-slate-100 max-h-64 overflow-y-auto">
                      {jobRsrResults.map((job) => (
                        <button
                          key={job._id}
                          onClick={() => handleSelectJobForRSR(job)}
                          className="w-full text-left px-3 py-2 hover:bg-purple-50 transition-colors"
                        >
                          <div className="font-medium text-slate-800 text-sm">{job.jobNumber}</div>
                          <div className="text-xs text-slate-500">
                            {job.customer?.name || job.cashCustomer || '—'}
                            {job.description && typeof job.description === 'object' ? ` · ${job.description.name}` : ''}
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                  {!jobRsrSearching && jobRsrSearch.trim().length >= 2 && jobRsrResults.length === 0 && (
                    <p className="text-xs text-slate-400 mt-2">No jobs found.</p>
                  )}
                </div>
              ) : (
                <>
                  {/* Selected job summary */}
                  <div className="flex items-center justify-between p-3 bg-purple-50 border border-purple-200 rounded-lg">
                    <div>
                      <div className="font-semibold text-slate-800">{jobRsrSelectedJob.jobNumber}</div>
                      <div className="text-xs text-slate-600">
                        {jobRsrSelectedJob.customer?.name || jobRsrSelectedJob.cashCustomer || '—'}
                      </div>
                    </div>
                    <button
                      onClick={() => { setJobRsrSelectedJob(null); setJobRsrMachineIds([]); }}
                      className="text-xs text-purple-700 hover:underline"
                    >
                      Change job
                    </button>
                  </div>

                  {/* Machines on the job */}
                  <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1">
                      {jobRsrPinnedMachine ? 'Machine to update' : 'Machines to update'} ({jobRsrMachineIds.length} selected)
                    </label>
                    {(!jobRsrSelectedJob.machines || jobRsrSelectedJob.machines.length === 0) ? (
                      <p className="text-sm text-amber-700 bg-amber-50 border border-amber-200 rounded-lg p-3">
                        This job has no machines linked. Link machines to the job first.
                      </p>
                    ) : (
                      <div className="border border-slate-200 rounded-lg divide-y divide-slate-100 max-h-48 overflow-y-auto">
                        {(jobRsrSelectedJob.machines as any[])
                          .filter((m) => {
                            const id = typeof m === 'string' ? m : m?._id;
                             return !jobRsrPinnedMachine || id === jobRsrPinnedMachine.canonicalMachineId;
                          })
                          .map((m) => {
                          const id = typeof m === 'string' ? m : m?._id;
                          const resolutionEntry = entryForMachineReference(jobRsrMachineResolution, m);
                          const isUnresolved = resolutionEntry
                            && resolutionEntry.status !== 'RESOLVED'
                            && resolutionEntry.status !== 'RESOLVED_CANONICAL';
                          const label = typeof m === 'string'
                            ? m
                            : `${m.make || ''} ${m.model || ''} · ${m.serialNumber || 'no serial'}`.trim();
                          return (
                            <label key={id} className={`flex items-center gap-2 px-3 py-2 cursor-pointer hover:bg-slate-50 ${isUnresolved ? 'bg-amber-50' : ''}`}>
                              <input
                                type="checkbox"
                                checked={jobRsrMachineIds.includes(id)}
                                disabled={Boolean(jobRsrPinnedMachine)}
                                onChange={() => {
                                  if (!jobRsrPinnedMachine) toggleJobRsrMachine(id);
                                }}
                                className="rounded border-slate-300 text-purple-600 focus:ring-purple-500"
                              />
                              <span className="text-sm text-slate-700">{label}</span>
                              {isUnresolved && (
                                <span className="text-xs text-amber-800">
                                  {resolutionEntry.status === 'UNRESOLVED_INVALID'
                                    ? 'Invalid association — remove explicitly.'
                                    : resolutionEntry.status === 'RESOLVING'
                                      ? 'Resolving machine association…'
                                      : 'Resolution failed — retry.'}
                                </span>
                              )}
                            </label>
                          );
                        })}
                      </div>
                    )}
                    {jobRsrMachineResolution
                      && resolutionBlocksMachineIds(jobRsrMachineIds, jobRsrMachineResolution) && (
                      <div className="mt-2 flex items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
                        <span>{machineResolutionMessage(jobRsrMachineResolution, jobRsrMachineIds)}</span>
                        <button type="button" onClick={retryJobRsrMachineResolution} className="shrink-0 font-medium underline">
                          Retry resolution
                        </button>
                      </div>
                    )}
                    <p className="text-xs text-slate-400 mt-1">
                      {jobRsrPinnedMachine
                        ? 'This upload is pinned to the expanded machine.'
                        : 'Every selected machine receives a copy of this RSR.'}
                    </p>
                  </div>

                  {/* Job details (pre-filled from the job; edit anything that was never captured) */}
                  <div className="border-t border-slate-100 pt-3">
                    <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-2">
                      Job details — pre-filled, edit if needed
                    </p>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-sm font-medium text-slate-700 mb-1">Quote date</label>
                        <SmartDateInput value={jobRsrQuoteDate} onChange={(e) => setJobRsrQuoteDate(e.target.value)} />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-700 mb-1">Job number</label>
                        <input type="text" value={jobRsrJobNumber} onChange={(e) => setJobRsrJobNumber(e.target.value)}
                          className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-purple-500 focus:border-purple-500 text-sm" />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-700 mb-1">Total ex VAT</label>
                        <input type="number" value={jobRsrValue} onChange={(e) => setJobRsrValue(e.target.value)}
                          className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-purple-500 focus:border-purple-500 text-sm" />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-700 mb-1">RSR number</label>
                        <input type="text" value={jobRsrRsrNumber} onChange={(e) => setJobRsrRsrNumber(e.target.value)}
                          className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-purple-500 focus:border-purple-500 text-sm" />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-700 mb-1">PO number</label>
                        <input type="text" value={jobRsrPoNumber} onChange={(e) => setJobRsrPoNumber(e.target.value)}
                          className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-purple-500 focus:border-purple-500 text-sm" />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-700 mb-1">Invoice number</label>
                        <input type="text" value={jobRsrInvNumber} onChange={(e) => setJobRsrInvNumber(e.target.value)}
                          className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-purple-500 focus:border-purple-500 text-sm" />
                      </div>
                    </div>
                    <div className="mt-3">
                      <label className="block text-sm font-medium text-slate-700 mb-1">Description</label>
                      <input type="text" value={jobRsrDescription} onChange={(e) => setJobRsrDescription(e.target.value)}
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-purple-500 focus:border-purple-500 text-sm" />
                    </div>
                  </div>

                  {/* RSR file */}
                  <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1">
                      RSR file <span className="text-red-500">*</span>
                    </label>
                    <input
                      ref={jobRsrFileInputRef}
                      type="file"
                      onChange={(e) => setJobRsrFile(e.target.files?.[0] || null)}
                      className="w-full text-sm text-slate-600 file:mr-3 file:py-2 file:px-4 file:rounded-lg file:border-0 file:text-sm file:font-medium file:bg-purple-50 file:text-purple-700 hover:file:bg-purple-100"
                    />
                  </div>

                  {/* Date + hours grid */}
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-1">
                        Date on RSR <span className="text-red-500">*</span>
                      </label>
                      <SmartDateInput value={jobRsrWorkDate} onChange={(e) => setJobRsrWorkDate(e.target.value)} />
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-1">Tech</label>
                      <input
                        type="text"
                        value={jobRsrTech}
                        onChange={(e) => setJobRsrTech(e.target.value)}
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-purple-500 focus:border-purple-500 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-1">Current hours</label>
                      <input
                        type="number"
                        value={jobRsrCurrentHours}
                        onChange={(e) => setJobRsrCurrentHours(e.target.value)}
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-purple-500 focus:border-purple-500 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-1">Next service hours</label>
                      <input
                        type="number"
                        value={jobRsrNextServiceHours}
                        onChange={(e) => setJobRsrNextServiceHours(e.target.value)}
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-purple-500 focus:border-purple-500 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-1">Next service date</label>
                      <SmartDateInput value={jobRsrNextServiceDate} onChange={(e) => setJobRsrNextServiceDate(e.target.value)} />
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-1">Hours worked</label>
                      <input
                        type="number"
                        value={jobRsrHoursWorked}
                        onChange={(e) => setJobRsrHoursWorked(e.target.value)}
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-purple-500 focus:border-purple-500 text-sm"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1">Comments</label>
                    <textarea
                      value={jobRsrComments}
                      onChange={(e) => setJobRsrComments(e.target.value)}
                      rows={2}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-purple-500 focus:border-purple-500 text-sm"
                    />
                  </div>

                  <p className="text-xs text-slate-500">
                    Hours and dates use “highest wins”: a back-dated RSR won’t lower a machine’s current hours or next-service date.
                  </p>
                </>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 p-4 border-t border-slate-200 sticky bottom-0 bg-white">
              <button
                onClick={resetJobRSRModal}
                className="px-4 py-2 text-sm font-medium text-slate-600 hover:text-slate-800"
              >
                Cancel
              </button>
              <button
                onClick={handleUploadJobRSR}
                disabled={jobRsrUploading || !jobRsrSelectedJob || !jobRsrFile || !jobRsrWorkDate || jobRsrMachineIds.length === 0 || Boolean(jobRsrMachineResolution && resolutionBlocksMachineIds(jobRsrMachineIds, jobRsrMachineResolution))}
                className="flex items-center gap-2 px-4 py-2 bg-gradient-to-r from-purple-600 to-purple-700 text-white rounded-lg hover:from-purple-700 hover:to-purple-800 disabled:opacity-50 disabled:cursor-not-allowed text-sm font-medium"
              >
                {jobRsrUploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                {jobRsrUploading ? 'Uploading…' : 'Upload RSR'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit RSR metadata modal */}
      {editingRSR && (
        <MachineRSRMetadataEditModal
          machineId={editingRSR.context.requestedMachineId}
          rsr={editingRSR.rsr}
          onCancel={() => setEditingRSR(null)}
          onSaved={handleRSRMetadataSaved}
        />
      )}

      {/* Generate Report Modal */}
      {showReportModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-md" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between p-4 border-b border-slate-200">
              <h3 className="text-lg font-semibold text-slate-800 flex items-center gap-2">
                <FileSpreadsheet className="w-5 h-5 text-green-600" />
                Generate Machine Report
              </h3>
              <button
                onClick={() => setShowReportModal(false)}
                className="p-1 text-slate-400 hover:text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-4 space-y-4">
              <p className="text-sm text-slate-600">
                Generate an Excel report with service history for all machines belonging to a customer. 
                The report follows the Planner format with one sheet per machine.
              </p>

              {loadingReportCustomers ? (
                <div className="flex items-center justify-center py-8">
                  <Loader2 className="w-6 h-6 text-slate-400 animate-spin" />
                  <span className="ml-2 text-sm text-slate-500">Loading customers...</span>
                </div>
              ) : reportCustomers.length === 0 ? (
                <div className="text-center py-6 text-slate-500">
                  <Building2 className="w-10 h-10 mx-auto mb-2 text-slate-300" />
                  <p className="text-sm">No customers with machines found</p>
                  <p className="text-xs text-slate-400 mt-1">Import machines with a Customer column first</p>
                </div>
              ) : (
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Select Customer</label>
                  <select
                    value={reportCustomerId}
                    onChange={(e) => setReportCustomerId(e.target.value)}
                    className="w-full px-3 py-2.5 border border-slate-300 rounded-lg focus:ring-2 focus:ring-green-500 focus:border-transparent text-sm"
                  >
                    <option value="">Choose a customer...</option>
                    {reportCustomers.map(c => (
                      <option key={c._id} value={c._id}>
                        {c.name} ({c.machineCount} machine{c.machineCount !== 1 ? 's' : ''})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {reportError && (
                <div className="p-3 bg-red-50 text-red-700 rounded-lg flex items-center gap-2">
                  <AlertCircle className="w-5 h-5 flex-shrink-0" />
                  <span className="text-sm">{reportError}</span>
                </div>
              )}
            </div>
            <div className="flex items-center justify-end gap-3 p-4 border-t border-slate-200">
              <button
                onClick={() => setShowReportModal(false)}
                className="px-4 py-2 text-slate-600 hover:text-slate-800"
              >
                Cancel
              </button>
              <button
                onClick={handleGenerateReport}
                disabled={!reportCustomerId || generatingReport}
                className="flex items-center gap-2 px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              >
                {generatingReport ? (
                  <><Loader2 className="w-4 h-4 animate-spin" />Generating...</>
                ) : (
                  <><Download className="w-4 h-4" />Download Report</>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Import Wizard */}
      {showImportWizard && (
        <UnifiedMachineImport
          onClose={() => setShowImportWizard(false)}
          onImportComplete={() => loadMachines(1)}
        />
      )}
      {showContactReminderImport && (
        <ContactReminderImport
          onClose={() => setShowContactReminderImport(false)}
          onImportComplete={() => loadMachines(1)}
        />
      )}

      {/* Delete Machine modal removed — machine deletion disabled to prevent orphaned records */}

      {/* Re-Link Machine Modal */}
      {relinkMachine && (
        <div
          className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-[60] p-4"
          onClick={() => !relinkSaving && setRelinkMachine(null)}
        >
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-amber-100 flex items-center justify-center">
                  <Link className="w-5 h-5 text-amber-600" />
                </div>
                <h2 className="text-lg font-bold text-slate-800">Re-Link Machine to Customer</h2>
              </div>
              <button
                onClick={() => setRelinkMachine(null)}
                disabled={relinkSaving}
                className="p-1.5 hover:bg-slate-100 rounded-lg"
              >
                <X className="w-4 h-4 text-slate-500" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-3">
                <p className="text-xs font-semibold text-slate-500 uppercase mb-0.5">Machine</p>
                <p className="font-semibold text-slate-800">{relinkMachine.make} {relinkMachine.model}</p>
                <p className="text-xs text-slate-500 font-mono">S/N: {relinkMachine.serialNumber}</p>
              </div>
              <div>
                <p className="text-xs font-semibold text-slate-500 uppercase mb-1">Currently assigned to cash customer</p>
                <p className="text-sm font-semibold text-amber-700 bg-amber-50 border border-amber-200 rounded px-3 py-2">
                  {relinkMachine.cashCustomer}
                </p>
                <p className="text-xs text-slate-400 mt-1">
                  The old cash customer is preserved as Current Location when that field is empty.
                </p>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-500 uppercase mb-1">
                  Link to customer <span className="text-red-500">*</span>
                </label>
                <select
                  value={relinkCustomerId}
                  onChange={e => setRelinkCustomerId(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-amber-400 focus:border-transparent"
                >
                  <option value="">Select a customer...</option>
                  {customers.map(customer => (
                    <option key={customer._id} value={customer._id}>
                      {customer.name}
                    </option>
                  ))}
                </select>
              </div>
              {relinkError && (
                <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded px-3 py-2">{relinkError}</p>
              )}
            </div>
            <div className="flex items-center justify-end gap-2 px-5 py-4 border-t border-slate-200">
              <button
                onClick={() => setRelinkMachine(null)}
                disabled={relinkSaving}
                className="px-4 py-2 text-sm font-medium text-slate-600 hover:text-slate-800"
              >
                Cancel
              </button>
              <button
                onClick={handleRelink}
                disabled={relinkSaving || !relinkCustomerId}
                className="flex items-center gap-2 px-4 py-2 bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-white text-sm font-semibold rounded-lg transition-colors"
              >
                {relinkSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Link className="w-4 h-4" />}
                {relinkSaving ? 'Saving...' : 'Re-Link Machine'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Create Machine Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-amber-100 flex items-center justify-center">
                  <Plus className="w-5 h-5 text-amber-600" />
                </div>
                <h2 className="text-lg font-bold text-slate-800">Add New Machine</h2>
              </div>
              <button onClick={() => setShowCreateModal(false)} className="p-2 hover:bg-slate-100 rounded-lg transition-colors">
                <X className="w-5 h-5 text-slate-500" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto px-6 py-5">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-500 uppercase mb-1">Make <span className="text-red-500">*</span></label>
                  <input type="text" value={createForm.make} onChange={e => setCreateForm({ ...createForm, make: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-amber-400 focus:border-transparent" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-500 uppercase mb-1">Model <span className="text-red-500">*</span></label>
                  <input type="text" value={createForm.model} onChange={e => setCreateForm({ ...createForm, model: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-amber-400 focus:border-transparent" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-500 uppercase mb-1">Serial Number <span className="text-red-500">*</span></label>
                  <input type="text" value={createForm.serialNumber} onChange={e => setCreateForm({ ...createForm, serialNumber: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-amber-400 focus:border-transparent" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-500 uppercase mb-1">Asset Number</label>
                  <input type="text" value={createForm.assetNumber} onChange={e => setCreateForm({ ...createForm, assetNumber: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-amber-400 focus:border-transparent" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-500 uppercase mb-1">Year of Manufacture</label>
                  <input type="number" min={1800} max={new Date().getFullYear()} value={createForm.yearOfManufacture} onChange={e => setCreateForm({ ...createForm, yearOfManufacture: e.target.value })} placeholder="e.g. 2015" className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-amber-400 focus:border-transparent" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-500 uppercase mb-1">Machine Type</label>
                  <select value={createForm.machineType} onChange={e => setCreateForm({ ...createForm, machineType: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-amber-400 focus:border-transparent bg-white">
                    <option value="">Select type</option>
                    {machineTypes.length > 0
                      ? machineTypes.map(mt => <option key={mt._id} value={mt.name}>{mt.name}</option>)
                      : (<>
                          <option value="Generator">Generator</option>
                          <option value="Genset">Genset</option>
                          <option value="Compressor oil free">Compressor oil free</option>
                          <option value="Compressor oil injection">Compressor oil injection</option>
                          <option value="Diesel reciprocating compressor">Diesel reciprocating compressor</option>
                          <option value="Dryer">Dryer</option>
                          <option value="Blower">Blower</option>
                          <option value="Vacuum pump">Vacuum pump</option>
                          <option value="Air Receiver">Air Receiver</option>
                        </>)
                    }
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-500 uppercase mb-1">Unit Ownership</label>
                  <select value={createForm.ownershipType} onChange={e => setCreateForm({ ...createForm, ownershipType: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-amber-400 focus:border-transparent bg-white">
                    <option value="customer">Customer's Own Machine</option>
                    <option value="ars_rental">ARS Rental Unit</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-500 uppercase mb-1">Linked Customer</label>
                  <select value={createForm.customerId} onChange={e => setCreateForm({ ...createForm, customerId: e.target.value, cashCustomer: '' })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-amber-400 focus:border-transparent bg-white">
                    <option value="">— No linked customer —</option>
                    {customers.map(c => <option key={c._id} value={c._id}>{c.name}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-500 uppercase mb-1">Cash Customer</label>
                  <input type="text" value={createForm.cashCustomer} onChange={e => setCreateForm({ ...createForm, cashCustomer: e.target.value, customerId: '' })} placeholder="Only if not a linked customer" className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-amber-400 focus:border-transparent" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-500 uppercase mb-1">Service Type</label>
                  <select value={createForm.serviceType} onChange={e => setCreateForm({ ...createForm, serviceType: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-amber-400 focus:border-transparent bg-white">
                    <option value="hours">Hours Based</option>
                    <option value="date">Date Based</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-500 uppercase mb-1">Current Location</label>
                  <input type="text" value={createForm.currentLocation} onChange={e => setCreateForm({ ...createForm, currentLocation: e.target.value })} placeholder="e.g. Site A, Workshop" className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-amber-400 focus:border-transparent" />
                </div>
                {createForm.serviceType !== 'date' && (<>
                  <div>
                    <label className="block text-xs font-semibold text-slate-500 uppercase mb-1">Machine Hours</label>
                    <input type="number" value={createForm.machineHours} onChange={e => setCreateForm({ ...createForm, machineHours: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-amber-400 focus:border-transparent" />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-500 uppercase mb-1">Next Service Hours</label>
                    <input type="number" value={createForm.nextServiceHours} onChange={e => setCreateForm({ ...createForm, nextServiceHours: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-amber-400 focus:border-transparent" />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-500 uppercase mb-1">Load Hours</label>
                    <input type="number" min="0" step="any" placeholder="Optional" value={createForm.loadHours ?? ''} onChange={e => setCreateForm({ ...createForm, loadHours: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-amber-400 focus:border-transparent" />
                  </div>
                </>)}
                {createForm.serviceType === 'date' && (<>
                  <div>
                    <label className="block text-xs font-semibold text-slate-500 uppercase mb-1">Last Service Date</label>
                    <SmartDateInput value={createForm.lastServiceDate} onChange={e => setCreateForm({ ...createForm, lastServiceDate: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-amber-400 focus:border-transparent" />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-500 uppercase mb-1">Next Service Date</label>
                    <SmartDateInput value={createForm.nextServiceDate} onChange={e => setCreateForm({ ...createForm, nextServiceDate: e.target.value })} className="w-full px-3 py-2 border border-transparent" />
                  </div>
                </>)}
                <div className="md:col-span-2">
                  <div className="border-t border-slate-200 pt-4 mb-3">
                    <p className="text-xs font-bold text-slate-500 uppercase tracking-wide">📱 WhatsApp Reading Reminders</p>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-500 uppercase mb-1">Contact Person</label>
                  <input type="text" value={createForm.contactPerson} onChange={e => setCreateForm({ ...createForm, contactPerson: e.target.value })} placeholder="e.g. John Smith" className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-amber-400 focus:border-transparent" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-500 uppercase mb-1">WhatsApp Number</label>
                  <input type="text" value={createForm.whatsAppNumber} onChange={e => setCreateForm({ ...createForm, whatsAppNumber: e.target.value })} placeholder="+27831234567" className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-amber-400 focus:border-transparent" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-500 uppercase mb-1">Reading Frequency (days)</label>
                  <input type="number" min={1} value={createForm.readingFrequencyDays} onChange={e => setCreateForm({ ...createForm, readingFrequencyDays: parseInt(e.target.value) || 30 })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-amber-400 focus:border-transparent" />
                  <p className="text-xs text-slate-400 mt-0.5">Days between reading reminders</p>
                </div>
                <div className="md:col-span-2">
                  <label className="flex items-center gap-3 cursor-pointer select-none">
                    <div className="relative">
                      <input
                        type="checkbox"
                        className="sr-only"
                        checked={createForm.whatsAppRemindersEnabled !== false}
                        onChange={(e) => setCreateForm({ ...createForm, whatsAppRemindersEnabled: e.target.checked })}
                      />
                      <div className={`w-10 h-6 rounded-full transition-colors ${createForm.whatsAppRemindersEnabled !== false ? 'bg-green-500' : 'bg-slate-300'}`} />
                      <div className={`absolute top-1 left-1 w-4 h-4 bg-white rounded-full shadow transition-transform ${createForm.whatsAppRemindersEnabled !== false ? 'translate-x-4' : ''}`} />
                    </div>
                    <div>
                      <p className="text-sm font-medium text-slate-700">WhatsApp reminders enabled</p>
                      <p className="text-xs text-slate-400">Disable if customer no longer requires reminders</p>
                    </div>
                  </label>
                </div>
              </div>
              {createError && (
                <div className="mt-4 flex items-center gap-2 p-3 bg-red-50 border border-red-200 rounded-lg text-red-700 text-sm">
                  <AlertCircle className="w-4 h-4 flex-shrink-0" />
                  {createError}
                </div>
              )}
            </div>
            <div className="flex items-center justify-between px-6 py-4 border-t border-slate-200 bg-slate-50 rounded-b-2xl">
              <button onClick={() => setShowCreateModal(false)} className="px-4 py-2 text-slate-600 hover:text-slate-800 font-medium transition-colors">Cancel</button>
              <button
                onClick={handleCreate}
                disabled={creating || !createForm.make.trim() || !createForm.model.trim() || !createForm.serialNumber.trim()}
                className="flex items-center gap-2 px-6 py-2.5 bg-amber-500 hover:bg-amber-600 text-white rounded-lg font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {creating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                {creating ? 'Saving…' : 'Add Machine'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Deduplicate Machines Modal */}
      {showDedupModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[80vh] flex flex-col">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
              <h2 className="text-lg font-semibold text-slate-800 flex items-center gap-2">
                <ShieldAlert className="w-5 h-5 text-orange-500" />
                Deduplicate Machines
              </h2>
              <button onClick={() => setShowDedupModal(false)} className="p-1.5 hover:bg-slate-100 rounded-lg transition-colors">
                <X className="w-5 h-5 text-slate-500" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto px-6 py-4 space-y-4">
              {dedupLoading && (
                <div className="flex items-center gap-3 text-slate-500">
                  <Loader2 className="w-5 h-5 animate-spin" />
                  Scanning for duplicates...
                </div>
              )}
              {dedupError && (
                <div className="flex items-center gap-2 text-red-600 bg-red-50 border border-red-200 rounded-lg p-3">
                  <AlertCircle className="w-5 h-5 flex-shrink-0" />
                  {dedupError}
                </div>
              )}
              {dedupResult && (
                <div className="flex items-center gap-2 text-green-700 bg-green-50 border border-green-200 rounded-lg p-4">
                  <CheckCircle2 className="w-5 h-5 flex-shrink-0" />
                  <div>
                    <p className="font-medium">Deduplication complete!</p>
                    <p className="text-sm">{dedupResult.merged} duplicate record{dedupResult.merged !== 1 ? 's' : ''} merged · {dedupResult.jobsRelinked} job{dedupResult.jobsRelinked !== 1 ? 's' : ''} re-linked</p>
                  </div>
                </div>
              )}
              {!dedupLoading && !dedupResult && dedupPreview && (
                <>
                  {dedupPreview.duplicateGroups === 0 ? (
                    <div className="flex items-center gap-2 text-green-700 bg-green-50 border border-green-200 rounded-lg p-4">
                      <CheckCircle2 className="w-5 h-5" />
                      No duplicate serial numbers found. Your database is clean!
                    </div>
                  ) : (
                    <>
                      <div className="grid grid-cols-3 gap-3">
                        <div className="bg-slate-50 rounded-lg p-3 text-center">
                          <p className="text-2xl font-bold text-slate-800">{dedupPreview.duplicateGroups}</p>
                          <p className="text-xs text-slate-500 mt-0.5">Duplicate groups</p>
                        </div>
                        <div className="bg-orange-50 rounded-lg p-3 text-center">
                          <p className="text-2xl font-bold text-orange-600">{dedupPreview.duplicateRecords}</p>
                          <p className="text-xs text-slate-500 mt-0.5">Records to remove</p>
                        </div>
                        <div className="bg-blue-50 rounded-lg p-3 text-center">
                          <p className="text-2xl font-bold text-blue-600">{dedupPreview.totalMachines}</p>
                          <p className="text-xs text-slate-500 mt-0.5">Total machines</p>
                        </div>
                      </div>
                      <p className="text-sm text-slate-600">
                        The system will pick the master record (most RSR documents wins, then oldest record), merge all RSR documents from duplicates into the master, re-link any jobs, and soft-delete the duplicates.
                      </p>
                      <div className="space-y-2 max-h-48 overflow-y-auto">
                        {dedupPreview.groups.map(g => (
                          <div key={g.serialNumber} className="flex items-center justify-between text-sm bg-slate-50 rounded-lg px-3 py-2">
                            <span className="font-mono text-slate-700">{g.serialNumber}</span>
                            <span className="text-slate-500">{g.count} records · {g.totalRSRDocs} RSR doc{g.totalRSRDocs !== 1 ? 's' : ''}</span>
                          </div>
                        ))}
                      </div>
                    </>
                  )}
                </>
              )}
            </div>
            <div className="flex items-center justify-between px-6 py-4 border-t border-slate-200 bg-slate-50 rounded-b-2xl">
              <button onClick={() => setShowDedupModal(false)} className="px-4 py-2 text-slate-600 hover:text-slate-800 font-medium transition-colors">
                {dedupResult ? 'Close' : 'Cancel'}
              </button>
              {!dedupResult && dedupPreview && dedupPreview.duplicateGroups > 0 && (
                <button
                  onClick={async () => {
                    setDedupConfirming(true);
                    setDedupError(null);
                    try {
                      const res = await confirmDedupMachines();
                      setDedupResult(res.data);
                      // Reload machines list after dedup
                      loadMachines(1);
                    } catch (err: any) {
                      setDedupError(err.message || 'Deduplication failed');
                    } finally {
                      setDedupConfirming(false);
                    }
                  }}
                  disabled={dedupConfirming}
                  className="flex items-center gap-2 px-6 py-2.5 bg-orange-500 hover:bg-orange-600 text-white rounded-lg font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {dedupConfirming ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldAlert className="w-4 h-4" />}
                  {dedupConfirming ? 'Merging...' : 'Merge Duplicates'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {archiveTarget && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-md p-6">
            <h3 className="text-lg font-bold text-slate-800">Archive {archiveTarget.make} {archiveTarget.model}?</h3>
            <p className="mt-2 text-sm text-slate-600">The machine stays on this record, with its customer, ownership, jobs and readings. It moves to Archived and stops new reminders and QR submissions.</p>
            <label className="block mt-4 text-xs font-semibold text-slate-500 uppercase" htmlFor="office-archive-reason">Reason</label>
            <textarea
              id="office-archive-reason"
              value={archiveReason}
              onChange={(event) => setArchiveReason(event.target.value)}
              rows={3}
              className="mt-1 w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
            />
            {archiveError && <p className="mt-2 text-sm text-red-600">{archiveError}</p>}
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" className="rounded-lg border px-4 py-2 text-sm font-bold" onClick={() => setArchiveTarget(null)} disabled={archiveBusy}>Cancel</button>
              <button type="button" className="rounded-lg bg-[#f7c12b] px-4 py-2 text-sm font-bold disabled:opacity-50" onClick={() => void confirmArchive()} disabled={archiveBusy || !archiveReason.trim()}>Archive</button>
            </div>
          </div>
        </div>
      )}

      {restoreTarget && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-md p-6">
            <h3 className="text-lg font-bold text-slate-800">Restore {restoreTarget.make} {restoreTarget.model}?</h3>
            <p className="mt-2 text-sm text-slate-600">The same machine returns to {restoreTarget.ownershipType === 'ars_rental' ? 'ARS Rental Units' : "Customer's Own"}. Archive history is kept.</p>
            {restoreError && <p className="mt-2 text-sm text-red-600">{restoreError}</p>}
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" className="rounded-lg border px-4 py-2 text-sm font-bold" onClick={() => setRestoreTarget(null)} disabled={restoreBusy}>Cancel</button>
              <button type="button" className="rounded-lg bg-[#f7c12b] px-4 py-2 text-sm font-bold disabled:opacity-50" onClick={() => void confirmRestore()} disabled={restoreBusy}>Restore</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
