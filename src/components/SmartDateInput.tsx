import React, { useState, useRef, useEffect } from 'react';

interface SmartDateInputProps {
  value: string;
  onChange: (e: { target: { value: string; name?: string } }) => void;
  className?: string;
  wrapperClassName?: string;
  style?: React.CSSProperties;
  placeholder?: string;
  disabled?: boolean;
  name?: string;
  id?: string;
  required?: boolean;
  min?: string;
  max?: string;
  ariaInvalid?: boolean;
  ariaLabel?: string;
  inputRef?: React.Ref<HTMLInputElement>;
  onInvalidChange?: (invalid: boolean) => void;
  [key: string]: unknown;
}

function isRealCalendarDate(year: number, month: number, day: number): boolean {
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return false;
  const check = new Date(Date.UTC(year, month - 1, day));
  return (
    check.getUTCFullYear() === year &&
    check.getUTCMonth() === month - 1 &&
    check.getUTCDate() === day
  );
}

function formatYmd(year: number, month: number, day: number): { display: string; iso: string } {
  const y = String(year).padStart(4, '0');
  const m = String(month).padStart(2, '0');
  const d = String(day).padStart(2, '0');
  return { display: `${y}/${m}/${d}`, iso: `${y}-${m}-${d}` };
}

/**
 * Parses complete 4-digit-year dates immediately while typing (strict 2-digit month & day
 * so typing "2026/12/28" does not prematurely emit "2026-12-02" on the 9th character):
 * - yyyy/mm/dd or yyyy-mm-dd
 * - dd/mm/yyyy or dd-mm-yyyy (South African convention)
 */
function parseCompleteDate(input: string): { display: string; iso: string } | null {
  const s = input.trim();
  if (!s) return null;

  const ymd = s.match(/^(\d{4})[/-](\d{2})[/-](\d{2})$/);
  if (ymd) {
    const year = Number(ymd[1]);
    const month = Number(ymd[2]);
    const day = Number(ymd[3]);
    if (isRealCalendarDate(year, month, day)) {
      return formatYmd(year, month, day);
    }
    return null;
  }

  const dmy = s.match(/^(\d{2})[/-](\d{2})[/-](\d{4})$/);
  if (dmy) {
    const day = Number(dmy[1]);
    const month = Number(dmy[2]);
    const year = Number(dmy[3]);
    if (isRealCalendarDate(year, month, day)) {
      return formatYmd(year, month, day);
    }
    return null;
  }

  return null;
}

/**
 * Parses both complete dates (including 1-digit month/day) and shorthand entries (on blur / Enter):
 * - d / dd -> current month & year
 * - dd/mm or dd-mm -> current year
 * - yyyy/m/d, yyyy-m-d, d/m/yyyy, d-m-yyyy
 */
export function parseSmartDateInput(input: string): { display: string; iso: string } | null {
  const s = input.trim();
  if (!s) return null;

  const complete = parseCompleteDate(s);
  if (complete) return complete;

  const ymdFlex = s.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/);
  if (ymdFlex) {
    const year = Number(ymdFlex[1]);
    const month = Number(ymdFlex[2]);
    const day = Number(ymdFlex[3]);
    if (isRealCalendarDate(year, month, day)) return formatYmd(year, month, day);
    return null;
  }

  const dmyFlex = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (dmyFlex) {
    const day = Number(dmyFlex[1]);
    const month = Number(dmyFlex[2]);
    const year = Number(dmyFlex[3]);
    if (isRealCalendarDate(year, month, day)) return formatYmd(year, month, day);
    return null;
  }

  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth() + 1;

  if (/^\d{1,2}$/.test(s)) {
    const day = Number(s);
    if (isRealCalendarDate(year, month, day)) {
      return formatYmd(year, month, day);
    }
    return null;
  }

  const dm = s.match(/^(\d{1,2})[/-](\d{1,2})$/);
  if (dm) {
    const day = Number(dm[1]);
    const mo = Number(dm[2]);
    if (isRealCalendarDate(year, mo, day)) {
      return formatYmd(year, mo, day);
    }
    return null;
  }

  return null;
}

/**
 * Smart date input that supports quick-entry shortcuts like Sage Accounting:
 * - Type just a day (e.g. "16") + Tab → auto-fills current month/year → 2026/04/16
 * - Type day/month (e.g. "16/05") + Tab → auto-fills current year → 2026/05/16
 * - Type full date ("2026/05/16", "2026-05-16", "16/05/2026", "16-05-2026") → committed immediately
 *
 * Display format: yyyy/mm/dd
 * Value format: YYYY-MM-DD (standard HTML date input format)
 */
export function SmartDateInput({
  value,
  onChange,
  className,
  wrapperClassName,
  style,
  placeholder,
  disabled,
  name,
  id,
  min,
  max,
  ariaInvalid,
  ariaLabel,
  inputRef,
  onInvalidChange,
}: SmartDateInputProps) {
  const toDisplay = (val: string): string => {
    if (!val) return '';
    return val.split('T')[0].replace(/-/g, '/');
  };

  const [text, setText] = useState(toDisplay(value));
  const [isFocused, setIsFocused] = useState(false);
  const [hasInvalidText, setHasInvalidText] = useState(false);
  const datePickerRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isFocused && !hasInvalidText) {
      setText(toDisplay(value));
    }
  }, [value, isFocused, hasInvalidText]);

  const handleTextChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    setText(raw);
    if (hasInvalidText) setHasInvalidText(false);

    const trimmed = raw.trim();
    if (!trimmed) {
      onInvalidChange?.(false);
      if (value) {
        onChange({ target: { value: '', name } });
      }
      return;
    }

    // Commit complete, unambiguously valid dates immediately without waiting for blur.
    const complete = parseCompleteDate(trimmed);
    if (complete) {
      onInvalidChange?.(false);
      if (complete.iso !== (value ? value.split('T')[0] : '')) {
        onChange({ target: { value: complete.iso, name } });
      }
    }
  };

  const fireChange = (displayStr: string) => {
    const currentIso = value ? value.split('T')[0] : '';
    const trimmed = displayStr.trim();
    if (!trimmed) {
      setText('');
      setHasInvalidText(false);
      onInvalidChange?.(false);
      if (currentIso !== '') {
        onChange({ target: { value: '', name } });
      }
      return;
    }

    const parsed = parseSmartDateInput(trimmed);
    if (parsed) {
      setText(parsed.display);
      setHasInvalidText(false);
      onInvalidChange?.(false);
      if (parsed.iso !== currentIso) {
        onChange({ target: { value: parsed.iso, name } });
      }
      return;
    }

    if (onInvalidChange) {
      // Preserve visible invalid text so validation can report and highlight the exact field
      setHasInvalidText(true);
      if (currentIso !== '') {
        onChange({ target: { value: '', name } });
      }
      onInvalidChange(true);
    } else {
      // Preserve existing fallback behaviour for screens without explicit invalid-text handling
      setHasInvalidText(false);
      setText(toDisplay(value));
    }
  };

  const handleBlur = () => {
    setIsFocused(false);
    fireChange(text);
  };

  const handleFocus = () => {
    if (!hasInvalidText) {
      setText(toDisplay(value));
    }
    setIsFocused(true);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      fireChange(text);
    }
  };

  const handlePickerChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const v = e.target.value;
    setText(toDisplay(v));
    setHasInvalidText(false);
    onInvalidChange?.(false);
    onChange({ target: { value: v, name } });
  };

  const displayedValue = isFocused || hasInvalidText ? text : toDisplay(value);

  return (
    <div className={wrapperClassName || 'relative w-full'}>
      <input
        ref={inputRef}
        id={id}
        type="text"
        value={displayedValue}
        onChange={handleTextChange}
        onBlur={handleBlur}
        onFocus={handleFocus}
        onKeyDown={handleKeyDown}
        className={className}
        style={{ ...style, paddingRight: '2.5rem', ...(ariaInvalid || hasInvalidText ? { outline: '2px solid #dc2626' } : {}) }}
        placeholder={placeholder || 'yyyy/mm/dd'}
        disabled={disabled}
        name={name}
        aria-invalid={ariaInvalid || hasInvalidText || undefined}
        aria-label={ariaLabel}
      />
      {/* Calendar icon (visual only, clicks pass through to hidden date input) */}
      <svg
        className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth={2}
      >
        <path strokeLinecap="round" strokeLinejoin="round" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
      </svg>
      {/* Hidden native date picker - overlays the calendar icon area for click */}
      <input
        ref={datePickerRef}
        type="date"
        value={value ? value.split('T')[0] : ''}
        min={min}
        max={max}
        onChange={handlePickerChange}
        className="absolute right-0 top-0 h-full w-10 opacity-0 cursor-pointer"
        tabIndex={-1}
        disabled={disabled}
      />
    </div>
  );
}
