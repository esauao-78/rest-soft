-- Fase 37C: Ciclo fiscal avanzado, complementos de pago, notas de crédito,
-- flujo de cancelación/sustitución, nómina timbrada (sandbox) y libro de timbres con RLS.

CREATE TABLE IF NOT EXISTS fiscal_stamp_pools (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  entity_rfc TEXT NOT NULL,
  plan_code TEXT NOT NULL DEFAULT 'standard',
  available INTEGER NOT NULL DEFAULT 0 CHECK (available >= 0),
  reserved INTEGER NOT NULL DEFAULT 0 CHECK (reserved >= 0),
  consumed INTEGER NOT NULL DEFAULT 0 CHECK (consumed >= 0),
  expired INTEGER NOT NULL DEFAULT 0 CHECK (expired >= 0),
  provider_cost_cents INTEGER NOT NULL DEFAULT 0,
  sale_price_cents INTEGER NOT NULL DEFAULT 0,
  low_balance_threshold INTEGER NOT NULL DEFAULT 10,
  provider_reported_balance INTEGER,
  last_reconciled_at TIMESTAMPTZ,
  reconciled_by TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, entity_rfc)
);

CREATE TABLE IF NOT EXISTS fiscal_stamp_ledger (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  pool_id TEXT NOT NULL REFERENCES fiscal_stamp_pools(id),
  entity_rfc TEXT NOT NULL,
  kind TEXT NOT NULL,
  quantity INTEGER NOT NULL,
  delta_available INTEGER NOT NULL,
  delta_reserved INTEGER NOT NULL,
  delta_consumed INTEGER NOT NULL,
  balance_available_after INTEGER NOT NULL CHECK (balance_available_after >= 0),
  idempotency_key TEXT,
  commercial_folio TEXT,
  fiscal_series TEXT,
  reference_id TEXT,
  notes TEXT NOT NULL DEFAULT '',
  actor_name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_fiscal_stamp_ledger_idem
  ON fiscal_stamp_ledger (organization_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE TABLE IF NOT EXISTS fiscal_payment_complements (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  branch_id TEXT NOT NULL,
  origin_ref TEXT NOT NULL,
  origin_invoice_id TEXT,
  origin_uuid TEXT,
  installment_number INTEGER NOT NULL,
  total_operation_cents INTEGER NOT NULL CHECK (total_operation_cents > 0),
  previous_balance_cents INTEGER NOT NULL CHECK (previous_balance_cents >= 0),
  paid_amount_cents INTEGER NOT NULL CHECK (paid_amount_cents > 0),
  remaining_balance_cents INTEGER NOT NULL CHECK (remaining_balance_cents >= 0),
  payment_form TEXT NOT NULL,
  payment_date DATE NOT NULL,
  status TEXT NOT NULL,
  uuid TEXT,
  commercial_folio TEXT NOT NULL,
  fiscal_series TEXT NOT NULL,
  stamp_consumed_id TEXT,
  pac_message TEXT NOT NULL DEFAULT '',
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS fiscal_credit_notes (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  branch_id TEXT NOT NULL,
  origin_invoice_id TEXT,
  origin_uuid TEXT,
  recipient_rfc TEXT NOT NULL,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  reason TEXT NOT NULL,
  status TEXT NOT NULL,
  uuid TEXT,
  commercial_folio TEXT NOT NULL,
  fiscal_series TEXT NOT NULL,
  refund_money_executed BOOLEAN NOT NULL DEFAULT FALSE,
  accounting_reversal_executed BOOLEAN NOT NULL DEFAULT FALSE,
  stamp_consumed_id TEXT,
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS fiscal_cancellation_workflows (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  branch_id TEXT NOT NULL,
  invoice_id TEXT NOT NULL,
  uuid TEXT,
  reason TEXT NOT NULL,
  requires_receiver_acceptance BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL,
  replacement_uuid TEXT,
  action_cancel_cfdi BOOLEAN NOT NULL DEFAULT TRUE,
  action_refund_money BOOLEAN NOT NULL DEFAULT FALSE,
  action_reverse_accounting BOOLEAN NOT NULL DEFAULT FALSE,
  notes TEXT NOT NULL DEFAULT '',
  requested_by TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS fiscal_global_corrections (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  branch_id TEXT NOT NULL,
  global_invoice_id TEXT NOT NULL,
  global_uuid TEXT NOT NULL,
  order_id TEXT NOT NULL,
  order_folio TEXT NOT NULL,
  recipient_rfc TEXT NOT NULL,
  recipient_name TEXT NOT NULL,
  status TEXT NOT NULL,
  reason TEXT NOT NULL,
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS fiscal_payroll_stamps (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  branch_id TEXT NOT NULL,
  payroll_period_id TEXT NOT NULL,
  payroll_receipt_id TEXT NOT NULL,
  employee_name TEXT NOT NULL,
  net_pay_cents INTEGER NOT NULL,
  status TEXT NOT NULL,
  uuid TEXT,
  commercial_folio TEXT NOT NULL,
  fiscal_series TEXT NOT NULL,
  stamp_reservation_id TEXT,
  note TEXT NOT NULL DEFAULT '',
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, payroll_receipt_id)
);

ALTER TABLE fiscal_stamp_pools ENABLE ROW LEVEL SECURITY;
ALTER TABLE fiscal_stamp_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE fiscal_payment_complements ENABLE ROW LEVEL SECURITY;
ALTER TABLE fiscal_credit_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE fiscal_cancellation_workflows ENABLE ROW LEVEL SECURITY;
ALTER TABLE fiscal_global_corrections ENABLE ROW LEVEL SECURITY;
ALTER TABLE fiscal_payroll_stamps ENABLE ROW LEVEL SECURITY;

CREATE POLICY rls_fiscal_stamp_pools ON fiscal_stamp_pools
  USING (organization_id = current_setting('app.current_organization_id', true));
CREATE POLICY rls_fiscal_stamp_ledger ON fiscal_stamp_ledger
  USING (organization_id = current_setting('app.current_organization_id', true));
CREATE POLICY rls_fiscal_payment_complements ON fiscal_payment_complements
  USING (organization_id = current_setting('app.current_organization_id', true));
CREATE POLICY rls_fiscal_credit_notes ON fiscal_credit_notes
  USING (organization_id = current_setting('app.current_organization_id', true));
CREATE POLICY rls_fiscal_cancellation_workflows ON fiscal_cancellation_workflows
  USING (organization_id = current_setting('app.current_organization_id', true));
CREATE POLICY rls_fiscal_global_corrections ON fiscal_global_corrections
  USING (organization_id = current_setting('app.current_organization_id', true));
CREATE POLICY rls_fiscal_payroll_stamps ON fiscal_payroll_stamps
  USING (organization_id = current_setting('app.current_organization_id', true));
