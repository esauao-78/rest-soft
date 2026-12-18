-- Fase 09 · Gastos, finanzas y reportes
-- Gastos con vencimientos y comprobantes privados, CxC/CxP, bancos, traspasos internos,
-- conciliación bancaria con deduplicación por external_hash y políticas RLS.

CREATE TABLE IF NOT EXISTS finance_bank_accounts (
  organization_id TEXT NOT NULL,
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  bank_name TEXT NOT NULL,
  last4 TEXT NOT NULL DEFAULT '',
  balance_cents INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (organization_id, id)
);

CREATE TABLE IF NOT EXISTS finance_expenses (
  organization_id TEXT NOT NULL,
  id TEXT NOT NULL,
  branch_id TEXT NOT NULL,
  category TEXT NOT NULL,
  description TEXT NOT NULL,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  due_date DATE NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pendiente', 'pagado', 'vencido')),
  is_recurring BOOLEAN NOT NULL DEFAULT FALSE,
  recurrence_period TEXT,
  is_operating BOOLEAN NOT NULL DEFAULT TRUE,
  private_receipt_ref TEXT,
  bank_account_id TEXT,
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (organization_id, id)
);

CREATE TABLE IF NOT EXISTS finance_ar_ap (
  organization_id TEXT NOT NULL,
  id TEXT NOT NULL,
  branch_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('por_cobrar', 'por_pagar')),
  counterparty TEXT NOT NULL,
  description TEXT NOT NULL,
  due_date DATE NOT NULL,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  settled_cents INTEGER NOT NULL DEFAULT 0 CHECK (settled_cents >= 0),
  status TEXT NOT NULL CHECK (status IN ('pendiente', 'parcial', 'liquidado')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (organization_id, id)
);

CREATE TABLE IF NOT EXISTS finance_bank_movements (
  organization_id TEXT NOT NULL,
  id TEXT NOT NULL,
  branch_id TEXT,
  bank_account_id TEXT NOT NULL,
  bank_account_name TEXT NOT NULL,
  type TEXT NOT NULL,
  amount_cents INTEGER NOT NULL,
  movement_date DATE NOT NULL,
  reference TEXT NOT NULL,
  description TEXT NOT NULL,
  reconciled BOOLEAN NOT NULL DEFAULT FALSE,
  external_hash TEXT,
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, bank_account_id)
    REFERENCES finance_bank_accounts (organization_id, id) ON DELETE RESTRICT
);

-- Impide duplicar movimientos al importar dos veces el mismo estado de cuenta bancario
CREATE UNIQUE INDEX IF NOT EXISTS uq_finance_bank_movements_dedup
  ON finance_bank_movements (organization_id, bank_account_id, external_hash)
  WHERE external_hash IS NOT NULL;

ALTER TABLE finance_bank_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE finance_expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE finance_ar_ap ENABLE ROW LEVEL SECURITY;
ALTER TABLE finance_bank_movements ENABLE ROW LEVEL SECURITY;

CREATE POLICY finance_bank_accounts_tenant_isolation ON finance_bank_accounts
  USING (organization_id = current_setting('app.current_organization_id', true));

CREATE POLICY finance_expenses_tenant_isolation ON finance_expenses
  USING (organization_id = current_setting('app.current_organization_id', true));

CREATE POLICY finance_ar_ap_tenant_isolation ON finance_ar_ap
  USING (organization_id = current_setting('app.current_organization_id', true));

CREATE POLICY finance_bank_movements_tenant_isolation ON finance_bank_movements
  USING (organization_id = current_setting('app.current_organization_id', true));
