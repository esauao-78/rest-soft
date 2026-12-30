'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  CASH_MOVEMENT_LABELS,
  calculatePersistedOrderTotalCents,
  formatMxn,
  isOpenAccount,
  type CashMovementType,
  type CashRegisterConfig,
  type CashSessionView,
  type DriverCashSummary,
  type SalesHistoryResponse,
} from '@mesa-norte/contracts';
import { apiClient } from '@/lib/api-client';
import { suiteApi } from '@/lib/suite-api';
import { parseMoney, sumBy } from '@/lib/suite';
import {
  Facts,
  Field,
  FormDialog,
  INPUT,
  MoneyInput,
  Notice,
  requireMoney,
} from '@/components/suite/kit';
import { CategoryOptions } from '@/components/expenses/CategoryOptions';

interface DialogProps {
  branchId: string;
  onClose: () => void;
  /** Recarga la pantalla y muestra el aviso */
  onDone: (message: string) => Promise<void>;
}

const signed = (cents: number) => `${cents > 0 ? '+' : ''}${formatMxn(cents)}`;

/**
 * Efectivo que debe haber en el cajón de una caja abierta.
 * null para quien no puede verlo antes de contar.
 */
export function liveDrawerCents(session: CashSessionView): number | null {
  const t = session.totals;
  if (t.cashPaymentsCents === null || t.cashTipsCents === null) return null;
  return (
    session.openingFloatCents +
    t.cashPaymentsCents +
    t.cashTipsCents +
    t.ingresosCents -
    t.retirosCents -
    t.gastosCajaCents -
    t.cashRefundsCents
  );
}

export function OpenCashDialog({
  branchId,
  registers,
  openSessions,
  onClose,
  onDone,
}: DialogProps & { registers: CashRegisterConfig[]; openSessions: CashSessionView[] }) {
  const free = registers.filter(
    (r) => r.active && !openSessions.some((s) => s.registerId === r.id),
  );
  const [registerId, setRegisterId] = useState(free[0]?.id ?? '');
  const [float, setFloat] = useState('');
  return (
    <FormDialog
      title="Abrir caja"
      submitLabel="Abrir caja"
      onClose={onClose}
      onSubmit={async () => {
        if (!registerId) {
          throw new Error('Todas tus cajas ya están abiertas. Agrega otra en Configuración.');
        }
        const res = await apiClient.openCashSession(
          branchId,
          { registerId, openingFloatCents: requireMoney(parseMoney(float), 'el fondo inicial', true) },
          `open-${registerId}-${Date.now()}`,
        );
        await onDone(
          `${res.session.registerName} abierta con ${formatMxn(res.session.openingFloatCents)}.`,
        );
      }}
    >
      {free.length === 0 && <Notice kind="warn">Todas tus cajas ya están abiertas.</Notice>}
      <Field label="Caja">
        <select
          value={registerId}
          onChange={(e) => setRegisterId(e.target.value)}
          className={INPUT}
        >
          {free.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Fondo inicial en efectivo" hint="Lo que hay en el cajón para dar cambio.">
        <MoneyInput value={float} onChange={setFloat} />
      </Field>
    </FormDialog>
  );
}

const TIPS = 'propinas';

export function MovementDialog({
  branchId,
  openSessions,
  accounts,
  categories,
  sessionId: initialSessionId,
  onClose,
  onDone,
}: DialogProps & {
  openSessions: CashSessionView[];
  accounts: SalesHistoryResponse['accounts'];
  categories: SalesHistoryResponse['expenseCategories'];
  sessionId?: string;
}) {
  const [sessionId, setSessionId] = useState(initialSessionId ?? openSessions[0]?.id ?? '');
  const [type, setType] = useState<CashMovementType>('retiro');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  /** Cuenta, propinas o vacío (otro) */
  const [place, setPlace] = useState('');
  const [categoryId, setCategoryId] = useState('');
  return (
    <FormDialog
      title="Nuevo movimiento de caja"
      submitLabel="Registrar"
      onClose={onClose}
      onSubmit={async () => {
        await suiteApi.addMovement(branchId, sessionId, {
          type,
          amountCents: requireMoney(parseMoney(amount), 'el monto'),
          reason: reason.trim(),
          ...(type === 'retiro' ? { forTips: place === TIPS } : {}),
          ...(type !== 'gasto_caja' && place !== TIPS ? { bankAccountId: place || null } : {}),
          ...(type === 'gasto_caja' ? { categoryId: categoryId || null } : {}),
        });
        await onDone(`${CASH_MOVEMENT_LABELS[type]} registrado.`);
      }}
    >
      {openSessions.length > 1 && (
        <Field label="Caja">
          <select
            value={sessionId}
            onChange={(e) => setSessionId(e.target.value)}
            className={INPUT}
          >
            {openSessions.map((s) => (
              <option key={s.id} value={s.id}>
                {s.registerName}
              </option>
            ))}
          </select>
        </Field>
      )}
      <Field label="Tipo">
        <select
          value={type}
          onChange={(e) => {
            setType(e.target.value as CashMovementType);
            setPlace('');
          }}
          className={INPUT}
        >
          {Object.entries(CASH_MOVEMENT_LABELS).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Monto">
        <MoneyInput value={amount} onChange={setAmount} />
      </Field>
      {type === 'gasto_caja' ? (
        <Field label="Categoría del gasto">
          <select
            required
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value)}
            className={INPUT}
          >
            <option value="">Elige una categoría</option>
            <CategoryOptions categories={categories} />
          </select>
        </Field>
      ) : (
        <Field
          label={type === 'retiro' ? '¿A dónde va el dinero?' : '¿De dónde viene el dinero?'}
          hint="Si eliges una cuenta, su saldo se actualiza solo."
        >
          <select value={place} onChange={(e) => setPlace(e.target.value)} className={INPUT}>
            <option value="">Otro (sin cuenta)</option>
            {type === 'retiro' && <option value={TIPS}>Propinas para el personal</option>}
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </Field>
      )}
      <Field label="Comentario">
        <input
          required
          minLength={3}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="Hielo de emergencia, cambio extra…"
          className={INPUT}
        />
      </Field>
    </FormDialog>
  );
}

export function CloseCashDialog({
  branchId,
  session,
  onClose,
  onDone,
}: DialogProps & { session: CashSessionView }) {
  const [cash, setCash] = useState('');
  const [note, setNote] = useState('');
  const [open, setOpen] = useState<{ count: number; cents: number } | null>(null);
  const [owing, setOwing] = useState<DriverCashSummary[]>([]);
  useEffect(() => {
    let active = true;
    // Es solo un aviso: si falla, la caja se puede cerrar igual
    apiClient
      .listOrders(branchId)
      .then(({ orders }) => {
        const pending = orders.filter(isOpenAccount);
        if (active) {
          setOpen({
            count: pending.length,
            cents: sumBy(pending, calculatePersistedOrderTotalCents),
          });
        }
      })
      .catch(() => undefined);
    apiClient
      .listDriverCash(branchId)
      .then(({ drivers }) => active && setOwing(drivers))
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [branchId]);
  return (
    <FormDialog
      title={`Cerrar ${session.registerName}`}
      submitLabel="Cerrar caja"
      onClose={onClose}
      onSubmit={async () => {
        const res = await apiClient.closeCashSession(
          branchId,
          session.id,
          {
            declaredCashCents: requireMoney(parseMoney(cash), 'el efectivo que contaste', true),
            closeNote: note.trim() || undefined,
          },
          `close-${session.id}-${Date.now()}`,
        );
        const difference = res.session.differenceCents ?? 0;
        await onDone(
          `${res.session.registerName} cerrada. Contaste ${formatMxn(res.session.declaredCashCents ?? 0)} y el sistema esperaba ${formatMxn(res.session.expectedCashCents ?? 0)}: ${
            difference === 0
              ? 'cuadra exacto.'
              : difference < 0
                ? `faltan ${formatMxn(-difference)}.`
                : `sobran ${formatMxn(difference)}.`
          }`,
        );
      }}
    >
      <p className="text-sm text-[#48606A]">
        Cuenta todo el efectivo del cajón, con el fondo inicial incluido. Al cerrar verás lo que el
        sistema esperaba.
      </p>
      {open !== null && open.count > 0 && (
        <Notice kind="warn">
          {open.count === 1 ? 'Queda 1 cuenta' : `Quedan ${open.count} cuentas`} sin cobrar por{' '}
          {formatMxn(open.cents)}. Cóbralas o cancélalas en Caja; si cierras así, mañana seguirán
          pendientes.
        </Notice>
      )}
      {owing.length > 0 && (
        <Notice kind="warn">
          Falta que entreguen el dinero de sus pedidos:{' '}
          {owing.map((d) => `${d.driverName} (${formatMxn(d.cashCents)} en efectivo)`).join(', ')}.{' '}
          <Link href="/operacion/recepcion?ver=corte" className="font-bold underline">
            Hacer su corte
          </Link>
        </Notice>
      )}
      {session.totals.cashTipsCents !== 0 && (
        <Notice kind="warn">
          El conteo incluye las propinas en efectivo. Si ya las entregaste, regístralas antes como
          retiro para «Propinas para el personal».
        </Notice>
      )}
      <Field label="Efectivo contado">
        <MoneyInput value={cash} onChange={setCash} />
      </Field>
      <Field label="Nota (opcional)">
        <input value={note} onChange={(e) => setNote(e.target.value)} className={INPUT} />
      </Field>
    </FormDialog>
  );
}

export function AdjustCashDialog({
  branchId,
  session,
  onClose,
  onDone,
}: DialogProps & { session: CashSessionView }) {
  const [direction, setDirection] = useState<'1' | '-1'>('1');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  return (
    <FormDialog
      title={`Ajustar corte de ${session.registerName}`}
      submitLabel="Guardar ajuste"
      onClose={onClose}
      onSubmit={async () => {
        await apiClient.addCashPostCloseAdjustment(branchId, session.id, {
          deltaCents: Number(direction) * requireMoney(parseMoney(amount), 'el importe'),
          reason: reason.trim(),
        });
        await onDone('Ajuste registrado en el corte.');
      }}
    >
      <Field label="Ajuste">
        <select
          value={direction}
          onChange={(e) => setDirection(e.target.value as '1' | '-1')}
          className={INPUT}
        >
          <option value="1">Apareció efectivo</option>
          <option value="-1">Faltó efectivo</option>
        </select>
      </Field>
      <Field label="Importe">
        <MoneyInput value={amount} onChange={setAmount} />
      </Field>
      <Field label="Motivo">
        <input
          required
          minLength={3}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          className={INPUT}
        />
      </Field>
    </FormDialog>
  );
}

export function ReconcileCashDialog({
  branchId,
  session,
  accounts,
  onClose,
  onDone,
}: DialogProps & { session: CashSessionView; accounts: SalesHistoryResponse['accounts'] }) {
  const declared = session.declaredCashCents ?? 0;
  const [cash, setCash] = useState((declared / 100).toFixed(2));
  const [deposit, setDeposit] = useState('');
  const [accountId, setAccountId] = useState('');
  const [note, setNote] = useState('');
  const counted = parseMoney(cash);
  return (
    <FormDialog
      title={`Conciliar ${session.registerName}`}
      submitLabel="Conciliar"
      onClose={onClose}
      onSubmit={async () => {
        const depositCents = deposit.trim()
          ? requireMoney(parseMoney(deposit), 'el depósito', true)
          : 0;
        if (depositCents > 0 && !accountId) {
          throw new Error('Elige la cuenta que recibe el depósito.');
        }
        await suiteApi.reconcileSession(branchId, session.id, {
          cashCents: requireMoney(counted, 'el efectivo que contaste', true),
          depositCents,
          depositAccountId: depositCents > 0 ? accountId : null,
          note: note.trim(),
        });
        await onDone('Corte conciliado.');
      }}
    >
      <Facts
        rows={[
          ['Según el sistema', formatMxn(session.expectedCashCents ?? 0)],
          ['Contó quien cerró', formatMxn(declared)],
          counted !== null && [
            'Diferencia con el sistema',
            signed(counted - (session.expectedCashCents ?? 0)),
          ],
        ]}
      />
      <Field label="Efectivo que contaste tú">
        <MoneyInput value={cash} onChange={setCash} />
      </Field>
      <Field
        label="Depósito (opcional)"
        hint="Lo que sacas del corte para llevar al banco o a la caja fuerte."
      >
        <MoneyInput value={deposit} onChange={setDeposit} required={false} />
      </Field>
      {deposit.trim() && (
        <Field label="Cuenta que lo recibe">
          <select
            required
            value={accountId}
            onChange={(e) => setAccountId(e.target.value)}
            className={INPUT}
          >
            <option value="">Elige una cuenta</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </Field>
      )}
      <Field label="Nota (opcional)">
        <input value={note} onChange={(e) => setNote(e.target.value)} className={INPUT} />
      </Field>
    </FormDialog>
  );
}
