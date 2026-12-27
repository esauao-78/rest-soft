import {
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import type { BackupFile } from '@mesa-norte/contracts';
import { TenantStoreService } from '../store/tenant-store.service';

const DAY_MS = 86_400_000;
const CHECK_MS = 3_600_000;
const KEEP = 14;
const NAME = /^respaldo-[\dT-]+Z\.json\.gz$/;

/** Copia completa de los datos en el volumen del servidor: una diaria y las que pida la plataforma */
@Injectable()
export class BackupsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(BackupsService.name);
  private timer: NodeJS.Timeout | null = null;
  readonly dir = path.resolve(process.cwd(), '.data', 'backups');

  constructor(@Inject(TenantStoreService) private readonly store: TenantStoreService) {}

  onModuleInit(): void {
    if (process.env.NODE_ENV === 'test' || process.env.VITEST) return;
    this.createIfDue();
    this.timer = setInterval(() => this.createIfDue(), CHECK_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  list(dir = this.dir): BackupFile[] {
    if (!fs.existsSync(dir)) return [];
    return fs
      .readdirSync(dir)
      .filter((name) => NAME.test(name))
      .map((name) => {
        const stat = fs.statSync(path.join(dir, name));
        return { name, sizeBytes: stat.size, createdAt: stat.mtime.toISOString() };
      })
      .sort((a, b) => b.name.localeCompare(a.name));
  }

  /** Guarda la copia, la vuelve a leer para comprobarla y borra las más viejas */
  create(dir = this.dir): BackupFile {
    const db = this.store.getRawDatabase();
    const name = `respaldo-${new Date().toISOString().replace(/[:.]/g, '-')}.json.gz`;
    const file = path.join(dir, name);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(`${file}.tmp`, gzipSync(JSON.stringify(db)), { mode: 0o600 });
    const copy = JSON.parse(gunzipSync(fs.readFileSync(`${file}.tmp`)).toString('utf8')) as typeof db;
    if (copy.organizations?.length !== db.organizations.length) {
      fs.rmSync(`${file}.tmp`);
      throw new Error('La copia no coincide con los datos.');
    }
    fs.renameSync(`${file}.tmp`, file);
    this.list(dir)
      .slice(KEEP)
      .forEach((old) => fs.rmSync(path.join(dir, old.name)));
    return this.list(dir).find((b) => b.name === name)!;
  }

  read(name: string, dir = this.dir): Buffer {
    const file = path.join(dir, name);
    if (!NAME.test(name) || !fs.existsSync(file)) {
      throw new NotFoundException('Ese respaldo ya no existe.');
    }
    return fs.readFileSync(file);
  }

  private createIfDue(): void {
    const last = this.list()[0];
    if (last && Date.now() - Date.parse(last.createdAt) < DAY_MS) return;
    try {
      this.create();
    } catch (err) {
      this.logger.error(`No se pudo crear el respaldo diario: ${(err as Error).message}`);
    }
  }
}
