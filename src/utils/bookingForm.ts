import type { Job } from '../lib/api';

export type BookingFieldKey = 'technician' | 'startDate' | 'endDate';

export interface BookingDraft {
  clientKey: string;
  bookingId?: string;
  bookingRevision?: string;
  technicianId: string;
  technicianName?: string;
  startDate: string;
  endDate: string;
  startTime?: string;
  endTime?: string;
  location?: string;
  notes?: string;
  hoursWorked?: number;
  autoFollowEndDate: boolean;
  pendingCancel?: boolean;
  invalidStartText?: boolean;
  invalidEndText?: boolean;
}

export interface BookingValidationError {
  clientKey: string;
  bookingIndex: number;
  bookingNumber: number;
  field: BookingFieldKey;
  message: string;
}

export interface BookingSaveItem {
  bookingId?: string;
  bookingRevision?: string;
  action?: 'cancel';
  technicianId?: string;
  startDate?: string;
  endDate?: string;
  startTime?: string;
  endTime?: string;
  location?: string;
  notes?: string;
}

let draftCounter = 0;

export function nextBookingDraftKey(): string {
  draftCounter += 1;
  return `booking-draft-${Date.now()}-${draftCounter}`;
}

export function normalizeBookingDateValue(value: string | Date | undefined | null): string {
  if (!value) return '';
  if (value instanceof Date) {
    return Number.isFinite(value.getTime()) ? value.toISOString().slice(0, 10) : '';
  }
  const str = String(value).trim();
  if (!str) return '';
  return str.split('T')[0];
}

export function isValidCalendarDate(isoDay: string): boolean {
  const match = isoDay.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const d = new Date(Date.UTC(year, month - 1, day));
  return (
    d.getUTCFullYear() === year &&
    d.getUTCMonth() === month - 1 &&
    d.getUTCDate() === day
  );
}

export function createBookingDraftsFromJob(bookings?: Job['bookings']): BookingDraft[] {
  if (!Array.isArray(bookings)) return [];
  return bookings.map((b) => ({
    clientKey: b.bookingId ? `saved-${b.bookingId}` : nextBookingDraftKey(),
    bookingId: b.bookingId,
    bookingRevision: b.bookingRevision,
    technicianId: b.technicianId || '',
    technicianName: b.technicianName || '',
    startDate: normalizeBookingDateValue(b.startDate),
    endDate: normalizeBookingDateValue(b.endDate),
    startTime: b.startTime,
    endTime: b.endTime,
    location: b.location,
    notes: b.notes,
    hoursWorked: b.hoursWorked,
    autoFollowEndDate: false,
    pendingCancel: false,
    invalidStartText: false,
    invalidEndText: false,
  }));
}

export function createEmptyBookingDraft(clientKey = nextBookingDraftKey()): BookingDraft {
  return {
    clientKey,
    technicianId: '',
    technicianName: '',
    startDate: '',
    endDate: '',
    autoFollowEndDate: true,
    pendingCancel: false,
    invalidStartText: false,
    invalidEndText: false,
  };
}

/**
 * Updates From date according to the automatic end-date rule:
 * - If To is empty, populate To with the selected From date and mark auto-following.
 * - If To is still automatically following From, update both dates together.
 * - Never silently overwrite a manually selected To date.
 */
export function applyFromDateChange(draft: BookingDraft, nextStartDate: string): BookingDraft {
  const cleanStart = normalizeBookingDateValue(nextStartDate);
  if (!cleanStart) {
    if (draft.autoFollowEndDate && !draft.invalidEndText) {
      return {
        ...draft,
        startDate: '',
        endDate: '',
        autoFollowEndDate: true,
        invalidStartText: false,
        invalidEndText: false,
      };
    }
    return {
      ...draft,
      startDate: '',
      invalidStartText: false,
    };
  }

  const endIsEmpty = !draft.endDate.trim();
  const shouldFollow = !draft.invalidEndText && (endIsEmpty || draft.autoFollowEndDate);
  if (shouldFollow) {
    return {
      ...draft,
      startDate: cleanStart,
      endDate: cleanStart,
      autoFollowEndDate: true,
      invalidStartText: false,
      invalidEndText: false,
    };
  }

  return {
    ...draft,
    startDate: cleanStart,
    autoFollowEndDate: false,
    invalidStartText: false,
  };
}

/**
 * Updates To date independently and stops automatic following so future From changes
 * never silently overwrite the user's chosen To date.
 */
export function applyToDateChange(draft: BookingDraft, nextEndDate: string): BookingDraft {
  const cleanEnd = normalizeBookingDateValue(nextEndDate);
  return {
    ...draft,
    endDate: cleanEnd,
    autoFollowEndDate: false,
    invalidEndText: false,
  };
}

export function isBookingDraftCompletelyEmpty(draft: BookingDraft): boolean {
  if (draft.bookingId || draft.pendingCancel) return false;
  return (
    !draft.technicianId.trim() &&
    !draft.startDate.trim() &&
    !draft.endDate.trim() &&
    !draft.invalidStartText &&
    !draft.invalidEndText &&
    !(draft.startTime || '').trim() &&
    !(draft.endTime || '').trim() &&
    !(draft.location || '').trim() &&
    !(draft.notes || '').trim()
  );
}

export function getActiveBookingDrafts(drafts: BookingDraft[]): BookingDraft[] {
  return drafts.filter((d) => !d.pendingCancel);
}

export function getPendingCancelDrafts(drafts: BookingDraft[]): BookingDraft[] {
  return drafts.filter((d) => Boolean(d.pendingCancel && d.bookingId));
}

export function formatBookingDateRangeLabel(startDate?: string, endDate?: string): string {
  const s = normalizeBookingDateValue(startDate);
  const e = normalizeBookingDateValue(endDate);
  if (!s && !e) return '-';
  if (!e || s === e) return s || e;
  return `${s} to ${e}`;
}

export function validateBookingDrafts(
  drafts: BookingDraft[],
  options: {
    activeTechnicianIds: Set<string>;
    techniciansLoaded: boolean;
    originalBookingsById: Map<string, { technicianId: string }>;
  },
): BookingValidationError[] {
  const visibleActive = drafts.filter((d) => !d.pendingCancel);
  const errors: BookingValidationError[] = [];
  let payloadIdx = 0;

  visibleActive.forEach((draft, visibleIdx) => {
    if (isBookingDraftCompletelyEmpty(draft)) return;
    const idx = payloadIdx;
    payloadIdx += 1;
    const bookingNumber = visibleIdx + 1;
    const techId = draft.technicianId.trim();

    const report = (field: BookingFieldKey, message: string) => {
      errors.push({ clientKey: draft.clientKey, bookingIndex: idx, bookingNumber, field, message });
    };
    if (!techId) {
      report('technician', `Please select a technician for Booking ${bookingNumber}.`);
    } else if (options.techniciansLoaded) {
      const prior = draft.bookingId ? options.originalBookingsById.get(draft.bookingId) : undefined;
      if (prior?.technicianId !== techId && !options.activeTechnicianIds.has(techId)) {
        report('technician', `The selected technician is no longer available for Booking ${bookingNumber}.`);
      }
    }
    function checkDate(field: 'startDate' | 'endDate', label: string, invalid?: boolean) {
      if (!invalid && isValidCalendarDate(draft[field])) return true;
      const adjective = invalid || draft[field].trim() ? 'valid ' : '';
      report(field, `Please enter a ${adjective}${label} date for Booking ${bookingNumber}.`);
      return false;
    }
    const fromOK = checkDate('startDate', 'From', draft.invalidStartText);
    const toOK = checkDate('endDate', 'To', draft.invalidEndText);
    if (fromOK && toOK && draft.endDate < draft.startDate) {
      report('endDate', `The To date cannot be earlier than the From date for Booking ${bookingNumber}.`);
    }
  });

  return errors;
}

export function buildBookingsSavePayload(drafts: BookingDraft[]): BookingSaveItem[] {
  const payload: BookingSaveItem[] = [];

  for (const draft of drafts) {
    if (draft.pendingCancel && draft.bookingId) {
      payload.push({
        bookingId: draft.bookingId,
        bookingRevision: draft.bookingRevision,
        action: 'cancel',
      });
      continue;
    }
    if (isBookingDraftCompletelyEmpty(draft)) continue;
    payload.push({
      bookingId: draft.bookingId,
      bookingRevision: draft.bookingRevision,
      technicianId: draft.technicianId.trim(),
      startDate: normalizeBookingDateValue(draft.startDate),
      endDate: normalizeBookingDateValue(draft.endDate),
      startTime: draft.startTime,
      endTime: draft.endTime,
      location: draft.location,
      notes: draft.notes,
    });
  }

  return payload;
}
