'use client';

import { useState } from 'react';
import {
  STORE_DAY_LABELS,
  TASK_REPEAT_LABELS,
  type SaveTaskInput,
  type TaskRecord,
  type TaskRepeat,
  type TasksResponse,
} from '@mesa-norte/contracts';
import { DateField, Field, FormDialog, INPUT, Toggle } from '@/components/suite/kit';
import { suiteApi } from '@/lib/suite-api';

/** Lunes primero, como se lee la semana en México */
const WEEK = [1, 2, 3, 4, 5, 6, 0];

export function TaskDialog({
  branchId,
  task,
  customer,
  people,
  today,
  onClose,
  onSaved,
}: {
  branchId: string;
  task?: TaskRecord;
  /** Cliente del que trata una tarea nueva */
  customer?: { id: string; name: string };
  people: TasksResponse['people'];
  today: string;
  onClose: () => void;
  onSaved: (message: string) => Promise<unknown>;
}) {
  const [form, setForm] = useState<Required<SaveTaskInput>>({
    title: task?.title ?? '',
    notes: task?.notes ?? '',
    urgent: task?.urgent ?? false,
    dueDate: task?.dueDate ?? today,
    dueTime: task?.dueTime ?? '',
    assigneeId: task?.assigneeId ?? '',
    repeat: task?.repeat ?? 'nunca',
    weekdays: task?.weekdays ?? [],
    customerId: task?.customerId ?? customer?.id ?? null,
    notifyOwner: task?.notifyOwner ?? false,
  });
  const set = (change: SaveTaskInput) => setForm((prev) => ({ ...prev, ...change }));
  const customerName = task?.customerName || customer?.name;

  return (
    <FormDialog
      title={task ? 'Cambiar tarea' : 'Nueva tarea'}
      submitLabel="Guardar tarea"
      onSubmit={async () => {
        if (form.title.trim().length < 3) throw new Error('Escribe qué hay que hacer.');
        await suiteApi.saveTask(branchId, task?.id ?? null, form);
        await onSaved(task ? 'Tarea actualizada.' : 'Tarea creada.');
      }}
      onClose={onClose}
    >
      <Field label="Qué hay que hacer">
        <input
          type="text"
          required
          maxLength={120}
          value={form.title}
          onChange={(e) => set({ title: e.target.value })}
          placeholder="Ej. Revisar refrigeradores"
          className={INPUT}
        />
      </Field>
      {customerName && <p className="text-sm">Cliente: {customerName}</p>}
      <Field label="Detalles (opcional)">
        <textarea
          rows={3}
          maxLength={1000}
          value={form.notes}
          onChange={(e) => set({ notes: e.target.value })}
          className={`${INPUT} h-auto py-2`}
        />
      </Field>
      <Field label="Responsable">
        <select
          value={form.assigneeId}
          onChange={(e) => set({ assigneeId: e.target.value })}
          className={INPUT}
        >
          <option value="">Cualquiera del equipo</option>
          {people.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <DateField label="Para el día" value={form.dueDate} onChange={(dueDate) => set({ dueDate })} />
        <Field label="Hora (opcional)">
          <input
            type="time"
            value={form.dueTime}
            onChange={(e) => set({ dueTime: e.target.value })}
            className={INPUT}
          />
        </Field>
      </div>
      <Field label="Se repite">
        <select
          value={form.repeat}
          onChange={(e) => set({ repeat: e.target.value as TaskRepeat })}
          className={INPUT}
        >
          {Object.entries(TASK_REPEAT_LABELS).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
      </Field>
      {form.repeat === 'diaria' && (
        <fieldset>
          <legend className="text-sm font-semibold">Solo estos días (ninguno = todos)</legend>
          <div className="mt-1 grid grid-cols-2 sm:grid-cols-4">
            {WEEK.map((day) => (
              <Toggle
                key={day}
                label={STORE_DAY_LABELS[day]!}
                checked={form.weekdays.includes(day)}
                onChange={(on) =>
                  set({
                    weekdays: on ? [...form.weekdays, day] : form.weekdays.filter((d) => d !== day),
                  })
                }
              />
            ))}
          </div>
        </fieldset>
      )}
      <Toggle label="Es urgente" checked={form.urgent} onChange={(urgent) => set({ urgent })} />
      <div>
        <Toggle
          label="Avisar por WhatsApp al propietario si se vence"
          checked={form.notifyOwner}
          onChange={(notifyOwner) => set({ notifyOwner })}
        />
        {form.notifyOwner && (
          <p className="text-xs text-[#48606A]">
            Llega al número registrado en WhatsApp e IA, en el asistente del propietario.
          </p>
        )}
      </div>
    </FormDialog>
  );
}
