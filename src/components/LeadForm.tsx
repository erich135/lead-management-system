import { useBookingAllocation } from './bookingAllocation';
import { applyFromDateChange, applyToDateChange, createEmptyBookingDraft, buildBookingsSavePayload,
  validateBookingDrafts, isBookingDraftCompletelyEmpty, type BookingDraft, type BookingValidationError } from '../utils/bookingForm';
import { FormProblem, describeFailure } from './FormProblem';
import { useState, FormEvent, useEffect, useRef } from 'react';
import { getTechnicians, type Technician, createJob, getJobs, getStatuses, getBranches, getCustomers, getServiceDescriptions, getJobSources, getRepCodes, getAdminCodes, getMachinesByCustomer, getRentalMachines, createMachine, getMachineTypes, resolveCanonicalMachineSelections, claimInspectionFollowUp, confirmInspectionFollowUp, releaseInspectionFollowUp, type Status, type Branch, type Customer, type ServiceDescription, type JobSource, type RepCode, type AdminCode, type Machine, type MachineType, type Job } from '../lib/api';
import { X, Plus, Wrench } from 'lucide-react';
import { HelpIcon } from './ui';
import { helpContent } from '../config/helpContent';
import { SmartDateInput } from './SmartDateInput';
import { isCanonicalMachineSelectable } from '../lib/canonicalMachines';
import { useAuth } from '../contexts/AuthContext';
import { useMemo } from 'react';
import { firstLinkedBranchId, jobCreationBranches } from '../lib/repBranchSelection';

export interface InspectionJobPrefill {
  inspectionId: string;
  referenceNumber?: string;
  customerId?: string | null;
  siteLabel: string;
  notes: string;
  machineId?: string | null;
  machineNotListed?: boolean;
}

interface LeadFormProps {
  statuses: Status[];
  branches: Branch[];
  customers?: Customer[]; // Optional, will load dynamically
  onClose: () => void;
  onSaved: () => void;
  onJobCreated?: (job: Job) => void; // Optional callback with the created job
  inspectionFollowUp?: InspectionJobPrefill | null;
}

/**
 * Form component for creating a new job.
 * Uses the new API structure with proper types and error handling.
 */
export function LeadForm({ statuses, branches: allBranches, onClose, onSaved, onJobCreated, inspectionFollowUp }: LeadFormProps) {
  const onBookingsSaved = useBookingAllocation();
  const { user, isSuperAdmin, hasPermission } = useAuth();
  const mayBook = isSuperAdmin || (user?.role?.name?.toLowerCase() !== 'rep' && hasPermission('jobs.update'));
  const [rows, setRows] = useState<BookingDraft[]>(() => [createEmptyBookingDraft()]);
  const [technicians, setTechnicians] = useState<Technician[]>([]);
  const [listState, setListState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [rowErrors, setRowErrors] = useState<BookingValidationError[]>([]);
  async function loadTechnicians() {
    setListState('loading');
    try {
      const result = await getTechnicians();
      setTechnicians(result.technicians);
      setListState('ready');
    } catch {
      setListState('failed');
    }
  }
  useEffect(() => { if (mayBook) void loadTechnicians(); }, [mayBook]);
  function changeRow(key: string, field: BookingValidationError['field'], change: (draft: BookingDraft) => BookingDraft) {
    setRows(prev => prev.map(row => row.clientKey === key ? change(row) : row));
    const row = rows.find(item => item.clientKey === key);
    const autoTo = field === 'startDate' && row && !row.invalidEndText && (row.autoFollowEndDate || !row.endDate);
    setRowErrors(prev => prev.filter(err => err.clientKey !== key ||
      (err.field !== field && !(autoTo && err.field === 'endDate'))));
  }
  const branches = useMemo(() => jobCreationBranches(allBranches, user), [allBranches, user]);
  const [loading, setLoading] = useState(false);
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
  const [error, setError] = useState('');
  const [serviceDescriptions, setServiceDescriptions] = useState<ServiceDescription[]>([]);
  const [jobSources, setJobSources] = useState<JobSource[]>([]);
  const [machineTypes, setMachineTypes] = useState<MachineType[]>([]);
  const [repCodes, setRepCodes] = useState<RepCode[]>([]);
  const [adminCodes, setAdminCodes] = useState<AdminCode[]>([]);
  const [machines, setMachines] = useState<Machine[]>([]);
  const [rentalMachines, setRentalMachines] = useState<Machine[]>([]);
  const [isRentalBranch, setIsRentalBranch] = useState(false);
  const [showNewMachineForm, setShowNewMachineForm] = useState(false);
  const showInlineMachineCreate = false;
  const [newMachine, setNewMachine] = useState({
    make: '',
    model: '',
    serialNumber: '',
    machineHours: '',
    nextServiceHours: '',
    machineType: '',
  });
  const [creatingMachine, setCreatingMachine] = useState(false);
  const [allCustomers, setAllCustomers] = useState<Customer[]>([]);
  const [selectedCustomerName, setSelectedCustomerName] = useState('');
  const machinesSectionRef = useRef<HTMLDivElement>(null);
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);
  
  // Customer search states
  const [customerSearchTerm, setCustomerSearchTerm] = useState('');
  const [showCustomerDropdown, setShowCustomerDropdown] = useState(false);
  const customerDropdownRef = useRef<HTMLDivElement>(null);

  const [formData, setFormData] = useState<{
    jobNumber: string,
    customer: string,
    cashCustomer: string,
    notes: string,
    branch: string,
    status: string,
    description: string,
    jobSource: string,
    valueExVat: string,
    adm: string,
    assistingAdm: string,
    repCode: string,
    machines: string[],
    registerDate: string,
    rsrNumber: string,
    feedback: string,
    poDate: string,
    poNumber: string,
    oilSampleNumber: string,
    storePack: string,
    invoiceDate: string,
    invNumber: string,
    startDate: string,
    dateQuoted: string,
  }>(() => {
    const today = new Date().toISOString().split('T')[0];
    return {
      jobNumber: '',
      customer: '',
      cashCustomer: '',
      notes: '',
      branch: '',
      status: '',
      description: '',
      jobSource: '',
      valueExVat: '',
      adm: '',
      assistingAdm: '',
      repCode: '',
      machines: [],
      registerDate: '',
      rsrNumber: '',
      feedback: '',
      poDate: '',
      poNumber: '',
      oilSampleNumber: '',
      storePack: '',
      invoiceDate: '',
      invNumber: '',
      startDate: today,
      dateQuoted: '',
    };
  });
  const [customerSelection, setCustomerSelection] = useState<'customer' | 'cash'>('customer');



  // Keep highlighting until a missing field is actually filled.
  useEffect(() => {
    const resolved = new Set([
      formData.branch && 'Branch (select an accessible branch)',
      (formData.customer || customerSelection !== 'customer') && 'Customer',
      (formData.cashCustomer.trim() || customerSelection !== 'cash') && 'Cash Customer Name',
      formData.adm && 'Admin (ADM)', formData.repCode && 'Rep Code',
      formData.description && 'Service Description', formData.jobSource && 'Job Source',
    ]);
    setMissing(prev => prev.some(key => resolved.has(key)) ? prev.filter(key => !resolved.has(key)) : prev);
  }, [formData, customerSelection]);

  // Load service descriptions, rep codes, admin codes, and all customers on mount
  useEffect(() => {
    async function loadReferenceData() {
      try {
        const [descsData, jobSourcesData, repCodesData, adminCodesData, customersData, machineTypesData] = await Promise.all([
          getServiceDescriptions().catch(err => { console.error('getServiceDescriptions failed:', err); return { descriptions: [] }; }),
          getJobSources().catch(err => { console.error('getJobSources failed:', err); return { sources: [] }; }),
          getRepCodes().catch(err => { console.error('getRepCodes failed:', err); return { repCodes: [] }; }),
          getAdminCodes().catch(err => { console.error('getAdminCodes failed:', err); return { adminCodes: [] }; }),
          getCustomers({ limit: 10000 }).catch(err => { console.error('getCustomers failed:', err); return { customers: [] }; }),
          getMachineTypes().catch(err => { console.error('getMachineTypes failed:', err); return { machineTypes: [] }; }),
        ]);
        setServiceDescriptions(descsData.descriptions || []);
        setJobSources(jobSourcesData.sources || []);
        setRepCodes(repCodesData.repCodes || []);
        setAdminCodes(adminCodesData.adminCodes || []);
        setAllCustomers(customersData.customers || []);
        setMachineTypes(machineTypesData.machineTypes || []);
        console.log('Reference data loaded:', { 
          descriptions: descsData.descriptions?.length,
          jobSources: jobSourcesData.sources?.length,
          repCodes: repCodesData.repCodes?.length,
          adminCodes: adminCodesData.adminCodes?.length,
          customers: customersData.customers?.length
        });
        console.log('Admin codes data:', adminCodesData);
      } catch (err) {
        console.error('Error loading reference data:', err);
      }
    }
    loadReferenceData();
  }, []);

  useEffect(() => {
    if (!inspectionFollowUp) return;
    const customer = allCustomers.find((item) => item._id === inspectionFollowUp.customerId);
    setFormData((current) => ({
      ...current,
      notes: inspectionFollowUp.notes,
      customer: customer ? customer._id : '',
      cashCustomer: customer ? '' : inspectionFollowUp.siteLabel,
    }));
    if (customer) {
      setCustomerSelection('customer');
      setSelectedCustomer(customer);
      setSelectedCustomerName(customer.name);
      setCustomerSearchTerm(customer.name);
      if (inspectionFollowUp.machineId && !inspectionFollowUp.machineNotListed) {
        void getMachinesByCustomer(customer._id)
          .then((machinesData) => {
            const found = machinesData.machines || [];
            setMachines(found);
            if (found.some((machine) => machine._id === inspectionFollowUp.machineId)) {
              setFormData((current) => ({
                ...current,
                machines: [inspectionFollowUp.machineId as string],
              }));
            }
          })
          .catch(() => undefined);
      }
    } else if (inspectionFollowUp.siteLabel) {
      setCustomerSelection('cash');
    }
  }, [inspectionFollowUp, allCustomers]);

  // Set default status when statuses are loaded (only once)
  useEffect(() => {
    if (statuses && statuses.length > 0 && !formData.status) {
      // Try to find "In Progress" status first, otherwise use the first status
      const inProgressStatus = statuses.find(s => s.name.toLowerCase().includes('progress'));
      const defaultStatus = inProgressStatus || statuses[0];
      if (defaultStatus) {
        setFormData(prev => ({ ...prev, status: defaultStatus._id }));
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statuses]);

  // Set default job source when job sources are loaded (only once)
  useEffect(() => {
    if (jobSources && jobSources.length > 0 && !formData.jobSource) {
      // Find the default job source, or use the first one
      const defaultJobSource = jobSources.find(s => s.isDefault) || jobSources[0];
      if (defaultJobSource) {
        setFormData(prev => ({ ...prev, jobSource: defaultJobSource._id }));
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobSources]);

  // Get today's date in YYYY-MM-DD format for default dates
  const getTodayDate = () => {
    const today = new Date();
    return today.toISOString().split('T')[0];
  };

  // Check if selected branch is "Rental" and load rental machines
  useEffect(() => {
    async function checkRentalBranch() {
      if (formData.branch) {
        const selectedBranch = branches.find(b => b._id === formData.branch);
        const isRental = selectedBranch?.name?.toLowerCase() === 'rental';
        setIsRentalBranch(isRental);
        
        if (isRental) {
          try {
            const rentalData = await getRentalMachines();
            setRentalMachines(rentalData.machines || []);
          } catch (err) {
            console.error('Error loading rental machines:', err);
            setRentalMachines([]);
          }
        }
      } else {
        setIsRentalBranch(false);
      }
    }
    
    checkRentalBranch();
  }, [formData.branch, branches]);

  // Load machines when cash customer changes
  useEffect(() => {
    async function loadCashCustomerMachines() {
      if (customerSelection === 'cash' && formData.cashCustomer && formData.cashCustomer.trim()) {
        try {
          const machinesData = await getMachinesByCustomer(undefined, formData.cashCustomer.trim());
          setMachines(machinesData.machines || []);
        } catch (err) {
          console.error('Error loading machines for cash customer:', err);
          setMachines([]);
        }
      } else if (customerSelection === 'cash') {
        setMachines([]);
      }
    }
    
    loadCashCustomerMachines();
  }, [formData.cashCustomer, customerSelection]);

  async function handleCreateMachine() {
    if (!formData.customer && !formData.cashCustomer) {
      setError('Please select a customer or enter a cash customer name first');
      return;
    }

    if (!newMachine.make.trim() || !newMachine.model.trim() || !newMachine.serialNumber.trim()) {
      setError('Make, Model, and Serial Number are required');
      return;
    }

    setCreatingMachine(true);
    setError('');
    try {
      const machineData: any = {
        make: newMachine.make.trim(),
        model: newMachine.model.trim(),
        serialNumber: newMachine.serialNumber.trim(),
        machineHours: parseFloat(newMachine.machineHours) || 0,
        nextServiceHours: parseFloat(newMachine.nextServiceHours) || 0,
      };
      
      if (formData.customer) {
        machineData.customer = formData.customer;
      } else if (formData.cashCustomer) {
        machineData.cashCustomer = formData.cashCustomer.trim();
      }
      
      console.log('Creating machine with data:', machineData);
      const response = await createMachine(machineData);
      console.log('Machine created successfully:', response);

      // Add new machine to list and add it to machines array
      setMachines([...machines, response.machine]);
      const currentMachines = Array.isArray(formData.machines) ? formData.machines : [];
      setFormData({ ...formData, machines: [...currentMachines, response.machine._id] });
      setNewMachine({
        make: '',
        model: '',
        serialNumber: '',
        machineHours: '',
        nextServiceHours: '',
        machineType: '',
      });
      setShowNewMachineForm(false);
    } catch (err: any) {
      console.error('Machine creation error:', err);
      console.error('Error message:', err.message);
      const errorMsg = err.message || 'Failed to create machine';
      
      // Check if it's a duplicate machine error
      if (errorMsg.toLowerCase().includes('duplicate') || errorMsg.toLowerCase().includes('already exists')) {
        const serialNum = newMachine.serialNumber.trim();
        setError(`❌ Duplicate Machine\n\nA machine with serial number "${serialNum}" already exists in the system.\n\nPlease check the serial number and try again, or select the existing machine from the list above.`);
      }
      // Check for validation errors
      else if (errorMsg.toLowerCase().includes('required') || errorMsg.toLowerCase().includes('invalid')) {
        setError(`❌ Invalid Machine Data\n\n${errorMsg}\n\nPlease check all machine fields and try again.`);
      }
      // Generic error
      else {
        setError(`❌ Error Creating Machine\n\n${errorMsg}`);
      }
    } finally {
      setCreatingMachine(false);
    }
  }

  /**
   * Handles selecting a customer from the dropdown.
   */
  async function handleCustomerSelect(customer: Customer) {
    setFormData({ ...formData, customer: customer._id, machines: [] });
    setSelectedCustomer(customer);
    setSelectedCustomerName(customer.name);
    setCustomerSearchTerm(customer.name);
    setShowCustomerDropdown(false);
    
    // Add to allCustomers if it's a newly created customer
    if (!allCustomers.find(c => c._id === customer._id)) {
      setAllCustomers(prev => [...prev, customer].sort((a, b) => a.name.localeCompare(b.name)));
    }
    
    // Load machines for this customer
    try {
      const machinesData = await getMachinesByCustomer(customer._id);
      setMachines(machinesData.machines || []);
    } catch (err) {
      console.error('Error loading machines:', err);
      setMachines([]);
    }
    
    // Scroll to machines section
    setTimeout(() => {
      if (machinesSectionRef.current) {
        machinesSectionRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    }, 100);
  }

  // Filter customers based on search term
  const filteredCustomers = customerSearchTerm.length > 0
    ? allCustomers.filter(c => 
        c.name.toLowerCase().includes(customerSearchTerm.toLowerCase())
      ).slice(0, 50) // Limit to 50 results for performance
    : allCustomers.slice(0, 50);

  // Close dropdown when clicking outside
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (customerDropdownRef.current && !customerDropdownRef.current.contains(event.target as Node)) {
        setShowCustomerDropdown(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  /**
   * Validates if a job number already exists.
   */
  async function checkJobNumberExists(jobNumber: string): Promise<boolean> {
    if (!jobNumber || !jobNumber.trim()) {
      return false;
    }

    try {
      const response = await getJobs({ search: jobNumber.trim().toUpperCase(), limit: 1 });
      // Check if any job has an exact match (case-insensitive)
      const exists = response.jobs.some(job => 
        job.jobNumber.toUpperCase() === jobNumber.trim().toUpperCase()
      );
      return exists;
    } catch (err) {
      console.error('Error checking job number:', err);
      // If there's an error, assume it doesn't exist to allow submission
      // The backend will catch duplicates anyway
      return false;
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    setFailure(undefined);
    setValidation(false);
    const dateLabels: Record<string, string> = {'startDate': 'Start Date', 'dateQuoted': 'Date Quoted', 'registerDate': 'Register Date', 'poDate': 'PO Date', 'invoiceDate': 'Invoice Date', 'storePack': 'Store Pack date'};
    const badDates = Object.keys(dateLabels).filter(key => invalidDates[key]);
    const dateMessages = badDates.map(key => 'Enter a valid ' + dateLabels[key] + '.');


    try {
      // Collect all missing required fields
      const missingFields: string[] = [];

      if (!branches.some(b => b._id === formData.branch)) {
        missingFields.push('Branch (select an accessible branch)');
      }

      if (customerSelection === 'customer' && !formData.customer) {
        missingFields.push('Customer');
      } else if (customerSelection === 'cash' && (!formData.cashCustomer || !formData.cashCustomer.trim())) {
        missingFields.push('Cash Customer Name');
      }

      if (!formData.adm) {
        missingFields.push('Admin (ADM)');
      }

      if (!formData.repCode) {
        missingFields.push('Rep Code');
      }

      if (!formData.description) {
        missingFields.push('Service Description');
      }

      if (!formData.jobSource) {
        missingFields.push('Job Source');
      }

      const errors = validateBookingDrafts(rows, {
        activeTechnicianIds: new Set(technicians.map(t => t._id)),
        techniciansLoaded: listState === 'ready',
        originalBookingsById: new Map(),
      });
      setRowErrors(errors);
      setMissing([...missingFields, ...badDates]);
      missingFields.push(...errors.map(e => e.message));
      if (!mayBook && rows.some(row => !isBookingDraftCompletelyEmpty(row))) {
        missingFields.push('Booking access changed. Check your permissions before saving.');
      }
      missingFields.push(...dateMessages);
      // If there are missing fields, show error with list
      if (missingFields.length > 0) {
        setValidation(true);
        const fieldsList = missingFields.map(field => `• ${field}`).join('\n');
        setError(`Complete or correct these fields before saving.\n\n${fieldsList}`);
        setLoading(false);
        return;
      }

      // Validate job number if provided (super admin only)
      if (formData.jobNumber && formData.jobNumber.trim()) {
        const jobNumberExists = await checkJobNumberExists(formData.jobNumber.trim());
        if (jobNumberExists) {
          setError(`Job number "${formData.jobNumber.trim().toUpperCase()}" already exists. Please use a different job number.`);
          setLoading(false);
          return;
        }
      }

      const machineResolution = await resolveCanonicalMachineSelections(formData.machines || []);
      if (machineResolution.unresolvedMachineIds.length > 0) {
        setError('One or more selected machines could not be resolved safely. Refresh the machine selection and try again.');
        setLoading(false);
        return;
      }
      if (machineResolution.machineIds.join(',') !== (formData.machines || []).join(',')) {
        setFormData((current) => ({ ...current, machines: machineResolution.machineIds }));
      }

      // const today = getTodayDate(); // Removed unused variable
      const payload: any = {
        branch: formData.branch,
        status: formData.status && formData.status.trim() ? formData.status : undefined,
        valueExVat: formData.valueExVat ? parseFloat(formData.valueExVat) : undefined,
        adm: formData.adm || undefined,
        assistingAdm: formData.assistingAdm || undefined,
        repCode: formData.repCode || undefined,
        machines: machineResolution.machineIds.length > 0 ? machineResolution.machineIds : undefined,
        registerDate: formData.registerDate || undefined,
        rsrNumber: formData.rsrNumber || undefined,
        feedback: formData.feedback || undefined,
        poDate: formData.poDate || undefined,
        poNumber: formData.poNumber || undefined,
        oilSampleNumber: formData.oilSampleNumber || undefined,
        storePack: formData.storePack || undefined,
        invoiceDate: formData.invoiceDate || undefined,
        invNumber: formData.invNumber || undefined,
        description: formData.description || undefined,
        jobSource: formData.jobSource || undefined,
        startDate: formData.startDate || undefined,
        dateQuoted: formData.dateQuoted || undefined,
        notes: formData.notes || undefined,
      };

      const bookings = buildBookingsSavePayload(rows);
      if (bookings.length) payload.bookings = bookings;

      // Add job number if provided (super admin only)
      if (formData.jobNumber && formData.jobNumber.trim()) {
        payload.jobNumber = formData.jobNumber.trim().toUpperCase();
      }

      // Handle customer selection
      if (customerSelection === 'customer') {
        if (formData.customer) {
          payload.customer = formData.customer;
        }
      } else {
        if (formData.cashCustomer) {
          payload.cashCustomer = formData.cashCustomer;
        }
      }

      let claimedInspection = false;
      if (inspectionFollowUp) {
        const claim = await claimInspectionFollowUp(inspectionFollowUp.inspectionId);
        if (claim.state === 'already-linked') {
          setError('This inspection is already linked to a job. Another job was not created.');
          setLoading(false);
          return;
        }
        claimedInspection = true;
        payload.inspectionId = inspectionFollowUp.inspectionId;
      }

      let response;
      try {
        response = await createJob(payload);
      } catch (createError) {
        if (claimedInspection && inspectionFollowUp) {
          await releaseInspectionFollowUp(inspectionFollowUp.inspectionId).catch(() => undefined);
        }
        throw createError;
      }

      if (inspectionFollowUp && response.job) {
        try {
          await confirmInspectionFollowUp(inspectionFollowUp.inspectionId, response.job._id);
        } catch {
          setError(`Job ${response.job.jobNumber} was created. The printable inspection file still needs to be attached from the inspection list.`);
        }
      }
      onSaved();
      if (response.job && response.newAllocationIds?.length) onBookingsSaved?.(response.job,response.newAllocationIds);
      
      // If onJobCreated callback is provided, call it with the created job
      if (onJobCreated && response.job) {
        onJobCreated(response.job);
      } else {
        // Otherwise, just close the form
        onClose();
      }
    } catch (err: any) {
      // Parse error message for better user feedback
      const problem = describeFailure(err, { user: user?.id, action: 'Create job', job: formData.jobNumber, branch: branches.find(b => b._id === formData.branch)?.name });
      setFailure(problem);
      if (problem.message) { setError(problem.message); return; }
      const errorMsg = err.message || 'Failed to create job';
      const index = err?.details?.bookingIndex;
      const field = err?.details?.field;
      if (Number.isInteger(index) && ['technician','startDate','endDate'].includes(field)) {
        const row = rows.filter(r => !isBookingDraftCompletelyEmpty(r))[index];
        if (row) {
          const bookingNumber = rows.indexOf(row) + 1;
          const message = errorMsg.replace(/Booking \d+/g, 'Booking ' + bookingNumber);
          setRowErrors([{clientKey: row.clientKey, bookingIndex: index, bookingNumber, field, message}]);
          setError(message);
          return;
        }
      }
      
      // Check if it's a duplicate job number error from backend
      if (errorMsg.includes('duplicate') && errorMsg.includes('jobNumber')) {
        const jobNum = formData.jobNumber?.trim().toUpperCase() || '';
        setError(`❌ Duplicate Job Number\n\nJob number "${jobNum}" already exists in the system.\n\nPlease enter a different job number or leave it blank for auto-generation.`);
      } 
      // Check for other validation errors
      else if (errorMsg.toLowerCase().includes('required')) {
        setError(`❌ Missing Required Information\n\n${errorMsg}\n\nPlease fill in all required fields and try again.`);
      }
      // Generic error
      else {
        setError(`❌ Error Creating Job\n\n${errorMsg}`);
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      {error && <FormProblem title="Create New Job" message={error} failure={failure}
        validation={validation} close={() => { setError(''); setFailure(undefined); setValidation(false); }} />}

      <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 backdrop-blur-sm md:items-center md:p-4">
        <div className="max-h-[92dvh] w-full max-w-4xl overflow-y-auto rounded-t-2xl bg-white shadow-2xl md:max-h-[90vh] md:rounded-2xl">
          <div className="sticky top-0 z-20 flex items-center justify-between rounded-t-2xl bg-gradient-to-r from-[#0969a9] to-[#0a7bc4] px-4 py-3 text-white md:px-6 md:py-4">
            <div>
              <h2 className="text-lg font-bold md:text-xl">Create New Job</h2>
              {inspectionFollowUp ? (
                <p className="text-sm text-white/90">
                  From inspection {inspectionFollowUp.referenceNumber || inspectionFollowUp.siteLabel}. Choose the branch as usual. Leave the job number empty so the normal prefix is used.
                </p>
              ) : null}
            </div>
            <button
              onClick={onClose}
              className="rounded-lg p-2 transition-all hover:bg-white/20"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <form onSubmit={handleSubmit} className="relative z-0 space-y-5 p-4 md:p-6 [&_[aria-invalid=true]]:ring-2 [&_[aria-invalid=true]]:ring-red-600">{/* Removed inline error display */}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {true && (
              <div>
                <label className="block text-[14px] font-semibold text-slate-900 mb-2">
                  Job Number (Optional)
                </label>
                <input
                  type="text"
                  value={formData.jobNumber}
                  onChange={(e) => setFormData({ ...formData, jobNumber: e.target.value })}
                  className="w-full px-4 py-2.5 border border-gray-300 rounded-[8px] focus:ring-2 focus:ring-ars-primary focus:border-transparent text-[15px] uppercase"
                  placeholder="Leave empty for auto-generation"
                />
                <p className="mt-1 text-xs text-ars-body">
                  If left empty, a job number will be automatically generated
                </p>
              </div>
            )}

            <div>
              <label className="text-[14px] font-semibold text-slate-900 mb-2 flex items-center gap-1">
                Customer Type
                <HelpIcon 
                  content={helpContent.jobs.customer + ' ' + helpContent.jobs.cashCustomer}
                  size="sm"
                />
              </label>
              <select
                value={customerSelection}
                onChange={(e) => setCustomerSelection(e.target.value as 'customer' | 'cash')}
                style={{ fontSize: '15px' }} className="w-full px-4 py-2.5 border border-gray-300 rounded-[8px] focus:ring-2 focus:ring-ars-primary focus:border-transparent"
              >
                <option value="customer">Customer (from list)</option>
                <option value="cash">Cash Customer</option>
              </select>
            </div>

            {customerSelection === 'customer' && (
              <div ref={customerDropdownRef} className="relative">
                <label className="block text-[14px] font-semibold text-slate-900 mb-2">
                  Customer *
                </label>
                <div className="relative">
                  <input
                    type="text"
                    aria-invalid={missing.includes('Customer') || undefined} value={customerSearchTerm}
                    onChange={(e) => {
                      setCustomerSearchTerm(e.target.value);
                      setShowCustomerDropdown(true);
                      // Clear selection if user is typing something different
                      if (selectedCustomer && e.target.value !== selectedCustomer.name) {
                        setFormData({ ...formData, customer: '', machines: [] });
                        setSelectedCustomer(null);
                        setSelectedCustomerName('');
                        setMachines([]);
                      }
                    }}
                    onFocus={() => setShowCustomerDropdown(true)}
                    placeholder="Type to search customers..."
                    style={{ fontSize: '15px' }}
                    className={`w-full px-4 py-2.5 border rounded-[8px] focus:ring-2 focus:ring-ars-primary focus:border-transparent ${
                      selectedCustomer ? 'border-green-500 bg-green-50' : 'border-gray-300'
                    }`}
                  />
                  {selectedCustomer && (
                    <button
                      type="button"
                      onClick={() => {
                        setCustomerSearchTerm('');
                        setFormData({ ...formData, customer: '', machines: [] });
                        setSelectedCustomer(null);
                        setSelectedCustomerName('');
                        setMachines([]);
                      }}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>
                
                {/* Dropdown */}
                {showCustomerDropdown && (
                  <div className="absolute z-50 w-full mt-1 bg-white border border-gray-300 rounded-lg shadow-lg max-h-60 overflow-y-auto">
                    {/* Customer list */}
                    {filteredCustomers.length > 0 ? (
                      filteredCustomers.map((customer) => (
                        <button
                          key={customer._id}
                          type="button"
                          onClick={() => handleCustomerSelect(customer)}
                          className={`w-full px-4 py-2.5 text-left hover:bg-gray-100 ${
                            selectedCustomer?._id === customer._id ? 'bg-green-50 text-green-700' : ''
                          }`}
                        >
                          {customer.name}
                        </button>
                      ))
                    ) : customerSearchTerm.length > 0 ? (
                      <div className="px-4 py-3 text-gray-500 text-sm">
                        No customers found matching "{customerSearchTerm}"
                      </div>
                    ) : (
                      <div className="px-4 py-3 text-gray-500 text-sm">
                        Start typing to search customers...
                      </div>
                    )}
                  </div>
                )}
                
                {selectedCustomerName && (
                  <p className="mt-1 text-xs text-green-600">
                    ✓ Selected: <span className="font-medium">{selectedCustomerName}</span>
                  </p>
                )}
              </div>
            )}

            {customerSelection === 'cash' && (
              <div>
                <label className="block text-[14px] font-semibold text-slate-900 mb-2">
                  Cash Customer Name *
                </label>
                <input
                  type="text"
                  aria-invalid={missing.includes('Cash Customer Name') || undefined} value={formData.cashCustomer}
                  onChange={(e) => setFormData({ ...formData, cashCustomer: e.target.value })}
                  style={{ fontSize: '15px' }} className="w-full px-4 py-2.5 border border-gray-300 rounded-[8px] focus:ring-2 focus:ring-ars-primary focus:border-transparent"
                  placeholder="e.g., John Citizen"
                />
              </div>
            )}

            {/* Notes field - shows under customer */}
            <div className="col-span-1">
              <label className="block text-[14px] font-semibold text-slate-900 mb-2">
                Notes <span className="font-normal text-gray-500 text-xs">(Site/Location)</span>
              </label>
              <input
                type="text"
                value={formData.notes}
                onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                maxLength={50}
                style={{ fontSize: '15px' }} className="w-full px-4 py-2.5 border border-gray-300 rounded-[8px] focus:ring-2 focus:ring-ars-primary focus:border-transparent"
                placeholder="e.g., Sandton Branch"
              />
            </div>

            <div>
              <label className="block text-[14px] font-semibold text-slate-900 mb-2">
                Rep Code *
              </label>
              <select
                aria-invalid={missing.includes('Rep Code') || undefined} value={formData.repCode}
                onChange={(e) => {
                  const selectedRepCodeId = e.target.value;
                  const selectedRepCode = repCodes.find(rc => rc._id === selectedRepCodeId);
                  
                  // Auto-populate branch and admin code if rep has them linked (uses first entry)
                  if (selectedRepCode) {
                    const updates: any = { repCode: selectedRepCodeId };
                    
                    if (selectedRepCode.adminCodes && selectedRepCode.adminCodes.length > 0) {
                      updates.adm = selectedRepCode.adminCodes[0];
                    }
                    
                    const branchId = firstLinkedBranchId(selectedRepCode.branches);
                    if (branchId) {
                      updates.branch = branches.some(b => b._id === branchId) ? branchId : '';
                    }
                    
                    setFormData({ ...formData, ...updates });
                  } else {
                    setFormData({ ...formData, repCode: selectedRepCodeId });
                  }
                }}
                style={{ fontSize: '15px' }} className="w-full px-4 py-2.5 border border-gray-300 rounded-[8px] focus:ring-2 focus:ring-ars-primary focus:border-transparent"
              >
                <option value="">Select Rep Code</option>
                {repCodes && repCodes.length > 0 ? (
                  repCodes.map((repCode) => (
                    <option key={repCode._id} value={repCode._id}>
                      {repCode.code}
                    </option>
                  ))
                ) : (
                  <option value="" disabled>Loading rep codes...</option>
                )}
              </select>
            </div>

            <div>
              <label className="text-[14px] font-semibold text-slate-900 mb-2 flex items-center gap-1">
                Branch *
                <HelpIcon 
                  content={helpContent.filters.branch}
                  size="sm"
                />
              </label>
              <select
                aria-invalid={missing.includes('Branch (select an accessible branch)') || undefined} value={formData.branch}
                onChange={(e) => setFormData({ ...formData, branch: e.target.value })}
                style={{ fontSize: '15px' }} className="w-full px-4 py-2.5 border border-gray-300 rounded-[8px] focus:ring-2 focus:ring-ars-primary focus:border-transparent"
              >
                <option value="">{branches.length ? 'Select Branch' : 'No accessible branch — contact an administrator'}</option>
                {(() => {
                  const selectedRepCode = repCodes.find(rc => rc._id === formData.repCode);
                  const linkedBranchIds = selectedRepCode?.branches?.map((b: any) => typeof b === 'object' ? b._id : b) || [];
                  const linkedBranches = linkedBranchIds.length > 0 ? branches.filter(b => linkedBranchIds.includes(b._id)) : [];
                  const otherBranches = linkedBranchIds.length > 0 ? branches.filter(b => !linkedBranchIds.includes(b._id)) : branches;
                  return (
                    <>
                      {linkedBranches.map((branch) => (
                        <option key={branch._id} value={branch._id}>
                          ★ {branch.name}
                        </option>
                      ))}
                      {linkedBranches.length > 0 && otherBranches.length > 0 && (
                        <option disabled>── Other branches ──</option>
                      )}
                      {otherBranches.map((branch) => (
                        <option key={branch._id} value={branch._id}>
                          {branch.name}
                        </option>
                      ))}
                    </>
                  );
                })()}
              </select>
            </div>

            <div>
              <label className="text-[14px] font-semibold text-slate-900 mb-2 flex items-center gap-1">
                Initial Status *
                <HelpIcon 
                  content={helpContent.jobs.status}
                  size="sm"
                />
              </label>
              <select
                value={formData.status}
                onChange={(e) => setFormData({ ...formData, status: e.target.value })}
                style={{ fontSize: '15px' }} className="w-full px-4 py-2.5 border border-gray-300 rounded-[8px] focus:ring-2 focus:ring-ars-primary focus:border-transparent"
              >
                {statuses && statuses.length > 0 ? (
                  statuses.map((status) => (
                    <option key={status._id} value={status._id}>
                      {status.name}
                    </option>
                  ))
                ) : (
                  <option value="" disabled>No statuses available</option>
                )}
              </select>
            </div>

            <div>
              <label className="block text-[14px] font-semibold text-slate-900 mb-2">
                Admin (ADM)
              </label>
              <select
                aria-invalid={missing.includes('Admin (ADM)') || undefined} value={formData.adm}
                onChange={(e) => setFormData({ ...formData, adm: e.target.value })}
                style={{ fontSize: '15px' }} className="w-full px-4 py-2.5 border border-gray-300 rounded-[8px] focus:ring-2 focus:ring-ars-primary focus:border-transparent"
              >
                <option value="">Select Admin</option>
                {(() => {
                  const selectedRepCode = repCodes.find(rc => rc._id === formData.repCode);
                  const linkedAdminCodes = selectedRepCode?.adminCodes || [];
                  const activeAdminCodes = (adminCodes || []).filter(ac => ac.isActive);
                  const linked = linkedAdminCodes.length > 0 ? activeAdminCodes.filter(ac => linkedAdminCodes.includes(ac.code)) : [];
                  const others = linkedAdminCodes.length > 0 ? activeAdminCodes.filter(ac => !linkedAdminCodes.includes(ac.code)) : activeAdminCodes;
                  return (
                    <>
                      {linked.map((adminCode) => (
                        <option key={adminCode._id} value={adminCode.code}>
                          \u2605 {adminCode.code} {adminCode.description ? `- ${adminCode.description}` : ''}
                        </option>
                      ))}
                      {linked.length > 0 && others.length > 0 && (
                        <option disabled>\u2500\u2500 Other admins \u2500\u2500</option>
                      )}
                      {others.map((adminCode) => (
                        <option key={adminCode._id} value={adminCode.code}>
                          {adminCode.code} {adminCode.description ? `- ${adminCode.description}` : ''}
                        </option>
                      ))}
                    </>
                  );
                })()}
              </select>
            </div>

            <div>
              <label className="block text-[14px] font-semibold text-slate-900 mb-2">
                Assisting Admin (ADM)
              </label>
              <select
                value={formData.assistingAdm}
                onChange={(e) => setFormData({ ...formData, assistingAdm: e.target.value })}
                style={{ fontSize: '15px' }} className="w-full px-4 py-2.5 border border-gray-300 rounded-[8px] focus:ring-2 focus:ring-ars-primary focus:border-transparent"
              >
                <option value="">Select Admin</option>
                {adminCodes && adminCodes.length > 0 ? (
                  adminCodes
                    .filter(ac => ac.isActive)
                    .map((adminCode) => (
                      <option key={adminCode._id} value={adminCode.code}>
                        {adminCode.code} {adminCode.description ? `- ${adminCode.description}` : ''}
                      </option>
                    ))
                ) : (
                  <option value="" disabled>Loading admin codes...</option>
                )}
              </select>
            </div>


            <div>
              <label className="block text-[14px] font-semibold text-slate-900 mb-2">
                Service Description
              </label>
              <select
                aria-invalid={missing.includes('Service Description') || undefined} value={formData.description}
                onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                style={{ fontSize: '15px' }} className="w-full px-4 py-2.5 border border-gray-300 rounded-[8px] focus:ring-2 focus:ring-ars-primary focus:border-transparent"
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
            </div>

            <div>
              <label className="block text-[14px] font-semibold text-slate-900 mb-2">
                Job Source
              </label>
              <select
                aria-invalid={missing.includes('Job Source') || undefined} value={formData.jobSource}
                onChange={(e) => setFormData({ ...formData, jobSource: e.target.value })}
                style={{ fontSize: '15px' }} className="w-full px-4 py-2.5 border border-gray-300 rounded-[8px] focus:ring-2 focus:ring-ars-primary focus:border-transparent"
              >
                <option value="">Select Source</option>
                {jobSources && jobSources.length > 0 ? (
                  jobSources.map((source) => (
                    <option key={source._id} value={source._id}>
                      {source.name}{source.isDefault ? ' (Default)' : ''}
                    </option>
                  ))
                ) : (
                  <option value="" disabled>Loading sources...</option>
                )}
              </select>
            </div>

            <div>
              <label className="text-[14px] font-semibold text-slate-900 mb-2 flex items-center gap-1">
                Value (ex VAT)
                <HelpIcon 
                  content={helpContent.jobs.valueExVat}
                  size="sm"
                />
              </label>
              <input
                type="number"
                step="0.01"
                value={formData.valueExVat}
                onChange={(e) => setFormData({ ...formData, valueExVat: e.target.value })}
                style={{ fontSize: '15px' }} className="w-full px-4 py-2.5 border border-gray-300 rounded-[8px] focus:ring-2 focus:ring-ars-primary focus:border-transparent"
                placeholder="10000.00"
              />
            </div>

            <div>
              <label className="text-[14px] font-semibold text-slate-900 mb-2 flex items-center gap-1">
                Start Date
                <HelpIcon 
                  content={helpContent.jobs.startDate}
                  size="sm"
                />
              </label>
              <SmartDateInput {...dateProps('startDate')}
                value={formData.startDate || getTodayDate()}
                onChange={(e) => setFormData({ ...formData, startDate: e.target.value })}
                style={{ fontSize: '15px' }} className="w-full px-4 py-2.5 border border-gray-300 rounded-[8px] focus:ring-2 focus:ring-ars-primary focus:border-transparent"
              />
            </div>

            <div>
              <label className="text-[14px] font-semibold text-slate-900 mb-2 flex items-center gap-1">
                Date Quoted
                <HelpIcon 
                  content={helpContent.jobs.dateQuoted}
                  size="sm"
                />
              </label>
              <SmartDateInput {...dateProps('dateQuoted')}
                value={formData.dateQuoted || ''}
                onChange={(e) => setFormData({ ...formData, dateQuoted: e.target.value })}
                style={{ fontSize: '15px' }} className="w-full px-4 py-2.5 border border-gray-300 rounded-[8px] focus:ring-2 focus:ring-ars-primary focus:border-transparent"
              />
            </div>

            {/* Machines Selection - Show if customer or cash customer is selected, OR if Rental branch is selected */}
            {(formData.customer || (customerSelection === 'cash' && formData.cashCustomer) || isRentalBranch) && (
              <div ref={machinesSectionRef} className="md:col-span-2">
                <label className="text-[14px] font-semibold text-slate-900 mb-2 flex items-center gap-2">
                  <Wrench className="w-4 h-4 text-ars-primary" />
                  {isRentalBranch ? 'Rental Fleet Machines' : 'Machines'}
                  {isRentalBranch && (
                    <span className="text-xs font-normal text-amber-600 bg-amber-50 px-2 py-0.5 rounded">
                      Rental Branch Selected
                    </span>
                  )}
                </label>
                <div className="space-y-3">
                  {/* Display selected machines */}
                  {Array.isArray(formData.machines) && formData.machines.length > 0 && (
                    <div className="space-y-2 max-h-48 overflow-y-auto">
                      {formData.machines.map((machineId, index) => {
                        // Look in both customer machines and rental machines
                        const machine = machines.find(m => m._id === machineId) || rentalMachines.find(m => m._id === machineId);
                        if (!machine) return null;
                        
                        // Auto-detect service type from Make or machineType field if not explicitly set
                        const makeLC = (machine.make || '').toLowerCase();
                        const typeLC = (machine.machineType || '').toLowerCase();
                        const isDateBased = machine.serviceType === 'date' || 
                          (!machine.serviceType && (typeLC.includes('dryer') || typeLC.includes('blower') || typeLC.includes('vacuum') || typeLC.includes('air receiver') || makeLC.includes('dryer') || makeLC.includes('blower') || makeLC.includes('vacuum') || makeLC.includes('air receiver')));
                        const serviceInfo = isDateBased
                          ? `Next Service: ${machine.nextServiceDate ? new Date(machine.nextServiceDate).toLocaleDateString() : 'N/A'}`
                          : `Hours: ${machine.machineHours?.toLocaleString() || 0} • Next: ${machine.nextServiceHours?.toLocaleString() || 0}`;
                        
                        return (
                          <div key={machine._id || index} className={`p-3 rounded-lg border flex items-center justify-between ${machine.isRental ? 'bg-amber-50 border-amber-200' : 'bg-gray-50 border-gray-200'}`}>
                            <div className="flex-1 min-w-0">
                              <div className="font-semibold text-ars-heading text-sm flex items-center gap-2">
                                {machine.assetNumber && <span className="text-amber-700">[{machine.assetNumber}]</span>}
                                {machine.make} {machine.model}
                                {machine.isRental && (
                                  <span className="text-[10px] font-medium text-amber-700 bg-amber-100 px-1.5 py-0.5 rounded">RENTAL</span>
                                )}
                                {isDateBased && (
                                  <span className="text-[10px] font-medium text-blue-700 bg-blue-100 px-1.5 py-0.5 rounded">DATE</span>
                                )}
                              </div>
                              <div className="text-xs text-ars-body mt-1">
                                Serial: {machine.serialNumber} • {serviceInfo}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                const updatedMachines = formData.machines?.filter(id => id !== machineId) || [];
                                setFormData({ ...formData, machines: updatedMachines });
                              }}
                              className="ml-2 px-2 py-1 text-red-600 hover:bg-red-50 rounded transition-colors text-sm flex-shrink-0"
                            >
                              Remove
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                  
                  {/* Rental Machines Dropdown - Show when Rental branch is selected */}
                  {isRentalBranch && (
                    <div className="flex flex-col sm:flex-row gap-2 relative z-10">
                      <select
                        value=""
                        aria-label="Add rental machine"
                        onChange={(e) => {
                          if (e.target.value) {
                            const currentMachines = Array.isArray(formData.machines) ? formData.machines : [];
                            if (!currentMachines.includes(e.target.value)) {
                              setFormData({ ...formData, machines: [...currentMachines, e.target.value] });
                            }
                            e.target.value = '';
                          }
                        }}
                        className="flex-1 min-w-0 px-4 py-2.5 border border-amber-300 rounded-[8px] focus:ring-2 focus:ring-amber-500 focus:border-transparent text-[15px] bg-amber-50"
                      >
                        <option value="">Select Rental Machine to Add</option>
                        {rentalMachines && rentalMachines.length > 0 ? (
                          rentalMachines
                            .filter(m => {
                              if (!isCanonicalMachineSelectable(m)) return false;
                              const currentMachines = Array.isArray(formData.machines) ? formData.machines : [];
                              return !currentMachines.includes(m._id);
                            })
                            .map((machine) => {
                              const serviceInfo = machine.serviceType === 'date'
                                ? (machine.nextServiceDate ? `Due: ${new Date(machine.nextServiceDate).toLocaleDateString()}` : 'Date-based')
                                : `${machine.machineHours || 0} hrs`;
                              return (
                                <option key={machine._id} value={machine._id}>
                                  {machine.assetNumber ? `[${machine.assetNumber}] ` : ''}{machine.make} {machine.model} - {machine.serialNumber} ({serviceInfo})
                                </option>
                              );
                            })
                        ) : (
                          <option value="" disabled>No rental machines found</option>
                        )}
                      </select>
                    </div>
                  )}

                  {/* Customer Machines Dropdown - Show when customer is selected */}
                  {(formData.customer || (customerSelection === 'cash' && formData.cashCustomer)) && (
                    <div className="flex flex-col sm:flex-row gap-2 relative z-10">
                      <select
                        value=""
                        aria-label="Add customer machine"
                        onChange={(e) => {
                          if (e.target.value) {
                            const currentMachines = Array.isArray(formData.machines) ? formData.machines : [];
                            if (!currentMachines.includes(e.target.value)) {
                              setFormData({ ...formData, machines: [...currentMachines, e.target.value] });
                            }
                            e.target.value = '';
                          }
                        }}
                        className="flex-1 min-w-0 px-4 py-2.5 border border-gray-300 rounded-[8px] focus:ring-2 focus:ring-ars-primary focus:border-transparent text-[15px] bg-white"
                      >
                        <option value="">{isRentalBranch ? 'Or Select Customer Machine' : 'Select Machine to Add'}</option>
                        {machines && machines.length > 0 ? (
                          machines
                            .filter(m => {
                              if (!isCanonicalMachineSelectable(m)) return false;
                              const currentMachines = Array.isArray(formData.machines) ? formData.machines : [];
                              return !currentMachines.includes(m._id);
                            })
                            .map((machine) => (
                              <option key={machine._id} value={machine._id}>
                                {machine.make} {machine.model} - {machine.serialNumber} ({machine.machineHours} hrs)
                              </option>
                            ))
                        ) : (
                          <option value="" disabled>No machines found for this customer</option>
                        )}
                      </select>
                      {showInlineMachineCreate ? (
                        <button
                          type="button"
                          onClick={() => setShowNewMachineForm(!showNewMachineForm)}
                          className="px-4 py-2.5 bg-ars-primary text-white rounded-[8px] hover:bg-ars-primary/90 transition-colors whitespace-nowrap flex-shrink-0 flex items-center justify-center gap-1 sm:w-auto w-full"
                        >
                          <Plus className="w-4 h-4" />
                          {showNewMachineForm ? 'Cancel' : 'New Machine'}
                        </button>
                      ) : (
                        <p className="text-sm text-ars-body" role="note">
                          New machines must be created from the Machines tab first. After creating the machine, return here and link it to the job.
                        </p>
                      )}
                    </div>
                  )}
                  
                  {/* New Machine Form */}
                  {showNewMachineForm && showInlineMachineCreate && (
                    <div className="p-4 bg-gray-50 rounded-[8px] border border-gray-200 space-y-3">
                      <h4 className="font-semibold text-ars-heading text-sm">Add New Machine</h4>
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div>
                          <label className="block text-xs font-semibold text-ars-body mb-1">Machine Type *</label>
                          <select
                            value={newMachine.machineType}
                            onChange={e => setNewMachine({ ...newMachine, machineType: e.target.value })}
                            className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-ars-primary focus:border-transparent text-sm"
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
                          <label className="block text-xs font-semibold text-ars-body mb-1">Make *</label>
                          <input
                            type="text"
                            value={newMachine.make}
                            onChange={(e) => setNewMachine({ ...newMachine, make: e.target.value })}
                            className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-ars-primary focus:border-transparent text-sm"
                            placeholder="e.g., Caterpillar"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-ars-body mb-1">Model *</label>
                          <input
                            type="text"
                            value={newMachine.model}
                            onChange={(e) => setNewMachine({ ...newMachine, model: e.target.value })}
                            className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-ars-primary focus:border-transparent text-sm"
                            placeholder="e.g., CAT 320"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-ars-body mb-1">Serial Number *</label>
                          <input
                            type="text"
                            value={newMachine.serialNumber}
                            onChange={(e) => setNewMachine({ ...newMachine, serialNumber: e.target.value })}
                            className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-ars-primary focus:border-transparent text-sm"
                            placeholder="Serial number"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-ars-body mb-1">Machine Hours</label>
                          <input
                            type="number"
                            value={newMachine.machineHours}
                            onChange={(e) => setNewMachine({ ...newMachine, machineHours: e.target.value })}
                            className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-ars-primary focus:border-transparent text-sm"
                            placeholder="0"
                            min="0"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-ars-body mb-1">Next Service Hours</label>
                          <input
                            type="number"
                            value={newMachine.nextServiceHours}
                            onChange={(e) => setNewMachine({ ...newMachine, nextServiceHours: e.target.value })}
                            className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-ars-primary focus:border-transparent text-sm"
                            placeholder="0"
                            min="0"
                          />
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={handleCreateMachine}
                        disabled={creatingMachine}
                        className="w-full px-4 py-2 bg-ars-primary text-white rounded-lg hover:bg-ars-primary/90 transition-colors disabled:opacity-50 font-bold text-[14px]"
                      >
                        {creatingMachine ? 'CREATING...' : 'CREATE MACHINE'}
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}

            <div>
              <label className="block text-[14px] font-semibold text-slate-900 mb-2">
                Register Date
              </label>
              <SmartDateInput {...dateProps('registerDate')}
                value={formData.registerDate}
                onChange={(e) => setFormData({ ...formData, registerDate: e.target.value })}
                style={{ fontSize: '15px' }} className="w-full px-4 py-2.5 border border-gray-300 rounded-[8px] focus:ring-2 focus:ring-ars-primary focus:border-transparent"
              />
            </div>

            <div>
              <label className="block text-[14px] font-semibold text-slate-900 mb-2">
                RSR #
              </label>
              <input
                type="text"
                value={formData.rsrNumber}
                onChange={(e) => setFormData({ ...formData, rsrNumber: e.target.value })}
                style={{ fontSize: '15px' }} className="w-full px-4 py-2.5 border border-gray-300 rounded-[8px] focus:ring-2 focus:ring-ars-primary focus:border-transparent"
                placeholder="Enter RSR number"
              />
            </div>

            <div>
              <label className="block text-[14px] font-semibold text-slate-900 mb-2">
                PO Date
              </label>
              <SmartDateInput {...dateProps('poDate')}
                value={formData.poDate}
                onChange={(e) => setFormData({ ...formData, poDate: e.target.value })}
                style={{ fontSize: '15px' }} className="w-full px-4 py-2.5 border border-gray-300 rounded-[8px] focus:ring-2 focus:ring-ars-primary focus:border-transparent"
              />
            </div>

            <div>
              <label className="block text-[14px] font-semibold text-slate-900 mb-2">
                PO Number
              </label>
              <input
                type="text"
                value={formData.poNumber}
                onChange={(e) => setFormData({ ...formData, poNumber: e.target.value })}
                style={{ fontSize: '15px' }} className="w-full px-4 py-2.5 border border-gray-300 rounded-[8px] focus:ring-2 focus:ring-ars-primary focus:border-transparent"
                placeholder="Enter PO number"
              />
            </div>

            <div>
              <label className="block text-[14px] font-semibold text-slate-900 mb-2">
                Oil Sample #
              </label>
              <input
                type="text"
                value={formData.oilSampleNumber}
                onChange={(e) => setFormData({ ...formData, oilSampleNumber: e.target.value })}
                style={{ fontSize: '15px' }} className="w-full px-4 py-2.5 border border-gray-300 rounded-[8px] focus:ring-2 focus:ring-ars-primary focus:border-transparent"
                placeholder="Enter oil sample number"
              />
            </div>

            <div>
              <label className="block text-[14px] font-semibold text-slate-900 mb-2">
                Store Pack
              </label>
              <SmartDateInput {...dateProps('storePack')}
                value={formData.storePack}
                onChange={(e) => setFormData({ ...formData, storePack: e.target.value })}
                style={{ fontSize: '15px' }} className="w-full px-4 py-2.5 border border-gray-300 rounded-[8px] focus:ring-2 focus:ring-ars-primary focus:border-transparent"
              />
            </div>

            <div>
              <label className="block text-[14px] font-semibold text-slate-900 mb-2">
                Invoice Date
              </label>
              <SmartDateInput {...dateProps('invoiceDate')}
                value={formData.invoiceDate}
                onChange={(e) => setFormData({ ...formData, invoiceDate: e.target.value })}
                style={{ fontSize: '15px' }} className="w-full px-4 py-2.5 border border-gray-300 rounded-[8px] focus:ring-2 focus:ring-ars-primary focus:border-transparent"
              />
            </div>

            <div>
              <label className="block text-[14px] font-semibold text-slate-900 mb-2">
                Inv #
              </label>
              <input
                type="text"
                value={formData.invNumber}
                onChange={(e) => setFormData({ ...formData, invNumber: e.target.value })}
                style={{ fontSize: '15px' }} className="w-full px-4 py-2.5 border border-gray-300 rounded-[8px] focus:ring-2 focus:ring-ars-primary focus:border-transparent"
                placeholder="Enter invoice number"
              />
            </div>

            <div className="md:col-span-2">
              <label className="block text-[14px] font-semibold text-slate-900 mb-2">
                Feedback
              </label>
              <textarea
                rows={4}
                value={formData.feedback}
                onChange={(e) => setFormData({ ...formData, feedback: e.target.value })}
                className="w-full px-4 py-2.5 border border-gray-300 rounded-[8px] focus:ring-2 focus:ring-ars-primary focus:border-transparent resize-none text-[15px]"
                placeholder="Enter feedback or notes..."
              />
            </div>

            {mayBook && <section className="space-y-3 md:col-span-2" aria-label="Technician Bookings">
              <h3 className="font-semibold text-slate-900">Technician Bookings</h3>
              <p className="text-sm text-slate-600">Leave blank to book later. For a one-day booking, enter From and we’ll fill in To.</p>
              {listState === 'failed' && <p role="alert" className="text-red-700">
                The technician list could not load. <button type="button" className="underline" onClick={loadTechnicians}>Retry</button>
              </p>}
              {rows.map((row, i) => {
                const key = row.clientKey;
                const label = ' for Booking ' + (i + 1);
                const issues = rowErrors.filter(err => err.clientKey === key);
                const inputClass = 'mt-1 block w-full rounded-lg border border-gray-300 bg-white px-3 py-2 font-normal';
                return <fieldset key={key} disabled={loading} className="min-w-0 rounded-lg border border-slate-200 p-3">
                  <legend className="px-1 text-sm text-slate-600">Booking {i + 1}</legend>
                  <div className="grid grid-cols-2 items-end gap-3 text-sm font-semibold md:grid-cols-[minmax(0,1.5fr)_1fr_1fr_auto]">
                    <label className="col-span-2 min-w-0 md:col-span-1">Technician
                      <select aria-label={'Technician' + label} value={row.technicianId} className={inputClass}
                        aria-invalid={issues.some(e => e.field === 'technician') || undefined}
                        onChange={e => {
                          const technicianId = e.target.value;
                          changeRow(key, 'technician', d => ({ ...d, technicianId }));
                        }}>
                        <option value="">{listState === 'loading' ? 'Loading…' : 'Select Technician'}</option>
                        {technicians.map(t => <option key={t._id} value={t._id}>{t.name}</option>)}
                      </select>
                    </label>
                    {(['startDate', 'endDate'] as const).map(field => {
                      const from = field === 'startDate';
                      const title = from ? 'From' : 'To';
                      const flag = from ? 'invalidStartText' : 'invalidEndText';
                      return <div key={field} className="min-w-0">
                        <label htmlFor={key + field}>{title}</label>
                        <SmartDateInput id={key + field} ariaLabel={title + ' date' + label}
                          ariaInvalid={issues.some(e => e.field === field)}
                          className={inputClass} value={row[field]} min={from ? undefined : row.startDate}
                          onInvalidChange={bad => {
                            if (Boolean(row[flag]) !== bad) changeRow(key, field, d => ({ ...d, [flag]: bad }));
                          }}
                          onChange={e => changeRow(key, field, d => (from ? applyFromDateChange : applyToDateChange)(d, e.target.value))}
                        />
                      </div>;
                    })}
                    <button type="button" aria-label={'Remove Booking ' + (i + 1)} className="py-2 text-red-700"
                      onClick={() => {
                        setRows(prev => prev.filter(item => item.clientKey !== key));
                        setRowErrors([]);
                      }}>Remove</button>
                  </div>
                  {issues.map(e => <p key={e.field} className="mt-1 text-sm text-red-700">{e.message}</p>)}
                </fieldset>;
              })}
              <button type="button" disabled={loading} onClick={() => {
                const draft = createEmptyBookingDraft();
                setRows(prev => [...prev, draft]);
              }} className="rounded-lg bg-ars-primary px-4 py-2 text-white">Add Technician</button>
            </section>}
          </div>

          <div className="flex gap-3 justify-end pt-4">
            <button
              type="button"
              onClick={onClose}
              className="px-6 py-3 border border-gray-300 rounded-[8px] font-bold text-[14px] text-ars-body hover:bg-gray-50 transition-colors"
            >
              CANCEL
            </button>
            <button
              type="submit"
              disabled={loading}
              className="px-6 py-3 bg-gradient-to-r from-[#f7c12b] to-[#f9d04a] text-[#383838] rounded-[8px] font-bold text-[14px] shadow-lg hover:shadow-xl transition-all duration-300 hover:scale-105 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {loading ? 'CREATING...' : 'CREATE JOB'}
            </button>
          </div>
        </form>
      </div>
    </div>
    </>
  );
}
