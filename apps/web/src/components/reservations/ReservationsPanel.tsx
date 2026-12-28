'use client';

import { useMemo, useState } from 'react';
import { Copy, ExternalLink, MessageCircle, Plus } from 'lucide-react';
import {
  RESERVATION_STATUS_LABELS,
  type ReservationRecord,
  type ReservationStatus,
} from '@mesa-norte/contracts';
import { apiClient } from '@/lib/api-client';
import { suiteApi } from '@/lib/suite-api';
import { dayLabel, matchesText, todayIso } from '@/lib/suite';
import { useResource } from '@/components/suite/hooks';
import {
  BUTTON,
  Badge,
  DataTable,
  DateField,
  ExportButton,
  Facts,
  Field,
  FilterDate,
  FilterSelect,
  FormDialog,
  INPUT,
  MasterDetail,
  Notice,
  Toggle,
  Toolbar,
  type Column,
} from '@/components/suite/kit';

const TONES: Record<ReservationStatus, 'ok' | 'warn' | 'error' | 'info' | 'muted'> = {
  confirmada: 'info',
  lista_espera: 'warn',
  llegada: 'ok',
  cancelada: 'muted',
  ausencia: 'error',
};
const isActive = (r: ReservationRecord) =>
  r.status === 'confirmada' || r.status === 'lista_espera';

export function ReservationsPanel({ branchId }: { branchId: string }) {
  const { data, loading, error, reload } = useResource(branchId, async () => {
    const [list, floor] = await Promise.all([
      suiteApi.reservations(branchId),
      apiClient.getBranchFloor(branchId),
    ]);
    return { reservations: list.reservations, ...floor.floor };
  });
  const [search, setSearch] = useState('');
  const [showFinished, setShowFinished] = useState(false);
  const [date, setDate] = useState('');
  const [status, setStatus] = useState('');
  const [area, setArea] = useState('');
  const [table, setTable] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [form, setForm] = useState<{ record: ReservationRecord | null } | null>(null);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const areas = data?.areas ?? [];
  const tables = data?.tables ?? [];
  const areaName = (id: string) => areas.find((a) => a.id === id)?.name ?? 'Sin salón';
  const rows = useMemo(() => {
    const today = todayIso();
    return (data?.reservations ?? [])
      .filter(
        (r) =>
          // Un estado o una fecha elegidos a mano mandan sobre «Mostrar finalizadas»
          (showFinished || status || date || (isActive(r) && r.dateLocal >= today)) &&
          (!date || r.dateLocal === date) &&
          (!status || r.status === status) &&
          (!area || r.areaId === area) &&
          (!table || r.tableId === table) &&
          matchesText(search, r.customerName, r.customerPhone),
      )
      .sort((a, b) =>
        `${a.dateLocal}${a.timeLocal}`.localeCompare(`${b.dateLocal}${b.timeLocal}`),
      );
  }, [data, showFinished, status, date, area, table, search]);
  const selected = (data?.reservations ?? []).find((r) => r.id === selectedId) ?? null;
  const portalPath = `/reservar?sucursal=${encodeURIComponent(branchId)}`;

  const columns: Array<Column<ReservationRecord>> = [
    { label: 'Fecha', value: (r) => `${dayLabel(r.dateLocal)} ${r.timeLocal}` },
    { label: 'Cliente', value: (r) => r.customerName },
    { label: 'Personas', value: (r) => r.partySize, right: true },
    { label: 'Salón', value: (r) => areaName(r.areaId), wide: true },
    { label: 'Mesa', value: (r) => r.tableNumber ?? 'Sin mesa', wide: true },
    { label: 'Comentario', value: (r) => r.notes, wide: true },
    {
      label: 'Estado',
      value: (r) => RESERVATION_STATUS_LABELS[r.status],
      render: (r) => (
        <>
          <Badge tone={TONES[r.status]}>{RESERVATION_STATUS_LABELS[r.status]}</Badge>
          {r.attendanceConfirmedAt && isActive(r) && (
            <span className="mt-1 block text-xs font-semibold text-[#0B6640]">Asistirá</span>
          )}
        </>
      ),
    },
  ];

  const act = async (action: ReservationStatus | 'recordatorio', done: string) => {
    if (!selected) return;
    setBusy(true);
    setMessage(null);
    try {
      await apiClient.updateReservationStatus(branchId, selected.id, action);
      setMessage({ kind: 'ok', text: done });
      await reload();
    } catch (err) {
      setMessage({
        kind: 'error',
        text: err instanceof Error ? err.message : 'No se pudo actualizar la reserva.',
      });
    } finally {
      setBusy(false);
    }
  };
  const copyPortal = async () => {
    const link = `${window.location.origin}${portalPath}`;
    try {
      await navigator.clipboard.writeText(link);
      setMessage({ kind: 'ok', text: 'Enlace copiado. Compártelo por WhatsApp o en tus redes.' });
    } catch {
      setMessage({ kind: 'ok', text: `Copia este enlace: ${link}` });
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
        search={{ value: search, onChange: setSearch, placeholder: 'Buscar por nombre o teléfono' }}
        onClear={() => {
          setSearch('');
          setDate('');
          setStatus('');
          setArea('');
          setTable('');
          setShowFinished(false);
        }}
        actions={
          <>
            <ExportButton name="reservas" rows={rows} columns={columns} />
            <button type="button" onClick={() => setForm({ record: null })} className={BUTTON.primary}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              Nueva reserva
            </button>
          </>
        }
      >
        <FilterDate label="Fecha" value={date} onChange={setDate} optional />
        <FilterSelect
          label="Estado"
          value={status}
          onChange={setStatus}
          options={Object.entries(RESERVATION_STATUS_LABELS)}
        />
        <FilterSelect
          label="Salón"
          value={area}
          onChange={(value) => {
            setArea(value);
            setTable('');
          }}
          options={areas.map((a) => [a.id, a.name] as const)}
        />
        <FilterSelect
          label="Mesa"
          value={table}
          onChange={setTable}
          all="Todas"
          options={tables
            .filter((t) => !area || t.areaId === area)
            .map((t) => [t.id, `Mesa ${t.number}`] as const)}
        />
        <Toggle label="Mostrar finalizadas" checked={showFinished} onChange={setShowFinished} />
      </Toolbar>

      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-[#DFE5E8] bg-white p-4">
        <div className="min-w-0 flex-1 basis-64">
          <h2 className="text-sm font-bold">Recibe más reservas</h2>
          <p className="text-sm text-[#48606A]">
            Tus clientes reservan solos desde este enlace y la reserva aparece aquí.
          </p>
        </div>
        <button type="button" onClick={() => void copyPortal()} className={BUTTON.plain}>
          <Copy className="h-4 w-4" aria-hidden="true" />
          Copiar enlace
        </button>
        <a href={portalPath} target="_blank" rel="noreferrer" className={BUTTON.plain}>
          <ExternalLink className="h-4 w-4" aria-hidden="true" />
          Ver página
        </a>
      </div>

      <MasterDetail
        title="Detalle de la reserva"
        hint="Selecciona una reserva para ver su detalle"
        onClose={() => setSelectedId(null)}
        detail={
          selected && (
            <>
              <div className="flex items-start justify-between gap-2">
                <p className="text-lg font-bold">{selected.customerName}</p>
                <Badge tone={TONES[selected.status]}>
                  {RESERVATION_STATUS_LABELS[selected.status]}
                </Badge>
              </div>
              <Facts
                rows={[
                  ['Fecha', `${dayLabel(selected.dateLocal)} a las ${selected.timeLocal}`],
                  ['Duración', `${selected.durationMinutes} min`],
                  ['Personas', selected.partySize],
                  ['Salón', areaName(selected.areaId)],
                  ['Mesa', selected.tableNumber ?? 'Sin mesa'],
                  ['Teléfono', selected.customerPhone || 'Sin teléfono'],
                  ['Origen', selected.source === 'portal_web' ? 'Portal en línea' : 'Restaurante'],
                  Boolean(selected.attendanceConfirmedAt) && [
                    'Asistencia',
                    'Confirmada por WhatsApp',
                  ],
                  Boolean(selected.notes) && ['Comentario', selected.notes],
                ]}
              />
              {isActive(selected) && (
                <div className="space-y-2">
                  {selected.status === 'confirmada' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void act('llegada', 'Llegada registrada.')}
                      className={`${BUTTON.dark} w-full`}
                    >
                      Marcar llegada
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setForm({ record: selected })}
                    className={`${BUTTON.plain} w-full`}
                  >
                    {selected.status === 'lista_espera' ? 'Editar o asignar mesa' : 'Editar'}
                  </button>
                  {selected.customerPhone && (
                    <a
                      href={reminderLink(selected)}
                      target="_blank"
                      rel="noreferrer"
                      onClick={() =>
                        void act('recordatorio', 'Se abrió WhatsApp con el recordatorio escrito.')
                      }
                      className={`${BUTTON.plain} w-full`}
                    >
                      <MessageCircle className="h-4 w-4" aria-hidden="true" />
                      {selected.reminderSent
                        ? 'Recordar otra vez por WhatsApp'
                        : 'Recordar por WhatsApp'}
                    </a>
                  )}
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void act('ausencia', 'Se marcó que no se presentó.')}
                      className={BUTTON.plain}
                    >
                      No se presentó
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        if (window.confirm(`¿Cancelar la reserva de ${selected.customerName}?`)) {
                          void act('cancelada', 'Reserva cancelada. La mesa quedó libre.');
                        }
                      }}
                      className={BUTTON.danger}
                    >
                      Cancelar
                    </button>
                  </div>
                </div>
              )}
            </>
          )
        }
      >
        <DataTable
          rows={rows}
          columns={columns}
          rowKey={(r) => r.id}
          rowLabel={(r) => `reserva de ${r.customerName}`}
          selected={selectedId}
          onSelect={setSelectedId}
          loading={loading}
          empty={
            data?.reservations.length
              ? 'Ninguna reserva coincide con estos filtros.'
              : 'Todavía no tienes reservas. Crea la primera con «Nueva reserva».'
          }
        />
      </MasterDetail>

      {form && data && (
        <ReservationDialog
          record={form.record}
          areas={areas}
          tables={tables}
          onClose={() => setForm(null)}
          onSave={async (body) => {
            const { reservation } = await suiteApi.saveReservation(
              branchId,
              form.record?.id ?? null,
              body,
            );
            setSelectedId(reservation.id);
            const notified = form.record ? '' : ` ${whatsappText(reservation)}`;
            setMessage({
              kind: 'ok',
              text: reservation.tableNumber
                ? `Reserva de ${reservation.customerName} en la mesa ${reservation.tableNumber}.${notified}`
                : `${reservation.customerName} quedó en lista de espera.${notified}`,
            });
            await reload();
          }}
        />
      )}
    </div>
  );
}

const whatsappText = ({ whatsapp }: ReservationRecord) => {
  switch (whatsapp?.status) {
    case 'enviado':
      return 'Confirmación enviada por WhatsApp.';
    case 'fallido':
      return `No se envió el WhatsApp: ${whatsapp.detail ?? 'intenta con el recordatorio.'}`;
    case 'sin_telefono':
      return 'Sin WhatsApp: falta un teléfono válido.';
    case 'sin_conexion':
      return 'Sin WhatsApp: el restaurante no lo ha conectado.';
    default:
      return '';
  }
};

function reminderLink(r: ReservationRecord): string {
  const digits = r.customerPhone.replace(/\D/g, '');
  const phone = digits.length === 10 ? `52${digits}` : digits;
  const text = `Hola, ${r.customerName}. Te recordamos tu reserva para ${r.partySize} ${
    r.partySize === 1 ? 'persona' : 'personas'
  } el ${dayLabel(r.dateLocal)} a las ${r.timeLocal}. ¿Nos confirmas tu asistencia?`;
  return `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;
}

function ReservationDialog({
  record,
  areas,
  tables,
  onClose,
  onSave,
}: {
  record: ReservationRecord | null;
  areas: Array<{ id: string; name: string }>;
  tables: Array<{ id: string; number: number; areaId: string; capacity: number }>;
  onClose: () => void;
  onSave: (body: Parameters<typeof suiteApi.saveReservation>[2]) => Promise<void>;
}) {
  const [date, setDate] = useState(record?.dateLocal ?? todayIso());
  const [time, setTime] = useState(record?.timeLocal ?? '20:00');
  const [party, setParty] = useState(String(record?.partySize ?? 2));
  const [duration, setDuration] = useState(String(record?.durationMinutes ?? 90));
  const [areaId, setAreaId] = useState(record?.areaId ?? areas[0]?.id ?? '');
  const [tableId, setTableId] = useState(record?.tableId ?? '');
  const [name, setName] = useState(record?.customerName ?? '');
  const [phone, setPhone] = useState(record?.customerPhone ?? '');
  const [notes, setNotes] = useState(record?.notes ?? '');
  const [waitlist, setWaitlist] = useState(record?.status === 'lista_espera');
  const people = Number.parseInt(party, 10) || 1;
  return (
    <FormDialog
      title={record ? 'Editar reserva' : 'Nueva reserva'}
      submitLabel={record ? 'Guardar cambios' : 'Crear reserva'}
      onClose={onClose}
      onSubmit={() =>
        onSave({
          dateLocal: date,
          timeLocal: time,
          partySize: people,
          durationMinutes: Number(duration),
          areaId,
          tableId: tableId || null,
          customerName: name.trim(),
          customerPhone: phone.trim(),
          notes: notes.trim(),
          allowWaitlist: waitlist,
        })
      }
    >
      <Field label="Nombre de quien reserva">
        <input
          required
          minLength={2}
          value={name}
          onChange={(e) => setName(e.target.value)}
          className={INPUT}
        />
      </Field>
      <Field label="Teléfono (opcional)">
        <input
          type="tel"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          className={INPUT}
        />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <DateField label="Fecha" value={date} onChange={setDate} />
        <Field label="Hora">
          <input
            type="time"
            required
            value={time}
            onChange={(e) => setTime(e.target.value)}
            className={INPUT}
          />
        </Field>
        <Field label="Personas">
          <input
            type="number"
            required
            min={1}
            max={100}
            value={party}
            onChange={(e) => setParty(e.target.value)}
            className={INPUT}
          />
        </Field>
        <Field label="Duración">
          <select value={duration} onChange={(e) => setDuration(e.target.value)} className={INPUT}>
            {[...new Set([60, 90, 120, 180, 240, Number(duration)])].map((minutes) => (
              <option key={minutes} value={minutes}>
                {minutes} min
              </option>
            ))}
          </select>
        </Field>
        <Field label="Salón">
          <select
            value={areaId}
            onChange={(e) => {
              setAreaId(e.target.value);
              setTableId('');
            }}
            className={INPUT}
          >
            {areas.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Mesa">
          <select value={tableId} onChange={(e) => setTableId(e.target.value)} className={INPUT}>
            <option value="">La que esté libre</option>
            {tables
              .filter((t) => t.areaId === areaId)
              .map((t) => (
                <option key={t.id} value={t.id}>
                  Mesa {t.number} ({t.capacity} lugares)
                </option>
              ))}
          </select>
        </Field>
      </div>
      <Field label="Comentario (opcional)">
        <input
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Cumpleaños, silla para bebé…"
          className={INPUT}
        />
      </Field>
      <Toggle
        label="Si no hay mesa libre, dejar en lista de espera"
        checked={waitlist}
        onChange={setWaitlist}
      />
    </FormDialog>
  );
}
