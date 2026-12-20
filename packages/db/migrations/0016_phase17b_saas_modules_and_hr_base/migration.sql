-- Fase 17B · Catálogo modular SaaS V2, Complementos/Excepciones y RH Base (Expedientes, Patrones y Documentos Privados)
-- Migración estrictamente aditiva (Expand/Contract) con Row Level Security (RLS) por organization_id.

CREATE TABLE IF NOT EXISTS saas_module_catalog (
  module_key TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  category TEXT NOT NULL,
  depends_on JSONB NOT NULL DEFAULT '[]'::jsonb,
  description TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS saas_org_module_entitlements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  branch_id UUID NULL REFERENCES branches(id) ON DELETE CASCADE,
  module_key TEXT NOT NULL REFERENCES saas_module_catalog(module_key) ON DELETE RESTRICT,
  source TEXT NOT NULL CHECK (source IN ('plan', 'addon', 'exception')),
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  expires_at TIMESTAMPTZ NULL,
  monthly_addon_price_cents INTEGER NOT NULL DEFAULT 0,
  consent_recorded BOOLEAN NOT NULL DEFAULT FALSE,
  reason TEXT NOT NULL DEFAULT '',
  updated_by TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, branch_id, module_key)
);

CREATE INDEX IF NOT EXISTS idx_saas_entitlements_org ON saas_org_module_entitlements (organization_id, module_key);

CREATE TABLE IF NOT EXISTS hr_employers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  legal_name TEXT NOT NULL,
  rfc TEXT NOT NULL,
  imss_registry_number TEXT NOT NULL DEFAULT '',
  state_code TEXT NOT NULL DEFAULT 'SIN',
  isn_rate_percent NUMERIC(5, 2) NOT NULL DEFAULT 3.00,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, rfc)
);

CREATE TABLE IF NOT EXISTS hr_people (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  membership_id UUID NULL REFERENCES memberships(id) ON DELETE SET NULL,
  full_name TEXT NOT NULL,
  email TEXT NULL,
  phone TEXT NULL,
  photo_url TEXT NULL,
  birth_date DATE NULL,
  emergency_contact_json JSONB NULL,
  curp_encrypted TEXT NULL,
  rfc_encrypted TEXT NULL,
  nss_encrypted TEXT NULL,
  bank_name TEXT NOT NULL DEFAULT '',
  bank_clabe_encrypted TEXT NULL,
  retention_days INTEGER NOT NULL DEFAULT 1825,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_hr_people_org ON hr_people (organization_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_hr_people_org_membership
  ON hr_people (organization_id, membership_id) WHERE membership_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS hr_employments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  branch_id UUID NOT NULL REFERENCES branches(id) ON DELETE RESTRICT,
  employer_id UUID NULL REFERENCES hr_employers(id) ON DELETE SET NULL,
  person_id UUID NOT NULL REFERENCES hr_people(id) ON DELETE CASCADE,
  employee_code TEXT NOT NULL,
  department TEXT NOT NULL DEFAULT 'Operación',
  position TEXT NOT NULL DEFAULT 'Colaborador',
  contract_type TEXT NOT NULL DEFAULT 'indeterminado',
  hire_date DATE NOT NULL,
  status TEXT NOT NULL DEFAULT 'activo' CHECK (status IN ('activo', 'baja', 'reingreso')),
  termination_date DATE NULL,
  termination_reason TEXT NULL,
  rehire_count INTEGER NOT NULL DEFAULT 0,
  daily_salary_cents INTEGER NOT NULL DEFAULT 0,
  monthly_salary_cents INTEGER NOT NULL DEFAULT 0,
  pay_frequency TEXT NOT NULL DEFAULT 'quincenal',
  assigned_branch_ids UUID[] NOT NULL DEFAULT ARRAY[]::UUID[],
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, employee_code)
);

CREATE INDEX IF NOT EXISTS idx_hr_employments_org_branch ON hr_employments (organization_id, branch_id, status);

CREATE TABLE IF NOT EXISTS hr_salary_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  employment_id UUID NOT NULL REFERENCES hr_employments(id) ON DELETE CASCADE,
  daily_salary_cents INTEGER NOT NULL,
  monthly_salary_cents INTEGER NOT NULL,
  sbc_daily_cents INTEGER NOT NULL DEFAULT 0,
  pay_frequency TEXT NOT NULL DEFAULT 'quincenal',
  effective_date DATE NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  authorized_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS hr_employee_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  branch_id UUID NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  employment_id UUID NOT NULL REFERENCES hr_employments(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  file_name TEXT NOT NULL,
  mime_type TEXT NOT NULL DEFAULT 'application/pdf',
  storage_ref_encrypted TEXT NULL,
  expires_at DATE NULL,
  uploaded_by TEXT NOT NULL,
  uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS hr_document_access_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  branch_id UUID NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  document_id UUID NOT NULL REFERENCES hr_employee_documents(id) ON DELETE CASCADE,
  employment_id UUID NOT NULL REFERENCES hr_employments(id) ON DELETE CASCADE,
  actor_user_id TEXT NOT NULL,
  actor_name TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('uploaded', 'temporary_link_issued', 'downloaded', 'deleted')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Row Level Security (RLS) multiempresa estricto
ALTER TABLE saas_org_module_entitlements ENABLE ROW LEVEL SECURITY;
ALTER TABLE hr_employers ENABLE ROW LEVEL SECURITY;
ALTER TABLE hr_people ENABLE ROW LEVEL SECURITY;
ALTER TABLE hr_employments ENABLE ROW LEVEL SECURITY;
ALTER TABLE hr_salary_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE hr_employee_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE hr_document_access_log ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'saas_org_module_entitlements',
    'hr_employers',
    'hr_people',
    'hr_employments',
    'hr_salary_history',
    'hr_employee_documents',
    'hr_document_access_log'
  ]
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', tbl);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I USING (organization_id::text = current_setting(''app.current_org_id'', true))',
      tbl
    );
  END LOOP;
END $$;
