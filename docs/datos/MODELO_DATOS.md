# Modelo de Datos · Fase 02 (Identidad, datos y aislamiento)

Este documento mantiene el diagrama entidad-relación, claves, índices y reglas de aislamiento multiempresa de **Mesa Norte** conforme a la sección 5 de [MAESTRO_RESTAURANTES.md](../../MAESTRO_RESTAURANTES.md).

## Diagrama Entidad-Relación

```mermaid
erDiagram
    organizations ||--o{ branches : tiene
    organizations ||--o{ memberships : agrupa
    organizations ||--o{ invitations : emite
    organizations ||--o| onboarding_progress : registra
    organizations ||--o{ audit_log : audita
    users ||--o{ memberships : pertenece
    memberships ||--o{ branch_roles : delimita
    branches ||--o{ branch_roles : autoriza
    branches ||--o{ areas : divide
    areas ||--o{ dining_tables : contiene
```

## Invariantes de seguridad y aislamiento

1. **Una organización = una empresa:** `organizations.external_org_id` enlaza 1:1 con Clerk Organizations.
2. **Claves foráneas compuestas `(organization_id, id)`:** Impiden que una sucursal, área, mesa o rol de la empresa A referencie registros de la empresa B incluso a nivel SQL.
3. **Unicidad por zona:** `UNIQUE (organization_id, area_id, number)` permite que la Empresa A y la Empresa B tengan mesas con el mismo número (`1, 2, 3...`) completamente aisladas.
4. **Row-Level Security (RLS):** Activada en todas las tablas multiempresa mediante `current_setting('app.current_org_id', true)` asignado por transacción con el rol sin privilegios `mesa_norte_app`.
5. **Auditoría inmutable:** Toda invitación, cambio de rol, revocación de acceso, cambio de alta guiada o modificación de sala/mesa registra `actor_user_id`, `organization_id`, `branch_id`, `action`, `target_type`, `target_id` y `reason`, sin guardar secretos ni tokens.
