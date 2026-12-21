# Conexión real PostgreSQL 16 + Redis 7 en EasyPanel

- **Adaptador:** [postgres-redis.service.ts](../../apps/api/src/store/postgres-redis.service.ts)
- **Endpoint de verificación:** `GET /api/v1/health/infra`
- **Migraciones SQL con RLS listas:** `packages/db/migrations/0014` a `0033`

## Variables de entorno en EasyPanel (servicio `api`)
```env
DATABASE_URL=postgres://USUARIO:PASSWORD@HOST:5432/restia
REDIS_URL=redis://HOST:6379
```

## Comportamiento seguro
- **Con `DATABASE_URL` y `REDIS_URL` configurados:** se conecta a PostgreSQL (`pg.Pool`) y Redis (`ioredis`) reales. `GET /api/v1/health/infra` reportará `status: "connected"`.
- **Sin variables (local / pruebas):** opera automáticamente en modo `fallback_json` sin romper el arranque ni las 56 pruebas automatizadas.
