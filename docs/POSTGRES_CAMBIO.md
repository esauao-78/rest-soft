# Pasar los datos de la API a Postgres

La API guarda hoy en un archivo del volumen (`/app/apps/api/.data/mesa-norte-store.json`).
Con esta versión, si existe `DATABASE_URL`, guarda en Postgres. En el primer arranque copia
el archivo, compara todo y solo entonces empieza a atender. El archivo no se modifica.

## Antes (con el restaurante cerrado y las cajas cortadas)

1. **Respaldo.** EasyPanel → servicio **api** → Console:
   `cp /app/apps/api/.data/mesa-norte-store.json /app/apps/api/.data/respaldo-antes-postgres.json`
   Descarga además una copia fuera del VPS.
2. **Postgres con volumen propio** en `/var/lib/postgresql/data` y respaldos programados,
   de preferencia fuera del VPS. Sin puerto público.
3. **Variable `DATABASE_URL`** en **api**, con el host interno del servicio Postgres:
   `postgres://USUARIO:CLAVE@HOST_INTERNO:5432/BASE`. Si la clave tiene símbolos como
   `@ : / #`, usa una sin símbolos o codifícala para URL.
4. **Una sola réplica** de **api**.

## Cambio

1. Nadie debe usar la app: lo que se registre durante el despliegue en la versión anterior no se copia.
2. Desplegar **api**.
3. En los registros debe aparecer:
   `[datos] Archivo copiado a Postgres y verificado: … filas, … empresas, … pedidos, … pagos.`
4. Abrir `/api/v1/health`: `storageMode` debe decir `postgres`.
5. Entrar y revisar pedidos, cortes y clientes; hacer una venta de prueba y reiniciar **api**.

## Si algo sale mal

| Registro | Qué hacer |
|---|---|
| `No hay conexión con Postgres` | Revisar `DATABASE_URL` y que Postgres esté encendido. |
| `Postgres está vacío y no existe …` | El volumen de datos no está montado. No continuar hasta montarlo. |
| `El archivo de datos … no se puede leer` | Restaurar un respaldo del archivo. |

`RESTIA_ALLOW_EMPTY_START=true` es solo para instalaciones nuevas, nunca para esta.

**Regresar al archivo:** si ya hubo ventas en Postgres, primero exportarlas en la consola de **api**:
`pnpm --filter @mesa-norte/api state:export .data/desde-postgres.json`.
Después apagar **api**, reemplazar `mesa-norte-store.json` por ese archivo, quitar `DATABASE_URL`
y volver a desplegar.

## Cómo funciona

- Cada pedido, pago o cliente es una fila de `restia_state`; se escriben solo las que cambian.
- La API responde hasta que Postgres confirma. Si falla, responde error 503, descarta el cambio
  y se recupera sola cuando Postgres vuelve.
- Si arranca otra copia de la API, la anterior queda bloqueada (503) en su siguiente guardado.
- Pruebas con Postgres real: `TEST_DATABASE_URL=postgres://…/algo_test pnpm --filter @mesa-norte/api test`
  (borra las tablas de esa base; el nombre debe terminar en `_test`).
