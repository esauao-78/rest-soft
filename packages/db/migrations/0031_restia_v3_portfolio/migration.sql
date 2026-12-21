-- Fase 39: Cartera de clientes y proveedores (CxC / CxP) con pagos no aplicados (RLS).

CREATE TABLE IF NOT EXISTS portfolio_documents (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  direction TEXT NOT NULL CHECK (direction IN ('cxc', 'cxp')),
  counterparty_name TEXT NOT NULL,
  counterparty_rfc TEXT NOT NULL DEFAULT '',
  reference TEXT NOT NULL,
  issue_date DATE NOT NULL,
  due_date DATE NOT NULL,
  original_amount_cents INTEGER NOT NULL CHECK (original_amount_cents > 0),
  paid_amount_cents INTEGER NOT NULL DEFAULT 0,
  credit_notes_cents INTEGER NOT NULL DEFAULT 0,
  balance_cents INTEGER NOT NULL CHECK (balance_cents >= 0),
  credit_limit_cents INTEGER,
  status TEXT NOT NULL DEFAULT 'abierta',
  fiscal_uuid TEXT,
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS portfolio_unapplied_payments (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  direction TEXT NOT NULL CHECK (direction IN ('cxc', 'cxp')),
  counterparty_name TEXT NOT NULL,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  payment_date DATE NOT NULL,
  reference TEXT NOT NULL DEFAULT '',
  applied_to_document_id TEXT,
  status TEXT NOT NULL DEFAULT 'no_aplicado',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE portfolio_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE portfolio_unapplied_payments ENABLE ROW LEVEL SECURITY;

CREATE POLICY rls_portfolio_documents ON portfolio_documents
  USING (organization_id = current_setting('app.current_organization_id', true));
CREATE POLICY rls_portfolio_unapplied_payments ON portfolio_unapplied_payments
  USING (organization_id = current_setting('app.current_organization_id', true));
