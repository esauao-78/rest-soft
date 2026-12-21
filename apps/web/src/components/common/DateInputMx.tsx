'use client';

import { useRef } from 'react';
import { Calendar } from 'lucide-react';

interface DateInputMxProps {
  value: string; // YYYY-MM-DD
  onChange: (isoDate: string) => void;
  required?: boolean;
  disabled?: boolean;
  title?: string;
  className?: string;
}

/** Convierte ISO "2026-12-20" a formato México "20/12/2026" */
export function formatDateMx(iso: string | null | undefined): string {
  if (!iso) return '';
  const m = String(iso).slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return String(iso);
  return `${m[3]}/${m[2]}/${m[1]}`;
}

/** Convierte "20/12/2026" a ISO "2026-12-20" si es válida */
function parseMxToIso(text: string): string | null {
  const m = text.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return null;
  const dd = Number.parseInt(m[1]!, 10);
  const mm = Number.parseInt(m[2]!, 10);
  const yyyy = Number.parseInt(m[3]!, 10);
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31) return null;
  return `${String(yyyy).padStart(4, '0')}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
}

export function DateInputMx({
  value,
  onChange,
  required,
  disabled,
  title,
  className = '',
}: DateInputMxProps) {
  const hiddenPickerRef = useRef<HTMLInputElement | null>(null);
  const displayValue = formatDateMx(value);

  return (
    <div
      className={`relative flex items-center rounded-lg border border-[#DFE5E8] bg-white ${className}`}
      title={title}
    >
      <input
        type="text"
        inputMode="numeric"
        required={required}
        disabled={disabled}
        placeholder="DD/MM/AAAA"
        defaultValue={displayValue}
        key={value}
        onBlur={(e) => {
          const parsed = parseMxToIso(e.target.value);
          if (parsed) {
            onChange(parsed);
          } else if (!e.target.value.trim()) {
            onChange('');
          } else {
            e.target.value = formatDateMx(value);
          }
        }}
        className="h-9 w-full rounded-lg bg-transparent px-2.5 pr-8 font-mono text-xs text-[#162A32] outline-none"
      />
      <button
        type="button"
        disabled={disabled}
        aria-label="Abrir calendario"
        onClick={() => {
          const el = hiddenPickerRef.current;
          if (!el) return;
          if (typeof el.showPicker === 'function') {
            try {
              el.showPicker();
            } catch {
              el.focus();
            }
          } else {
            el.focus();
          }
        }}
        className="absolute right-2 flex h-6 w-6 items-center justify-center rounded text-[#48606A] hover:bg-[#F6F7F9]"
      >
        <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
      <input
        ref={hiddenPickerRef}
        type="date"
        tabIndex={-1}
        value={value}
        onChange={(e) => {
          if (e.target.value) onChange(e.target.value);
        }}
        className="pointer-events-none absolute inset-0 h-0 w-0 opacity-0"
      />
    </div>
  );
}
