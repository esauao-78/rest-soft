import * as fs from 'node:fs';
import * as path from 'node:path';
import { readStateSnapshot } from './postgres-state';
import { createStatePool } from './state-persistence';

/** Copia los datos de Postgres a un archivo JSON con el mismo formato del archivo local. */
async function main() {
  const target = process.argv[2];
  const url = process.env.DATABASE_URL?.trim();
  if (!target || !url) throw new Error('Uso: DATABASE_URL=… state:export <archivo.json>');
  const pool = createStatePool(url);
  try {
    const state = await readStateSnapshot(pool);
    if (Object.keys(state).length === 0) throw new Error('Postgres no tiene datos.');
    const file = path.resolve(process.cwd(), target);
    // 'wx' evita sobrescribir un respaldo existente
    fs.writeFileSync(file, JSON.stringify(state, null, 2), { encoding: 'utf8', flag: 'wx', mode: 0o600 });
    console.log(`Respaldo creado: ${file}`);
  } finally {
    await pool.end();
  }
}

main().catch((err: Error) => {
  console.error(err.message);
  process.exitCode = 1;
});
