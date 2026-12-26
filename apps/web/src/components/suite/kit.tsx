'use client';

import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { DateInputMx } from '@/components/common/DateInputMx';
import {
  PERIOD_LABELS,
  downloadCsv,
  monthLabel,
  movePeriod,
  type CsvCell,
  type Period,
  type PeriodKind,
} from '@/lib/suite';

export const BUTTON = {
  primary:
    'inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[#BD400D] px-4 text-sm font-bold text-white hover:bg-[#9F350A] disabled:opacity-50',
  dark: 'inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[#103D40] px-4 text-sm font-bold text-white hover:bg-[#0B2D30] disabled:opacity-50',
  plain:
    'inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-[#C3CDD2] bg-white px-4 text-sm font-semibold text-[#162A32] hover:bg-[#F6F7F9] disabled:opacity-50',
  danger:
    'inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-[#F5B5B5] bg-white px-4 text-sm font-semibold text-[#9B1C1C] hover:bg-[#FFF2F2] disabled:opacity-50',
} as const;

export const INPUT =
  'h-11 w-full min-w-0 rounded-lg border border-[#C3CDD2] bg-white px-3 text-sm text-[#162A32] disabled:bg-[#F6F7F9]';

// ---------- Pantalla ----------

export function SuiteShell({
  title,
  label,
  actions,
  children,
}: {
  title: string;
  label: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="min-h-screen bg-[#F6F7F9] text-[#162A32]">
      <header className="flex flex-wrap items-center justify-between gap-2 bg-[#103D40] px-4 py-3 text-white">
        <div className="flex min-w-0 items-center gap-3">
          <Link
            href="/operacion/mesas"
            className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl bg-white/15 px-3 py-2 text-xs font-semibold hover:bg-white/25"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Mesas
          </Link>
          <div className="min-w-0">
            <h1 className="truncate text-base font-bold">{title}</h1>
            <p className="truncate text-xs text-white/80">{label}</p>
          </div>
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </header>
      <main className="mx-auto max-w-[1440px] space-y-4 p-4 sm:p-5">{children}</main>
    </div>
  );
}

export const HEADER_LINK =
  'inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-white/15 px-3 py-2 text-xs font-semibold text-white hover:bg-white/25';

export function Tabs<T extends string>({
  label,
  tabs,
  value,
  onChange,
  small = false,
}: {
  label: string;
  tabs: ReadonlyArray<readonly [T, string]>;
  value: T;
  onChange: (value: T) => void;
  small?: boolean;
}) {
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = list.current?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (el && list.current) list.current.scrollLeft = el.offsetLeft - 48;
  }, [value]);
  return (
    <div
      ref={list}
      role="tablist"
      aria-label={label}
      className={`relative flex overflow-x-auto [scrollbar-width:none] ${
        small ? 'gap-2' : 'gap-1 border-b border-[#DFE5E8]'
      }`}
    >
      {tabs.map(([key, text]) => (
        <button
          key={key}
          type="button"
          role="tab"
          aria-selected={value === key}
          onClick={() => onChange(key)}
          className={`min-h-[44px] shrink-0 whitespace-nowrap px-4 text-sm font-semibold ${
            small
              ? `rounded-lg border ${
                  value === key
                    ? 'border-[#103D40] bg-[#103D40] text-white'
                    : 'border-[#C3CDD2] bg-white text-[#162A32]'
                }`
              : `border-b-[3px] ${
                  value === key
                    ? 'border-[#BD400D] text-[#162A32]'
                    : 'border-transparent text-[#48606A] hover:text-[#162A32]'
                }`
          }`}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

export function Notice({
  kind,
  children,
  onClose,
}: {
  kind: 'error' | 'ok' | 'warn';
  children: ReactNode;
  onClose?: () => void;
}) {
  const Icon = kind === 'ok' ? CheckCircle2 : AlertCircle;
  return (
    <div
      role={kind === 'error' ? 'alert' : 'status'}
      className={`flex items-start gap-2 rounded-xl border p-3.5 text-sm ${
        {
          error: 'border-[#F5B5B5] bg-[#FFF2F2] text-[#9B1C1C]',
          ok: 'border-[#9AD8BC] bg-[#E8F7F0] text-[#0B6640]',
          warn: 'border-[#F5C26B] bg-[#FFFBEB] text-[#8C4300]',
        }[kind]
      }`}
    >
      <Icon className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
      <div className="min-w-0 flex-1">{children}</div>
      {onClose && (
        <button type="button" onClick={onClose} aria-label="Cerrar aviso" className="-m-2 p-2">
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

export function Badge({
  tone,
  children,
}: {
  tone: 'ok' | 'warn' | 'error' | 'info' | 'muted';
  children: ReactNode;
}) {
  return (
    <span
      className={`inline-block whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${
        {
          ok: 'bg-[#E8F7F0] text-[#0B6640]',
          warn: 'bg-[#FFF3D6] text-[#8C4300]',
          error: 'bg-[#FFF2F2] text-[#9B1C1C]',
          info: 'bg-[#EAF2FF] text-[#134B9A]',
          muted: 'bg-[#EDF1F3] text-[#48606A]',
        }[tone]
      }`}
    >
      {children}
    </span>
  );
}

// ---------- Filtros ----------

/** Filtros en una fila; en teléfono se abren con un botón */
export function Toolbar({
  children,
  onClear,
  actions,
  search,
}: {
  children?: ReactNode;
  onClear?: () => void;
  actions?: ReactNode;
  search?: { value: string; onChange: (value: string) => void; placeholder: string };
}) {
  const [open, setOpen] = useState(false);
  return (
    <div
      className={
        search
          ? 'space-y-3'
          : 'flex flex-col gap-3 sm:flex-row-reverse sm:flex-wrap sm:items-end sm:justify-between'
      }
    >
      {(actions || search || children) && (
        <div className={`flex flex-wrap items-center gap-2 ${actions || search ? '' : 'sm:hidden'}`}>
          {search && (
            <input
              type="search"
              aria-label={search.placeholder}
              placeholder={search.placeholder}
              value={search.value}
              onChange={(e) => search.onChange(e.target.value)}
              className={`${INPUT} sm:max-w-xs`}
            />
          )}
          {children && (
            <button
              type="button"
              aria-expanded={open}
              onClick={() => setOpen(!open)}
              className={`${BUTTON.plain} sm:hidden`}
            >
              <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
              Filtros
            </button>
          )}
          <div className="ml-auto flex flex-wrap items-center gap-2">{actions}</div>
        </div>
      )}
      {children && (
        <div
          className={`${open ? 'grid' : 'hidden'} grid-cols-2 items-end gap-2 sm:flex sm:flex-wrap`}
        >
          {children}
          {onClear && (
            <button
              type="button"
              onClick={onClear}
              className="min-h-[44px] px-3 text-sm font-semibold text-[#134B9A] underline"
            >
              Limpiar
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export function FilterSelect({
  label,
  value,
  onChange,
  options,
  all = 'Todos',
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: ReadonlyArray<readonly [value: string, label: string]>;
  /** Texto de la opción sin filtro; null si siempre hay algo elegido */
  all?: string | null;
}) {
  return (
    <label className="block min-w-0 text-xs font-semibold text-[#48606A] sm:w-40">
      {label}
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={`${INPUT} mt-1 px-2 font-normal ${value && all !== null ? 'border-[#103D40] ring-1 ring-[#103D40]' : ''}`}
      >
        {all !== null && <option value="">{all}</option>}
        {options.map(([key, text]) => (
          <option key={key} value={key}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );
}

const DATE_BOX = '[&_input[type=text]]:h-[42px] [&_input[type=text]]:font-sans [&_input[type=text]]:text-sm !border-[#C3CDD2]';

export function PeriodFilter({
  value,
  onChange,
  kinds = ['dia', 'semana', 'mes', 'anio', 'rango'],
}: {
  value: Period;
  onChange: (period: Period) => void;
  kinds?: readonly PeriodKind[];
}) {
  const arrow =
    'flex h-11 w-9 shrink-0 items-center justify-center border border-[#C3CDD2] bg-white text-[#48606A] hover:bg-[#F6F7F9]';
  return (
    <>
      <FilterSelect
        label="Período"
        all={null}
        value={value.kind}
        onChange={(kind) => onChange({ ...value, kind: kind as PeriodKind })}
        options={kinds.map((k) => [k, PERIOD_LABELS[k]] as const)}
      />
      {value.kind === 'rango' ? (
        <>
          <FilterDate label="Desde" value={value.from} onChange={(from) => onChange({ ...value, from })} />
          <FilterDate label="Hasta" value={value.to} onChange={(to) => onChange({ ...value, to })} />
        </>
      ) : (
        <div className="col-span-2 text-xs font-semibold text-[#48606A] sm:w-60">
          Fecha
          <div className="mt-1 flex">
            <button
              type="button"
              aria-label="Periodo anterior"
              onClick={() => onChange(movePeriod(value, -1))}
              className={`${arrow} rounded-l-lg`}
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </button>
            {value.kind === 'mes' ? (
              <input
                type="month"
                aria-label={`Mes: ${monthLabel(value.date.slice(0, 7))}`}
                value={value.date.slice(0, 7)}
                onChange={(e) => e.target.value && onChange({ ...value, date: `${e.target.value}-01` })}
                className={`${INPUT} rounded-none border-x-0 font-normal`}
              />
            ) : value.kind === 'anio' ? (
              <span className="flex h-11 flex-1 items-center justify-center border-y border-[#C3CDD2] bg-white text-sm text-[#162A32]">
                {value.date.slice(0, 4)}
              </span>
            ) : (
              <DateInputMx
                value={value.date}
                onChange={(date) => date && onChange({ ...value, date })}
                title={value.kind === 'semana' ? 'Semana de esta fecha' : 'Día'}
                className={`${DATE_BOX} flex-1 !rounded-none !border-x-0`}
              />
            )}
            <button
              type="button"
              aria-label="Periodo siguiente"
              onClick={() => onChange(movePeriod(value, 1))}
              className={`${arrow} rounded-r-lg`}
            >
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}
    </>
  );
}

export function FilterDate({
  label,
  value,
  onChange,
  optional = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  optional?: boolean;
}) {
  return (
    <div className="min-w-0 text-xs font-semibold text-[#48606A] sm:w-40">
      {label}
      <DateInputMx
        value={value}
        title={label}
        onChange={(date) => (date || optional) && onChange(date)}
        className={`${DATE_BOX} mt-1`}
      />
    </div>
  );
}

export function Toggle({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="flex min-h-[44px] cursor-pointer items-center gap-2 text-sm font-semibold text-[#162A32]">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="h-5 w-5 accent-[#103D40]"
      />
      {label}
    </label>
  );
}

// ---------- Cifras y tabla ----------

export function Kpis({
  items,
}: {
  items: Array<{ label: string; value: string; hint?: string; tone?: 'error' | 'ok' }>;
}) {
  return (
    <dl className="grid grid-cols-2 gap-2 lg:auto-cols-fr lg:grid-flow-col lg:grid-cols-none">
      {items.map((item) => (
        <div key={item.label} className="min-w-0 rounded-xl border border-[#DFE5E8] bg-white px-4 py-3">
          <dt className="text-xs font-semibold text-[#48606A]">{item.label}</dt>
          <dd
            className={`mt-0.5 break-words text-lg font-bold sm:text-xl ${
              item.tone === 'error' ? 'text-[#9B1C1C]' : item.tone === 'ok' ? 'text-[#0B6640]' : ''
            }`}
          >
            {item.value}
          </dd>
          {item.hint && <dd className="text-xs text-[#48606A]">{item.hint}</dd>}
        </div>
      ))}
    </dl>
  );
}

export interface Column<T> {
  label: string;
  /** Dato que se exporta y, si no hay `render`, el que se ve */
  value: (row: T) => CsvCell;
  render?: (row: T) => ReactNode;
  right?: boolean;
  /** No cabe en teléfono: se ve en el detalle */
  wide?: boolean;
}

const PAGE = 100;

export function DataTable<T>({
  rows,
  columns,
  rowKey,
  rowLabel,
  selected,
  onSelect,
  empty,
  loading = false,
}: {
  rows: readonly T[];
  columns: ReadonlyArray<Column<T>>;
  rowKey: (row: T) => string;
  /** Nombre del renglón para lectores de pantalla */
  rowLabel?: (row: T) => string;
  selected?: string | null;
  onSelect?: (key: string) => void;
  empty: ReactNode;
  loading?: boolean;
}) {
  const [limit, setLimit] = useState(PAGE);
  if (rows.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-[#C3CDD2] bg-white p-10 text-center text-sm text-[#48606A]">
        {loading ? 'Cargando…' : empty}
      </div>
    );
  }
  const show = (c: Column<T>) => (c.wide ? 'hidden md:table-cell' : '');
  return (
    <div
      className={`overflow-x-auto rounded-xl border border-[#DFE5E8] bg-white ${loading ? 'opacity-60' : ''}`}
    >
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="border-b border-[#DFE5E8] text-xs text-[#48606A]">
            {columns.map((c) => (
              <th
                key={c.label}
                scope="col"
                className={`whitespace-nowrap px-3 py-2.5 font-semibold ${c.right ? 'text-right' : 'text-left'} ${show(c)}`}
              >
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.slice(0, limit).map((row) => {
            const key = rowKey(row);
            return (
              <tr
                key={key}
                onClick={onSelect && (() => onSelect(key))}
                className={`border-b border-[#EDF1F3] last:border-0 ${
                  selected === key ? 'bg-[#E9F1F1]' : onSelect ? 'hover:bg-[#F6F7F9]' : ''
                } ${onSelect ? 'cursor-pointer' : ''}`}
              >
                {columns.map((c, index) => {
                  const content = c.render ? c.render(row) : c.value(row);
                  return (
                    <td
                      key={c.label}
                      className={`px-3 py-3 ${c.right ? 'whitespace-nowrap text-right tabular-nums' : ''} ${show(c)}`}
                    >
                      {index === 0 && onSelect ? (
                        <button
                          type="button"
                          aria-label={rowLabel && `Ver ${rowLabel(row)}`}
                          aria-pressed={selected === key}
                          className="text-left font-semibold"
                        >
                          {content}
                        </button>
                      ) : (
                        content
                      )}
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
      {rows.length > limit && (
        <button
          type="button"
          onClick={() => setLimit(limit + PAGE)}
          className="min-h-[44px] w-full border-t border-[#DFE5E8] text-sm font-semibold text-[#134B9A]"
        >
          Ver más ({rows.length - limit})
        </button>
      )}
    </div>
  );
}

export function ExportButton<T>({
  name,
  rows,
  columns,
}: {
  name: string;
  rows: readonly T[];
  columns: ReadonlyArray<Column<T>>;
}) {
  return (
    <button
      type="button"
      disabled={rows.length === 0}
      onClick={() =>
        downloadCsv(
          name,
          columns.map((c) => c.label),
          rows.map((row) => columns.map((c) => c.value(row))),
        )
      }
      className={BUTTON.plain}
    >
      <Download className="h-4 w-4" aria-hidden="true" />
      Exportar
    </button>
  );
}

/** Lista a la izquierda y detalle a la derecha; en pantallas chicas el detalle la cubre */
export function MasterDetail({
  children,
  detail,
  title,
  hint,
  onClose,
}: {
  children: ReactNode;
  detail: ReactNode | null;
  title: string;
  /** Texto cuando no hay nada elegido */
  hint: string;
  onClose: () => void;
}) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const isOpen = Boolean(detail);
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('dialog[open]')) closeRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen]);
  return (
    <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
      <div className="min-w-0 space-y-4">{children}</div>
      <aside
        aria-label={title}
        className={
          detail
            ? 'fixed inset-0 z-30 overflow-y-auto bg-white p-4 xl:sticky xl:inset-auto xl:top-4 xl:z-0 xl:max-h-[calc(100vh-2rem)] xl:rounded-xl xl:border xl:border-[#DFE5E8]'
            : 'hidden rounded-xl border border-dashed border-[#C3CDD2] p-10 text-center text-sm text-[#48606A] xl:block'
        }
      >
        {detail ? (
          <>
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 className="text-base font-bold">{title}</h2>
              <button
                type="button"
                onClick={onClose}
                aria-label="Cerrar detalle"
                className="-mr-2 flex h-11 w-11 items-center justify-center rounded-lg hover:bg-[#F6F7F9]"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
            <div className="space-y-4">{detail}</div>
          </>
        ) : (
          hint
        )}
      </aside>
    </div>
  );
}

export function Facts({
  rows,
}: {
  rows: Array<readonly [label: string, value: ReactNode] | null | false>;
}) {
  return (
    <dl className="divide-y divide-[#EDF1F3] text-sm">
      {rows
        .filter((row) => row !== null && row !== false)
        .map(([label, value]) => (
          <div key={label} className="flex justify-between gap-4 py-2">
            <dt className="max-w-[60%] shrink-0 text-[#48606A]">{label}</dt>
            <dd className="min-w-0 break-words text-right font-semibold tabular-nums">{value}</dd>
          </div>
        ))}
    </dl>
  );
}

// ---------- Formularios ----------

export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <label className="block min-w-0 text-sm font-semibold text-[#162A32]">
      {label}
      <span className="mt-1 block font-normal">{children}</span>
      {hint && <span className="mt-1 block text-xs font-normal text-[#48606A]">{hint}</span>}
    </label>
  );
}

export function DateField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="min-w-0 text-sm font-semibold text-[#162A32]">
      {label}
      <DateInputMx
        required
        value={value}
        title={label}
        onChange={(date) => date && onChange(date)}
        className={`${DATE_BOX} mt-1 font-normal`}
      />
    </div>
  );
}

export function MoneyInput({
  value,
  onChange,
  required = true,
  label,
}: {
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
  label?: string;
}) {
  return (
    <span className="relative block">
      <span aria-hidden="true" className="absolute left-3 top-1/2 -translate-y-1/2 text-[#48606A]">
        $
      </span>
      <input
        type="text"
        inputMode="decimal"
        required={required}
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="0.00"
        className={`${INPUT} pl-7 tabular-nums`}
      />
    </span>
  );
}

/** Formulario en ventana: muestra el error del servidor y no se cierra hasta que se guarda */
export function FormDialog({
  title,
  submitLabel,
  onSubmit,
  onClose,
  children,
  danger = false,
  dismissLabel = 'Cancelar',
}: {
  title: string;
  submitLabel: string;
  onSubmit: () => Promise<unknown>;
  onClose: () => void;
  children: ReactNode;
  danger?: boolean;
  dismissLabel?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (ref.current && !ref.current.open) ref.current.showModal();
  }, []);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await onSubmit();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar. Intenta de nuevo.');
      setBusy(false);
    }
  };
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onClose();
      }}
      className="m-auto max-h-[92dvh] w-[calc(100%-1.5rem)] max-w-lg rounded-2xl bg-white p-0 text-[#162A32] backdrop:bg-black/50"
    >
      <form onSubmit={(e) => void submit(e)} className="flex max-h-[92dvh] flex-col">
        <div className="flex items-center justify-between gap-2 border-b border-[#DFE5E8] px-5 py-3">
          <h2 id={titleId} className="text-base font-bold">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="-mr-2 flex h-11 w-11 items-center justify-center rounded-lg hover:bg-[#F6F7F9]"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">{children}</div>
        <div className="space-y-3 border-t border-[#DFE5E8] px-5 py-3">
          {error && <Notice kind="error">{error}</Notice>}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onClose} disabled={busy} className={BUTTON.plain}>
              {dismissLabel}
            </button>
            <button type="submit" disabled={busy} className={danger ? BUTTON.danger : BUTTON.primary}>
              {busy ? 'Guardando…' : submitLabel}
            </button>
          </div>
        </div>
      </form>
    </dialog>
  );
}

/** Importe obligatorio de un formulario */
export function requireMoney(cents: number | null, label: string, allowZero = false): number {
  if (cents === null || cents < 0 || (cents === 0 && !allowZero)) {
    throw new Error(`Escribe ${label}.`);
  }
  return cents;
}
