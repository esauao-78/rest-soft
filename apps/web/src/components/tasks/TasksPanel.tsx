'use client';

import { useState } from 'react';
import { Check, Pencil, Plus, RotateCcw, Trash2 } from 'lucide-react';
import {
  isTaskOverdue,
  STORE_DAY_LABELS,
  TASK_REPEAT_LABELS,
  type TaskRecord,
} from '@mesa-norte/contracts';
import { TaskDialog } from '@/components/tasks/TaskDialog';
import {
  Badge,
  BUTTON,
  FilterSelect,
  FormDialog,
  Notice,
  Tabs,
  Toolbar,
} from '@/components/suite/kit';
import { useResource } from '@/components/suite/hooks';
import { dayLabel, matchesText } from '@/lib/suite';
import { suiteApi } from '@/lib/suite-api';

type View = 'hoy' | 'proximas' | 'terminadas';

const repeatText = (task: TaskRecord) =>
  task.weekdays.length > 0
    ? [...task.weekdays]
        .sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7))
        .map((d) => STORE_DAY_LABELS[d]!.slice(0, 3))
        .join(', ')
    : TASK_REPEAT_LABELS[task.repeat];

export function TasksPanel({ branchId }: { branchId: string }) {
  const { data, loading, error, reload } = useResource(branchId, () => suiteApi.tasks(branchId));
  const [view, setView] = useState<View>('hoy');
  const [query, setQuery] = useState('');
  const [person, setPerson] = useState('');
  const [editing, setEditing] = useState<TaskRecord | 'nueva' | null>(null);
  const [removing, setRemoving] = useState<TaskRecord | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  if (!data) {
    return error ? (
      <Notice kind="error">{error}</Notice>
    ) : (
      <p className="p-8 text-center text-sm text-[#48606A]">Cargando tareas…</p>
    );
  }
  const { today, time, canManage, people } = data;
  const tasks = data.tasks.filter(
    (t) =>
      (!person || (person === 'nadie' ? !t.assigneeId : t.assigneeId === person)) &&
      matchesText(query, t.title, t.notes, t.assigneeName, t.customerName),
  );
  const groups: Record<View, TaskRecord[]> = {
    hoy: tasks.filter((t) => t.status === 'pendiente' && t.dueDate <= today),
    proximas: tasks.filter((t) => t.status === 'pendiente' && t.dueDate > today),
    terminadas: tasks
      .filter((t) => t.status !== 'pendiente')
      .sort((a, b) => (b.completedAt ?? '').localeCompare(a.completedAt ?? '')),
  };

  const change = async (task: TaskRecord, status: 'hecha' | 'pendiente') => {
    setBusy(true);
    setMessage(null);
    try {
      await suiteApi.setTaskStatus(branchId, task.id, status);
      await reload();
      setMessage({
        kind: 'ok',
        text: status === 'hecha' ? `«${task.title}» quedó hecha.` : `«${task.title}» se abrió de nuevo.`,
      });
    } catch (err) {
      setMessage({ kind: 'error', text: err instanceof Error ? err.message : 'No se pudo guardar.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      {error && <Notice kind="error">{error}</Notice>}
      {message && (
        <Notice kind={message.kind} onClose={() => setMessage(null)}>
          {message.text}
        </Notice>
      )}
      <Toolbar
        search={{ value: query, onChange: setQuery, placeholder: 'Buscar tarea, persona o cliente' }}
        onClear={person ? () => setPerson('') : undefined}
        actions={
          canManage && (
            <button type="button" onClick={() => setEditing('nueva')} className={BUTTON.primary}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              Nueva tarea
            </button>
          )
        }
      >
        {canManage && (
          <FilterSelect
            label="Responsable"
            value={person}
            onChange={setPerson}
            options={[['nadie', 'Sin responsable'], ...people.map((p) => [p.id, p.name] as const)]}
          />
        )}
      </Toolbar>
      <Tabs
        label="Tareas"
        value={view}
        onChange={setView}
        tabs={[
          ['hoy', `Para hoy (${groups.hoy.length})`],
          ['proximas', `Próximas (${groups.proximas.length})`],
          ['terminadas', 'Terminadas'],
        ]}
      />
      {groups[view].length === 0 ? (
        <p className="rounded-xl border border-dashed border-[#C3CDD2] bg-white p-10 text-center text-sm text-[#48606A]">
          {loading
            ? 'Cargando…'
            : view === 'hoy'
              ? 'No hay tareas pendientes para hoy.'
              : view === 'proximas'
                ? 'No hay tareas para los próximos días.'
                : 'Aquí verás las tareas terminadas de los últimos dos meses.'}
        </p>
      ) : (
        <ul className="divide-y divide-[#EDF1F3] rounded-xl border border-[#DFE5E8] bg-white">
          {groups[view].map((task) => {
            const late = isTaskOverdue(task, today, time);
            const open = task.status === 'pendiente';
            return (
              <li key={task.id} className="flex flex-wrap items-start gap-3 p-4">
                {open && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void change(task, 'hecha')}
                    aria-label={`Marcar como hecha: ${task.title}`}
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border-2 border-[#103D40] text-[#103D40] hover:bg-[#E9F1F1] disabled:opacity-50"
                  >
                    <Check className="h-5 w-5" aria-hidden="true" />
                  </button>
                )}
                <div className="min-w-0 flex-1 basis-52">
                  <p className="break-words text-sm font-semibold">{task.title}</p>
                  <p className={`text-sm ${late ? 'font-semibold text-[#9B1C1C]' : 'text-[#48606A]'}`}>
                    {late ? 'Vencida: ' : ''}
                    {task.dueDate === today ? 'hoy' : dayLabel(task.dueDate)}
                    {task.dueTime && ` a las ${task.dueTime}`}
                    {` · ${task.assigneeName || 'Cualquiera del equipo'}`}
                  </p>
                  {task.notes && (
                    <p className="mt-1 whitespace-pre-line break-words text-sm">{task.notes}</p>
                  )}
                  <div className="mt-1.5 flex flex-wrap gap-1.5 empty:hidden">
                    {task.urgent && open && <Badge tone="error">Urgente</Badge>}
                    {task.repeat !== 'nunca' && <Badge tone="info">{repeatText(task)}</Badge>}
                    {task.customerName && <Badge tone="muted">{task.customerName}</Badge>}
                    {task.status === 'hecha' && <Badge tone="ok">Hecha por {task.completedBy}</Badge>}
                    {task.status === 'no_hecha' && <Badge tone="warn">No se hizo</Badge>}
                  </div>
                </div>
                {canManage && (
                  <div className="ml-auto flex">
                    {open ? (
                      <button
                        type="button"
                        onClick={() => setEditing(task)}
                        aria-label={`Cambiar: ${task.title}`}
                        className="flex h-11 w-11 items-center justify-center rounded-lg text-[#48606A] hover:bg-[#F6F7F9]"
                      >
                        <Pencil className="h-4 w-4" aria-hidden="true" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void change(task, 'pendiente')}
                        aria-label={`Abrir de nuevo: ${task.title}`}
                        className="flex h-11 w-11 items-center justify-center rounded-lg text-[#48606A] hover:bg-[#F6F7F9]"
                      >
                        <RotateCcw className="h-4 w-4" aria-hidden="true" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setRemoving(task)}
                      aria-label={`Eliminar: ${task.title}`}
                      className="flex h-11 w-11 items-center justify-center rounded-lg text-[#9B1C1C] hover:bg-[#FFF2F2]"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {editing && (
        <TaskDialog
          branchId={branchId}
          task={editing === 'nueva' ? undefined : editing}
          people={people}
          today={today}
          onClose={() => setEditing(null)}
          onSaved={async (text) => {
            setMessage({ kind: 'ok', text });
            await reload();
          }}
        />
      )}
      {removing && (
        <FormDialog
          title={`¿Eliminar «${removing.title}»?`}
          submitLabel="Eliminar tarea"
          danger
          onSubmit={async () => {
            await suiteApi.removeTask(branchId, removing.id);
            setMessage({ kind: 'ok', text: 'Tarea eliminada.' });
            await reload();
          }}
          onClose={() => setRemoving(null)}
        >
          <p className="text-sm">
            {removing.repeat !== 'nunca' && removing.status === 'pendiente'
              ? 'También deja de repetirse. Las que ya se hicieron se conservan.'
              : 'No se puede deshacer.'}
          </p>
        </FormDialog>
      )}
    </div>
  );
}
