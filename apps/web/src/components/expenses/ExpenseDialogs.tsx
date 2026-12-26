'use client';

import { useState } from 'react';
import {
  EXPENSE_DOCUMENT_LABELS,
  PAYMENT_METHOD_LABELS,
  formatMxn,
  type ExpenseDocumentType,
  type ExpensePaymentInput,
  type ExpenseRow,
  type ExpensesResponse,
  type PaymentMethod,
  type SaveExpenseInput,
} from '@mesa-norte/contracts';
import { suiteApi } from '@/lib/suite-api';
import { parseMoney, todayIso } from '@/lib/suite';
import {
  DateField,
  Field,
  FormDialog,
  INPUT,
  MoneyInput,
  Notice,
  Toggle,
  requireMoney,
} from '@/components/suite/kit';
import { CategoryOptions } from './CategoryOptions';

interface DialogProps {
  branchId: string;
  data: ExpensesResponse;
  onClose: () => void;
  onDone: (message: string) => Promise<void>;
}

const pesos = (cents: number) => (cents ? (cents / 100).toFixed(2) : '');
const CASH_PREFIX = 'caja:';

/** De dónde salió el dinero: una caja abierta o una cuenta */
function usePayment(data: ExpensesResponse, row: ExpenseRow | null) {
  const paidRow = row?.status === 'pagado' ? row : null;
  const [paidOn, setPaidOn] = useState(paidRow?.paidOn ?? data.today);
  const [method, setMethod] = useState<PaymentMethod>(paidRow?.paymentMethod ?? 'transferencia');
  const [source, setSource] = useState(
    paidRow?.cashSessionId
      ? `${CASH_PREFIX}${paidRow.cashSessionId}`
      : (paidRow?.bankAccountId ?? ''),
  );
  const fromDrawer = source.startsWith(CASH_PREFIX);
  const value = (): ExpensePaymentInput => {
    if (!source) throw new Error('Elige de qué caja o cuenta salió el dinero.');
    return {
      paidOn,
      paymentMethod: fromDrawer ? 'efectivo' : method,
      cashSessionId: fromDrawer ? source.slice(CASH_PREFIX.length) : null,
      bankAccountId: fromDrawer ? null : source,
    };
  };
  const sessions = [
    ...data.openSessions,
    // Un gasto ya pagado con un corte cerrado conserva ese corte
    ...(paidRow?.cashSessionId && !data.openSessions.some((s) => s.id === paidRow.cashSessionId)
      ? [{ id: paidRow.cashSessionId, registerName: `${paidRow.registerName ?? 'Caja'} (corte cerrado)` }]
      : []),
  ];
  const fields = (
    <>
      <Field label="¿De dónde salió el dinero?">
        <select
          required
          value={source}
          onChange={(e) => setSource(e.target.value)}
          className={INPUT}
        >
          <option value="">Elige caja o cuenta</option>
          {sessions.length > 0 && (
            <optgroup label="Cajas">
              {sessions.map((s) => (
                <option key={s.id} value={`${CASH_PREFIX}${s.id}`}>
                  {s.registerName}
                </option>
              ))}
            </optgroup>
          )}
          <optgroup label="Cuentas">
            {data.accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </optgroup>
        </select>
      </Field>
      {!fromDrawer && (
        <div className="grid grid-cols-2 gap-3">
          <DateField label="Fecha de pago" value={paidOn} onChange={setPaidOn} />
          <Field label="Medio de pago">
            <select
              value={method}
              onChange={(e) => setMethod(e.target.value as PaymentMethod)}
              className={INPUT}
            >
              {Object.entries(PAYMENT_METHOD_LABELS).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
        </div>
      )}
    </>
  );
  return { value, fields };
}

export function ExpenseDialog({
  branchId,
  data,
  row,
  onClose,
  onDone,
}: DialogProps & { row: ExpenseRow | null }) {
  const [description, setDescription] = useState(row?.description ?? '');
  const [amount, setAmount] = useState(pesos(row?.amountCents ?? 0));
  const [tax, setTax] = useState(pesos(row?.taxCents ?? 0));
  const [categoryId, setCategoryId] = useState(row?.categoryId ?? '');
  const [date, setDate] = useState(row?.date ?? data.today);
  const [dueDate, setDueDate] = useState(row?.dueDate ?? data.today);
  const [supplier, setSupplier] = useState(row?.supplierName ?? '');
  const [documentType, setDocumentType] = useState<ExpenseDocumentType>(
    row?.documentType ?? 'sin_comprobante',
  );
  const [documentRef, setDocumentRef] = useState(row?.documentRef ?? '');
  const [recurring, setRecurring] = useState(row?.isRecurring ?? false);
  const [recurrence, setRecurrence] =
    useState<NonNullable<SaveExpenseInput['recurrencePeriod']>>('mensual');
  const [isPaid, setIsPaid] = useState(row ? row.status === 'pagado' : true);
  const payment = usePayment(data, row);
  return (
    <FormDialog
      title={row ? 'Editar gasto' : 'Nuevo gasto'}
      submitLabel={row ? 'Guardar cambios' : 'Guardar gasto'}
      onClose={onClose}
      onSubmit={async () => {
        const amountCents = requireMoney(parseMoney(amount), 'el importe');
        const taxCents =
          documentType === 'factura' && tax.trim()
            ? requireMoney(parseMoney(tax), 'el IVA', true)
            : 0;
        const name = supplier.trim();
        await suiteApi.saveExpense(branchId, row?.id ?? null, {
          description: description.trim(),
          amountCents,
          taxCents,
          categoryId,
          expenseDate: date,
          dueDate: isPaid ? date : dueDate,
          supplierId:
            data.suppliers.find((s) => s.name.toLowerCase() === name.toLowerCase())?.id ?? null,
          supplierName: name || null,
          documentType,
          documentRef: documentRef.trim() || null,
          isRecurring: recurring,
          ...(recurring ? { recurrencePeriod: recurrence } : {}),
          payment: isPaid ? payment.value() : null,
        });
        await onDone(row ? 'Gasto actualizado.' : 'Gasto guardado.');
      }}
    >
      <Field label="Descripción">
        <input
          required
          minLength={2}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Recibo de luz, gas, publicidad…"
          className={INPUT}
        />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Importe total">
          <MoneyInput value={amount} onChange={setAmount} />
        </Field>
        <DateField label="Fecha del gasto" value={date} onChange={setDate} />
      </div>
      <Field label="Categoría">
        <select
          required
          value={categoryId}
          onChange={(e) => setCategoryId(e.target.value)}
          className={INPUT}
        >
          <option value="">Elige una categoría</option>
          <CategoryOptions categories={data.categories} keepId={row?.categoryId} />
        </select>
      </Field>
      <Field label="Proveedor (opcional)">
        <input
          list="gasto-proveedores"
          value={supplier}
          onChange={(e) => setSupplier(e.target.value)}
          className={INPUT}
        />
        <datalist id="gasto-proveedores">
          {data.suppliers.map((s) => (
            <option key={s.id} value={s.name} />
          ))}
        </datalist>
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Comprobante">
          <select
            value={documentType}
            onChange={(e) => {
              const next = e.target.value as ExpenseDocumentType;
              setDocumentType(next);
              const cents = parseMoney(amount);
              if (next === 'factura' && !tax && cents) setTax(pesos(cents - Math.round(cents / 1.16)));
            }}
            className={INPUT}
          >
            {Object.entries(EXPENSE_DOCUMENT_LABELS).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </Field>
        {documentType !== 'sin_comprobante' && (
          <Field label="Folio (opcional)">
            <input
              value={documentRef}
              onChange={(e) => setDocumentRef(e.target.value)}
              className={INPUT}
            />
          </Field>
        )}
      </div>
      {documentType === 'factura' && (
        <Field label="IVA de la factura" hint="Ya incluido en el importe total.">
          <MoneyInput value={tax} onChange={setTax} required={false} />
        </Field>
      )}
      <Field label="Estado del pago">
        <select
          value={isPaid ? 'si' : 'no'}
          onChange={(e) => setIsPaid(e.target.value === 'si')}
          className={INPUT}
        >
          <option value="si">Ya está pagado</option>
          <option value="no">Pendiente de pago</option>
        </select>
      </Field>
      {isPaid ? (
        payment.fields
      ) : (
        <DateField label="Fecha de vencimiento" value={dueDate} onChange={setDueDate} />
      )}
      <Toggle label="Es un gasto que se repite" checked={recurring} onChange={setRecurring} />
      {recurring && (
        <Field label="Cada cuánto">
          <select
            value={recurrence}
            onChange={(e) => setRecurrence(e.target.value as typeof recurrence)}
            className={INPUT}
          >
            <option value="semanal">Cada semana</option>
            <option value="quincenal">Cada quincena</option>
            <option value="mensual">Cada mes</option>
          </select>
        </Field>
      )}
    </FormDialog>
  );
}

export function PayExpenseDialog({
  branchId,
  data,
  row,
  onClose,
  onDone,
}: DialogProps & { row: ExpenseRow }) {
  const payment = usePayment(data, null);
  // Compras a crédito y cuentas por pagar se liquidan desde una cuenta
  const [accountId, setAccountId] = useState('');
  const [paidOn, setPaidOn] = useState(data.today);
  return (
    <FormDialog
      title={`Pagar ${formatMxn(row.amountCents - row.paidCents)}`}
      submitLabel="Registrar pago"
      onClose={onClose}
      onSubmit={async () => {
        if (row.payableId) {
          await suiteApi.payPayable(branchId, row.payableId, { bankAccountId: accountId, paidOn });
        } else {
          await suiteApi.payExpense(branchId, row.id, payment.value());
        }
        await onDone('Pago registrado.');
      }}
    >
      <p className="text-sm text-[#48606A]">{row.description}</p>
      {row.payableId ? (
        <>
          <Field label="Cuenta que paga">
            <select
              required
              value={accountId}
              onChange={(e) => setAccountId(e.target.value)}
              className={INPUT}
            >
              <option value="">Elige una cuenta</option>
              {data.accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </Field>
          <DateField label="Fecha de pago" value={paidOn} onChange={setPaidOn} />
        </>
      ) : (
        payment.fields
      )}
    </FormDialog>
  );
}

const TEMPLATE =
  'fecha,descripción,categoría,proveedor,importe,estado,vencimiento\r\n';

export function ImportExpensesDialog({ branchId, data, onClose, onDone }: DialogProps) {
  const [csv, setCsv] = useState('');
  const [fileName, setFileName] = useState('');
  const [accountId, setAccountId] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  return (
    <FormDialog
      title="Importar gastos"
      submitLabel="Importar"
      onClose={onClose}
      onSubmit={async () => {
        if (!csv.trim()) throw new Error('Elige un archivo CSV.');
        const result = await suiteApi.importExpenses(branchId, csv, accountId || null);
        const summary = `${result.imported} ${result.imported === 1 ? 'gasto importado' : 'gastos importados'}${
          result.duplicates ? `, ${result.duplicates} ya estaban` : ''
        }.`;
        await onDone(summary);
        if (result.errors.length > 0) {
          setErrors(result.errors);
          throw new Error(`${summary} Corrige estos renglones y vuelve a subir el archivo.`);
        }
      }}
    >
      <p className="text-sm text-[#48606A]">
        Sube un CSV con las columnas fecha, descripción, categoría, proveedor, importe, estado
        (pagado o pendiente) y vencimiento.{' '}
        <a
          href={`data:text/csv;charset=utf-8,%EF%BB%BF${encodeURIComponent(
            `${TEMPLATE}${todayIso()},Recibo de luz,Luz,CFE,850.00,pendiente,${todayIso()}\r\n`,
          )}`}
          download="plantilla-gastos.csv"
          className="font-semibold text-[#134B9A] underline"
        >
          Descargar plantilla
        </a>
      </p>
      <Field label="Archivo CSV">
        <input
          type="file"
          accept=".csv,text/csv"
          onChange={(e) => {
            const file = e.target.files?.[0];
            setErrors([]);
            setFileName(file?.name ?? '');
            if (file) void file.text().then(setCsv);
            else setCsv('');
          }}
          className="block w-full text-sm file:mr-3 file:min-h-[44px] file:rounded-lg file:border file:border-solid file:border-[#C3CDD2] file:bg-white file:px-4 file:font-semibold"
        />
      </Field>
      {fileName && (
        <p className="text-sm text-[#48606A]">
          {csv.split(/\r?\n/).filter((line) => line.trim()).length} renglones en {fileName}
        </p>
      )}
      <Field label="Cuenta con la que se pagaron" hint="Solo si el archivo trae gastos pagados.">
        <select
          value={accountId}
          onChange={(e) => setAccountId(e.target.value)}
          className={INPUT}
        >
          <option value="">Ninguna</option>
          {data.accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
      </Field>
      {errors.length > 0 && (
        <Notice kind="warn">
          <ul className="space-y-1">
            {errors.slice(0, 10).map((text) => (
              <li key={text}>{text}</li>
            ))}
            {errors.length > 10 && <li>Y {errors.length - 10} más.</li>}
          </ul>
        </Notice>
      )}
    </FormDialog>
  );
}
