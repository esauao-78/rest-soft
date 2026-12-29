'use client';

import { useState, type ReactNode } from 'react';
import { DateInputMx } from '@/components/common/DateInputMx';
import { Field, FormDialog, INPUT } from '@/components/suite/kit';

/** Confirma un envío: ahora, o el día y la hora que se elija */
export function SendDialog({
  title,
  note,
  today,
  onSend,
  onClose,
  children,
}: {
  title: string;
  /** Aviso cuando sale de inmediato */
  note: string;
  today: string;
  onSend: (scheduledFor: string | null) => Promise<void>;
  onClose: () => void;
  children?: ReactNode;
}) {
  const [later, setLater] = useState(false);
  const [date, setDate] = useState(today);
  const [time, setTime] = useState('10:00');
  return (
    <FormDialog
      title={title}
      submitLabel={later ? 'Programar envío' : 'Enviar ahora'}
      onSubmit={() => onSend(later ? `${date}T${time}` : null)}
      onClose={onClose}
    >
      {children}
      <fieldset className="space-y-1">
        <legend className="text-sm font-semibold">Cuándo</legend>
        {(
          [
            [false, 'Ahora'],
            [true, 'Otro día u hora'],
          ] as const
        ).map(([value, label]) => (
          <label key={label} className="flex min-h-[44px] items-center gap-2 text-sm">
            <input
              type="radio"
              name="cuando"
              checked={later === value}
              onChange={() => setLater(value)}
              className="h-5 w-5 accent-[#103D40]"
            />
            {label}
          </label>
        ))}
      </fieldset>
      {later ? (
        <div className="grid grid-cols-[1fr_130px] gap-3">
          <div className="text-sm font-semibold">
            Día
            <DateInputMx title="Día del envío" value={date} onChange={setDate} className="mt-1 min-h-[44px]" />
          </div>
          <Field label="Hora">
            <input
              type="time"
              required
              value={time}
              onChange={(e) => setTime(e.target.value)}
              className={INPUT}
            />
          </Field>
        </div>
      ) : (
        <p className="text-sm text-[#48606A]">{note}</p>
      )}
    </FormDialog>
  );
}
