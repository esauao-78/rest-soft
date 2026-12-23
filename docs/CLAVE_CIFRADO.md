# Activar tu propia clave de cifrado

La app cifra datos delicados: CURP, RFC, NSS y CLABE del personal, y las credenciales de cobro.
Sin una clave tuya usa una de respaldo que está escrita en el código, así que cualquiera que
vea el repositorio la conoce.

Al agregar `APP_ENCRYPTION_KEY`, la API vuelve a cifrar sola lo ya guardado la próxima vez que
arranca. No se pierde nada y no hay que volver a capturar datos.

## Pasos

1. **Respalda** los datos. En EasyPanel → servicio `api` → Consola:

   ```sh
   cp /app/apps/api/.data/mesa-norte-store.json /app/apps/api/.data/respaldo-antes-clave.json
   ```

2. **Crea la clave** en esa misma consola:

   ```sh
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```

3. **Guárdala en tu gestor de contraseñas** antes de seguir. Si se pierde, esos datos no se
   pueden recuperar. No la envíes por chat ni la subas a GitHub.

4. En `api` → **Entorno**, agrega la línea y vuelve a desplegar:

   ```
   APP_ENCRYPTION_KEY=la-clave-que-copiaste
   ```

   Solo va en `api`, no en `web`.

5. Revisa los **Registros** de `api`. Debe aparecer:

   ```
   [cifrado] Clave propia activa. Datos protegidos: 12 (recifrados ahora: 12).
   ```

   El número depende de lo que tengas guardado; puede ser 0.

6. Cuando confirmes que todo funciona, borra `respaldo-antes-clave.json`: sigue cifrado con la
   clave pública. Lo mismo aplica a cualquier respaldo anterior.

## Si algo sale mal

| Mensaje en Registros | Qué hacer |
|---|---|
| `Falta APP_ENCRYPTION_KEY` | La variable no está guardada en `api`. |
| `tiene menos de 32 caracteres y se ignoró` | Copia la clave completa. |
| `datos no se pueden leer` | La clave cambió. Pon otra vez la anterior; los datos siguen intactos. |

## Cambiar la clave más adelante

1. Pasa la clave actual a `APP_ENCRYPTION_KEY_PREVIOUS`.
2. Pon la nueva en `APP_ENCRYPTION_KEY` y despliega.
3. Espera a que termine el plazo de autofactura (72 horas, salvo que lo hayas cambiado) y borra
   `APP_ENCRYPTION_KEY_PREVIOUS`. Mientras exista, los tickets impresos con la clave anterior
   todavía sirven para facturar.

## Otras variables

- Si ya tenías `HR_DATA_ENCRYPTION_KEY`, `PAYMENT_CFDI_ENCRYPTION_KEY` o `SELF_INVOICE_TOKEN_KEY`,
  no las borres hasta terminar el primer arranque con la clave nueva y el plazo de autofactura.
- `AUTH_TOKEN_SECRET` es otra cosa: firma las sesiones. No la cambies aquí.
- `BACKUP_ENCRYPTION_KEY` cifra las copias que hace `backup-encrypted.sh`. Tampoco cambia.
