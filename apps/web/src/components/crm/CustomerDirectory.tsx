'use client';

import { useMemo, useState } from 'react';
import { Gift, ListTodo, Pencil, Plus, Trash2 } from 'lucide-react';
import {
  CUSTOMER_GROUP_LABELS,
  CUSTOMER_SEGMENT_LABELS,
  EMPTY_INSIGHT,
  formatMxn,
  inSegment,
  lastPurchaseOf,
  type CustomerRecord,
  type CustomerSegment,
  type LoyaltyReward,
  type PersistedOrder,
  type TasksResponse,
} from '@mesa-norte/contracts';
import { CustomerDialog } from '@/components/crm/CustomerDialog';
import { PointsDialog } from '@/components/crm/PointsDialog';
import {
  Badge,
  BUTTON,
  DataTable,
  ExportButton,
  Facts,
  FilterSelect,
  FormDialog,
  MasterDetail,
  Notice,
  Toolbar,
  type Column,
} from '@/components/suite/kit';
import { useResource } from '@/components/suite/hooks';
import { TaskDialog } from '@/components/tasks/TaskDialog';
import { apiClient } from '@/lib/api-client';
import { formatBirthday } from '@/lib/coupons';
import { matchesText, todayIso } from '@/lib/suite';
import { suiteApi } from '@/lib/suite-api';

const dateText = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString('es-MX', { dateStyle: 'medium' }) : 'Sin compras';

const NO_FILTERS = { segment: '', tag: '', dish: '', spent: '', visits: '' };

const consentText = (c: CustomerRecord) => {
  if (c.unsubscribed) return 'Pidió no recibir';
  const channels = [
    c.consentRecords?.whatsapp?.granted && 'WhatsApp',
    c.consentRecords?.email?.granted && 'Correo',
  ].filter(Boolean);
  return channels.length > 0 ? channels.join(' y ') : 'Sin permiso';
};

export function CustomerDirectory({
  branchId,
  customers,
  rewards,
  canDiscount,
  canManage,
  reload,
  onNotice,
  onError,
}: {
  branchId: string;
  customers: CustomerRecord[];
  rewards: LoyaltyReward[];
  canDiscount: boolean;
  /** Dueño o gerente: elimina clientes y crea tareas */
  canManage: boolean;
  reload: () => Promise<void>;
  onNotice: (text: string) => void;
  onError: (text: string) => void;
}) {
  const { data, error: insightsError } = useResource(branchId, () =>
    suiteApi.customerInsights(branchId),
  );
  const insights = useMemo(() => data?.insights ?? {}, [data]);
  const [query, setQuery] = useState('');
  const [filters, setFilters] = useState(NO_FILTERS);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editing, setEditing] = useState<CustomerRecord | 'nuevo' | null>(null);

  const today = todayIso();
  const insightOf = (c: CustomerRecord) => insights[c.id] ?? EMPTY_INSIGHT;
  const tags = [...new Set(customers.flatMap((c) => c.tags ?? []))].sort();
  const dishes = [...new Set(Object.values(insights).flatMap((i) => i.favorites))].sort();
  const rows = customers.filter((c) => {
    const insight = insightOf(c);
    return (
      matchesText(query, c.name, c.phone, c.email, c.tags?.join(' ')) &&
      (!filters.segment || inSegment(c, insight, filters.segment as CustomerSegment, today)) &&
      (!filters.tag || c.tags?.includes(filters.tag)) &&
      (!filters.dish || insight.favorites.includes(filters.dish)) &&
      insight.spentCents >= Number(filters.spent) * 100 &&
      c.visitsCount >= Number(filters.visits)
    );
  });
  const selected = customers.find((c) => c.id === selectedId) ?? null;
  const filter = (key: keyof typeof NO_FILTERS) => (value: string) =>
    setFilters((prev) => ({ ...prev, [key]: value }));

  const columns: Array<Column<CustomerRecord>> = [
    {
      label: 'Cliente',
      value: (c) => c.name,
      render: (c) => (
        <>
          <span className="block">{c.name}</span>
          <span className="block text-xs font-normal text-[#48606A]">
            {c.phone || c.email || 'Sin contacto'}
          </span>
        </>
      ),
    },
    { label: 'Teléfono', value: (c) => c.phone, render: (c) => c.phone || '—', wide: true },
    { label: 'Visitas', value: (c) => c.visitsCount, right: true, wide: true },
    {
      label: 'Consumo',
      value: (c) => (insightOf(c).spentCents / 100).toFixed(2),
      render: (c) => formatMxn(insightOf(c).spentCents),
      right: true,
    },
    {
      label: 'Última compra',
      value: (c) => lastPurchaseOf(c, insightOf(c))?.slice(0, 10) ?? '',
      render: (c) => dateText(lastPurchaseOf(c, insightOf(c))),
      wide: true,
    },
    { label: 'Puntos', value: (c) => c.pointsBalance, right: true, wide: true },
    {
      label: 'Promociones',
      value: consentText,
      render: (c) => (
        <Badge
          tone={c.unsubscribed || c.doNotDisturb ? 'error' : consentText(c) === 'Sin permiso' ? 'muted' : 'ok'}
        >
          {c.doNotDisturb ? 'No molestar' : consentText(c)}
        </Badge>
      ),
      wide: true,
    },
  ];

  return (
    <>
      <MasterDetail
        title={selected?.name ?? 'Cliente'}
        hint="Elige un cliente para ver su historial."
        onClose={() => setSelectedId(null)}
        detail={
          selected && (
            <CustomerDetail
              key={selected.id}
              branchId={branchId}
              customer={selected}
              rewards={rewards}
              canManage={canManage}
              reload={reload}
              onEdit={() => setEditing(selected)}
              onNotice={onNotice}
              onError={onError}
            />
          )
        }
      >
        {insightsError && (
          <Notice kind="warn">No se pudo cargar el consumo de los clientes. {insightsError}</Notice>
        )}
        <Toolbar
          search={{ value: query, onChange: setQuery, placeholder: 'Nombre, teléfono o etiqueta' }}
          onClear={
            Object.values(filters).some(Boolean) ? () => setFilters(NO_FILTERS) : undefined
          }
          actions={
            <>
              <ExportButton name="clientes" rows={rows} columns={columns} />
              <button type="button" onClick={() => setEditing('nuevo')} className={BUTTON.primary}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                Nuevo cliente
              </button>
            </>
          }
        >
          <FilterSelect
            label="Grupo de clientes"
            value={filters.segment}
            onChange={filter('segment')}
            options={Object.entries(CUSTOMER_SEGMENT_LABELS)}
          />
          {tags.length > 0 && (
            <FilterSelect
              label="Etiqueta"
              all="Todas"
              value={filters.tag}
              onChange={filter('tag')}
              options={tags.map((t) => [t, t] as const)}
            />
          )}
          {dishes.length > 0 && (
            <FilterSelect
              label="Platillo favorito"
              value={filters.dish}
              onChange={filter('dish')}
              options={dishes.map((d) => [d, d] as const)}
            />
          )}
          <FilterSelect
            label="Consumo desde"
            all="Cualquiera"
            value={filters.spent}
            onChange={filter('spent')}
            options={[500, 1000, 3000, 5000, 10000].map(
              (n) => [String(n), formatMxn(n * 100)] as const,
            )}
          />
          <FilterSelect
            label="Visitas desde"
            all="Cualquiera"
            value={filters.visits}
            onChange={filter('visits')}
            options={[2, 5, 10, 20].map((n) => [String(n), String(n)] as const)}
          />
        </Toolbar>
        <p className="text-sm text-[#48606A]" aria-live="polite">
          {rows.length === customers.length
            ? `${customers.length} clientes`
            : `${rows.length} de ${customers.length} clientes`}
        </p>
        <DataTable
          rows={rows}
          columns={columns}
          rowKey={(c) => c.id}
          rowLabel={(c) => c.name}
          selected={selectedId}
          onSelect={setSelectedId}
          empty={
            customers.length === 0
              ? 'Todavía no hay clientes. Agrega el primero o impórtalos desde un archivo.'
              : 'Ningún cliente coincide con la búsqueda.'
          }
        />
      </MasterDetail>
      {editing && (
        <CustomerDialog
          branchId={branchId}
          customer={editing === 'nuevo' ? undefined : editing}
          canDiscount={canDiscount}
          onClose={() => setEditing(null)}
          onSaved={async (saved) => {
            await reload();
            setSelectedId(saved.id);
            onNotice(`${saved.name} se guardó en el directorio.`);
          }}
        />
      )}
    </>
  );
}

function CustomerDetail({
  branchId,
  customer: c,
  rewards,
  canManage,
  reload,
  onEdit,
  onNotice,
  onError,
}: {
  branchId: string;
  customer: CustomerRecord;
  rewards: LoyaltyReward[];
  canManage: boolean;
  reload: () => Promise<void>;
  onEdit: () => void;
  onNotice: (text: string) => void;
  onError: (text: string) => void;
}) {
  // La ficha cambia al editarla, sumar puntos o darse de baja
  const { data, loading, error, reload: reloadProfile } = useResource(
    `${c.id}:${c.updatedAt}:${c.pointsBalance}`,
    () => suiteApi.customerProfile(branchId, c.id),
  );
  const [busy, setBusy] = useState(false);
  const [points, setPoints] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [order, setOrder] = useState<PersistedOrder | null>(null);
  const [task, setTask] = useState<TasksResponse | null>(null);
  const insight = data?.insight ?? EMPTY_INSIGHT;
  const within = rewards.filter((r) => r.active && r.pointsCost <= c.pointsBalance);

  const act = async (work: () => Promise<string | void>) => {
    setBusy(true);
    try {
      const text = await work();
      if (text) onNotice(text);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'No se pudo guardar. Intenta de nuevo.');
    } finally {
      setBusy(false);
    }
  };

  const repeat = async (last: PersistedOrder) => {
    const items = last.items.filter((i) => i.elaborationStatus !== 'cancelado');
    if (items.length === 0) throw new Error('Su último pedido no tiene productos para repetir.');
    const res = await apiClient.createOrder(branchId, {
      channel: last.channel === 'mesa' ? 'mostrador' : last.channel,
      customer: { name: c.name, phone: c.phone || undefined },
      tag: 'Pedido repetido',
      items: items.map((i) => ({
        productId: i.productId,
        quantity: i.quantity,
        note: i.note || undefined,
      })),
      sendRound: true,
    });
    setOrder(null);
    await reloadProfile();
    return `Pedido ${res.order.folio} creado para ${c.name}.`;
  };

  return (
    <>
      <div className="flex flex-wrap gap-1.5">
        <Badge tone="info">{CUSTOMER_GROUP_LABELS[c.group]}</Badge>
        {c.doNotDisturb && <Badge tone="error">No molestar</Badge>}
        {c.unsubscribed && <Badge tone="error">Baja de promociones</Badge>}
        {c.tags?.map((tag) => (
          <Badge key={tag} tone="muted">
            {tag}
          </Badge>
        ))}
      </div>
      <Facts
        rows={[
          ['Teléfono', c.phone || 'Sin teléfono'],
          c.email !== '' && ['Correo', c.email],
          ['Consumo', formatMxn(insight.spentCents)],
          ['Pedidos cobrados', insight.orders],
          ['Visitas', c.visitsCount],
          ['Última compra', dateText(lastPurchaseOf(c, insight))],
          insight.favorites.length > 0 && ['Lo que más pide', insight.favorites.join(', ')],
          ['Puntos', c.pointsBalance],
          c.creditLimitCents > 0 && ['Límite de crédito', formatMxn(c.creditLimitCents)],
          (c.autoDiscountPercent ?? 0) > 0 && ['Descuento automático', `${c.autoDiscountPercent}%`],
          Boolean(c.birthday) && ['Cumpleaños', formatBirthday(c.birthday ?? '')],
          c.preferences !== '' && ['Preferencias', c.preferences],
          ['Acepta promociones', consentText(c)],
        ]}
      />
      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={onEdit} className={BUTTON.dark}>
          <Pencil className="h-4 w-4" aria-hidden="true" />
          Editar
        </button>
        <button type="button" onClick={() => setPoints(true)} className={BUTTON.plain}>
          <Gift className="h-4 w-4" aria-hidden="true" />
          Puntos
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() =>
            void act(async () => {
              const res = await apiClient.getCustomerLastOrder(branchId, c.id);
              if (!res.order) return `${c.name} no tiene pedidos en esta sucursal.`;
              setOrder(res.order);
            })
          }
          className={BUTTON.plain}
        >
          Repetir pedido
        </button>
        {canManage && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void act(async () => setTask(await suiteApi.tasks(branchId)))}
            className={BUTTON.plain}
          >
            <ListTodo className="h-4 w-4" aria-hidden="true" />
            Crear tarea
          </button>
        )}
      </div>
      {within.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-sm font-bold">Premios que ya puede canjear</h3>
          {within.map((reward) => (
            <button
              key={reward.id}
              type="button"
              disabled={busy}
              onClick={() =>
                void act(async () => {
                  const res = await apiClient.redeemLoyaltyReward(branchId, {
                    customerId: c.id,
                    rewardId: reward.id,
                  });
                  await reload();
                  return `Premio «${res.reward.name}» canjeado. Cupón: ${res.couponCode}. Le quedan ${res.customer.pointsBalance} puntos.`;
                })
              }
              className={`${BUTTON.primary} w-full`}
            >
              Canjear {reward.name} ({reward.pointsCost} puntos)
            </button>
          ))}
        </section>
      )}
      <section>
        <h3 className="text-sm font-bold">Historial</h3>
        {error && <Notice kind="error">{error}</Notice>}
        {data && data.timeline.length > 0 ? (
          <ol className="divide-y divide-[#EDF1F3]">
            {data.timeline.map((entry) => (
              <li key={`${entry.kind}-${entry.id}`} className="py-2.5 text-sm">
                <p className="font-semibold">{entry.title}</p>
                {entry.detail && <p className="break-words">{entry.detail}</p>}
                <time dateTime={entry.at} className="text-xs text-[#48606A]">
                  {new Date(entry.at).toLocaleString('es-MX', {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                  })}
                </time>
              </li>
            ))}
          </ol>
        ) : (
          !error && (
            <p className="py-3 text-sm text-[#48606A]">
              {loading ? 'Cargando historial…' : 'Todavía no hay movimientos.'}
            </p>
          )
        )}
      </section>
      <div className="flex flex-wrap gap-2 border-t border-[#DFE5E8] pt-3">
        <button
          type="button"
          disabled={busy}
          onClick={() =>
            void act(async () => {
              await apiClient.upsertCustomer(branchId, {
                id: c.id,
                name: c.name,
                unsubscribed: !c.unsubscribed,
              });
              await reload();
              return c.unsubscribed
                ? `${c.name} salió de la lista de bajas. Marca en su ficha si aceptó promociones.`
                : `${c.name} ya no recibirá promociones.`;
            })
          }
          className={BUTTON.plain}
        >
          {c.unsubscribed ? 'Quitar la baja' : 'Dar de baja de promociones'}
        </button>
        {canManage && (
          <button
            type="button"
            onClick={() => setDeleting(true)}
            aria-label={`Eliminar a ${c.name}`}
            className={BUTTON.danger}
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            Eliminar
          </button>
        )}
      </div>

      {points && (
        <PointsDialog
          customer={c}
          branchId={branchId}
          onClose={() => setPoints(false)}
          onSaved={async (text) => {
            setPoints(false);
            await reload();
            onNotice(text);
          }}
        />
      )}
      {task && (
        <TaskDialog
          branchId={branchId}
          customer={c}
          people={task.people}
          today={task.today}
          onClose={() => setTask(null)}
          onSaved={async (text) => {
            await reloadProfile();
            onNotice(text);
          }}
        />
      )}
      {order && (
        <FormDialog
          title={`Repetir el pedido ${order.folio}`}
          submitLabel="Crear pedido"
          onSubmit={async () => onNotice(await repeat(order))}
          onClose={() => setOrder(null)}
        >
          <ul className="space-y-1 text-sm">
            {order.items
              .filter((i) => i.elaborationStatus !== 'cancelado')
              .map((i) => (
                <li key={i.id}>
                  {i.quantity} {i.name}
                </li>
              ))}
          </ul>
          <p className="text-sm text-[#48606A]">Se crea con los precios de hoy y pasa a cocina.</p>
        </FormDialog>
      )}
      {deleting && (
        <FormDialog
          title={`¿Eliminar a ${c.name}?`}
          submitLabel="Eliminar cliente"
          danger
          onSubmit={async () => {
            await apiClient.deleteCustomer(branchId, c.id);
            await reload();
            onNotice(`${c.name} se eliminó del directorio.`);
          }}
          onClose={() => setDeleting(false)}
        >
          <p className="text-sm">
            Se borran sus datos, cupones y{' '}
            {c.pointsBalance > 0 ? `sus ${c.pointsBalance} puntos` : 'puntos'}. No se puede deshacer.
          </p>
          <p className="text-sm text-[#48606A]">
            Sus ventas se conservan y, si debe algo, sigue en Finanzas, en cuentas por cobrar.
          </p>
        </FormDialog>
      )}
    </>
  );
}
