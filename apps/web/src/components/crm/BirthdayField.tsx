'use client';

import { useState } from 'react';
import { MONTHS } from '@/lib/coupons';
import { INPUT } from '@/components/suite/kit';

/** Día y mes de cumpleaños; `value` es MM-DD o vacío. No pide el año. */
export function BirthdayField({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  const [parts, setParts] = useState({ month: '', day: '' });
  const [savedMonth = '', savedDay = ''] = value ? value.split('-') : [];
  const month = savedMonth || parts.month;
  const day = savedDay || parts.day;
  const set = (next: { month: string; day: string }) => {
    setParts(next);
    onChange(next.month && next.day ? `${next.month}-${next.day}` : '');
  };
  // 2024 es bisiesto: el 29 de febrero es válido
  const days = new Date(2024, Number(month) || 1, 0).getDate();
  return (
    <fieldset>
      <legend className="mb-1 text-sm font-semibold text-[#162A32]">Cumpleaños (opcional)</legend>
      <div className="grid grid-cols-2 gap-2">
        <select
          aria-label="Día de cumpleaños"
          value={day}
          onChange={(e) => set({ month, day: e.target.value })}
          className={INPUT}
        >
          <option value="">Día</option>
          {Array.from({ length: days }, (_, i) => String(i + 1).padStart(2, '0')).map((d) => (
            <option key={d} value={d}>
              {Number(d)}
            </option>
          ))}
        </select>
        <select
          aria-label="Mes de cumpleaños"
          value={month}
          onChange={(e) => {
            const limit = new Date(2024, Number(e.target.value) || 1, 0).getDate();
            set({ month: e.target.value, day: Number(day) > limit ? '' : day });
          }}
          className={INPUT}
        >
          <option value="">Mes</option>
          {MONTHS.map((name, i) => (
            <option key={name} value={String(i + 1).padStart(2, '0')}>
              {name}
            </option>
          ))}
        </select>
      </div>
    </fieldset>
  );
}
