-- Fase 06 · Caja y control de ventas
-- Sesiones de caja simultáneas por caja física, arqueo ciego, pagos mixtos/parciales,
-- tarjeta externa manual con referencia, propina separada de ventas, reembolsos y ajustes post-cierre.

CREATE TABLE IF NOT EXISTS cash_sessions (
  organization_id TEXT NOT NULL,
  id TEXT NOT NULL,
  branch_id TEXT NOT NULL,
  register_id TEXT NOT NULL,
  register_name TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('abierta', 'cerrada')),
  opening_float_cents INTEGER NOT NULL CHECK (opening_float_cents >= 0),
  opened_by TEXT NOT NULL,
  opened_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  closed_by TEXT,
  closed_at TIMESTAMPTZ,
  expected_cash_cents INTEGER,
  declared_cash_cents INTEGER,
  difference_cents INTEGER,
  close_note TEXT,
  PRIMARY KEY (organization_id, id)
);

-- Permite múltiples cajas abiertas simultáneamente en la misma sucursal,
-- pero impide abrir dos turnos simultáneos en la MISMA caja física.
CREATE UNIQUE INDEX IF NOT EXISTS uq_cash_sessions_open_register
  ON cash_sessions (organization_id, branch_id, register_id)
  WHERE status = 'abierta';

CREATE TABLE IF NOT EXISTS cash_movements (
  organization_id TEXT NOT NULL,
  id TEXT NOT NULL,
  branch_id TEXT NOT NULL,
  cash_session_id TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('ingreso', 'retiro', 'gasto_caja')),
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  reason TEXT NOT NULL,
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, cash_session_id)
    REFERENCES cash_sessions (organization_id, id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS order_payments (
  organization_id TEXT NOT NULL,
  id TEXT NOT NULL,
  branch_id TEXT NOT NULL,
  order_id TEXT NOT NULL,
  order_folio TEXT NOT NULL,
  cash_session_id TEXT NOT NULL,
  method TEXT NOT NULL CHECK (method IN ('efectivo', 'tarjeta_externa', 'transferencia')),
  confirmation_source TEXT NOT NULL CHECK (confirmation_source IN ('manual', 'automatica')),
  external_reference TEXT,
  amount_applied_cents INTEGER NOT NULL CHECK (amount_applied_cents > 0),
  tendered_cents INTEGER NOT NULL CHECK (tendered_cents >= 0),
  change_cents INTEGER NOT NULL CHECK (change_cents >= 0),
  tip_cents INTEGER NOT NULL DEFAULT 0 CHECK (tip_cents >= 0),
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, cash_session_id)
    REFERENCES cash_sessions (organization_id, id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS order_refunds (
  organization_id TEXT NOT NULL,
  id TEXT NOT NULL,
  branch_id TEXT NOT NULL,
  order_id TEXT NOT NULL,
  order_folio TEXT NOT NULL,
  cash_session_id TEXT NOT NULL,
  method TEXT NOT NULL CHECK (method IN ('efectivo', 'tarjeta_externa', 'transferencia')),
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  reason TEXT NOT NULL,
  authorized_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, cash_session_id)
    REFERENCES cash_sessions (organization_id, id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS cash_post_close_adjustments (
  organization_id TEXT NOT NULL,
  id TEXT NOT NULL,
  branch_id TEXT NOT NULL,
  cash_session_id TEXT NOT NULL,
  delta_cents INTEGER NOT NULL,
  reason TEXT NOT NULL,
  authorized_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, cash_session_id)
    REFERENCES cash_sessions (organization_id, id) ON DELETE RESTRICT
);

ALTER TABLE cash_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE cash_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE order_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE order_refunds ENABLE ROW LEVEL SECURITY;
ALTER TABLE cash_post_close_adjustments ENABLE ROW LEVEL SECURITY;

CREATE POLICY cash_sessions_tenant_isolation ON cash_sessions
  USING (organization_id = current_setting('app.current_organization_id', true));

CREATE POLICY cash_movements_tenant_isolation ON cash_movements
  USING (organization_id = current_setting('app.current_organization_id', true));

CREATE POLICY order_payments_tenant_isolation ON order_payments
  USING (organization_id = current_setting('app.current_organization_id', true));

CREATE POLICY order_refunds_tenant_isolation ON order_refunds
  USING (organization_id = current_setting('app.current_organization_id', true));

CREATE POLICY cash_post_close_adjustments_tenant_isolation ON cash_post_close_adjustments
  USING (organization_id = current_setting('app.current_organization_id', true));
