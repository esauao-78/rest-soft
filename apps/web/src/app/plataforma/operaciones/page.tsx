'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { DatabaseBackup, Download } from 'lucide-react';
import type { BackupFile } from '@mesa-norte/contracts';
import { BUTTON, DataTable, HEADER_LINK, Notice, SuiteShell } from '@/components/suite/kit';
import { apiClient } from '@/lib/api-client';
import { PLATFORM_TOKEN_KEY } from '@/lib/platform-token';

const when = (iso: string) =>
  new Date(iso).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' });
const size = (bytes: number) =>
  bytes < 1_048_576
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / 1_048_576).toFixed(1)} MB`;

export default function RespaldosPage() {
  const [token, setToken] = useState<string | null>(null);
  const [backups, setBackups] = useState<BackupFile[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  const run = useCallback(async (action: () => Promise<string | void>) => {
    setBusy(true);
    setMessage(null);
    try {
      const text = await action();
      if (text) setMessage({ kind: 'ok', text });
    } catch (err) {
      setMessage({
        kind: 'error',
        text: err instanceof Error ? err.message : 'No se pudo completar. Intenta de nuevo.',
      });
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    const saved = window.sessionStorage.getItem(PLATFORM_TOKEN_KEY);
    setToken(saved);
    if (saved) void run(async () => setBackups((await apiClient.getBackups(saved)).backups));
  }, [run]);

  const create = () =>
    run(async () => {
      if (!token) return;
      await apiClient.createBackup(token);
      setBackups((await apiClient.getBackups(token)).backups);
      return 'Respaldo creado y comprobado. Descárgalo para guardarlo fuera del servidor.';
    });

  const download = (name: string) =>
    run(async () => {
      if (!token) return;
      const url = URL.createObjectURL(await apiClient.downloadBackup(token, name));
      const link = document.createElement('a');
      link.href = url;
      link.download = name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });

  return (
    <SuiteShell
      title="Respaldos"
      label="Todos los restaurantes"
      actions={
        <Link href="/plataforma" className={HEADER_LINK}>
          Plataforma
        </Link>
      }
    >
      {message && (
        <Notice kind={message.kind} onClose={() => setMessage(null)}>
          {message.text}
        </Notice>
      )}
      {!token ? (
        <Notice kind="warn">
          Entra primero a la <Link href="/plataforma" className="underline">plataforma</Link>.
        </Notice>
      ) : (
        <>
          <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#DFE5E8] bg-white p-4">
            <p className="max-w-2xl text-sm leading-relaxed">
              Restia guarda una copia completa cada día y conserva las 14 más recientes. Están en
              el mismo servidor: descarga una cada semana y guárdala en otro lugar. No incluye las fotos de las tiendas. Contiene datos
              de tus clientes, no la compartas.
            </p>
            <button
              type="button"
              disabled={busy}
              onClick={() => void create()}
              className={BUTTON.primary}
            >
              <DatabaseBackup className="h-4 w-4" aria-hidden="true" />
              Respaldar ahora
            </button>
          </section>
          <DataTable
            rows={backups ?? []}
            loading={backups === null && busy}
            rowKey={(b) => b.name}
            empty="Aún no hay respaldos."
            columns={[
              { label: 'Fecha', value: (b) => when(b.createdAt) },
              { label: 'Tamaño', value: (b) => size(b.sizeBytes), right: true },
              {
                label: 'Descargar',
                value: (b) => b.name,
                right: true,
                render: (b) => (
                  <button
                    type="button"
                    disabled={busy}
                    aria-label={`Descargar respaldo del ${when(b.createdAt)}`}
                    onClick={() => void download(b.name)}
                    className={BUTTON.plain}
                  >
                    <Download className="h-4 w-4" aria-hidden="true" />
                  </button>
                ),
              },
            ]}
          />
          <details className="rounded-xl border border-[#DFE5E8] bg-white p-4 text-sm">
            <summary className="cursor-pointer font-bold">Cómo recuperar un respaldo</summary>
            <ol className="mt-3 list-decimal space-y-2 pl-5 leading-relaxed">
              <li>Pide que nadie capture mientras tanto. Se pierde lo hecho después de esa copia.</li>
              <li>
                Abre la consola de la API en EasyPanel y descomprime la copia sobre los datos:
                <code className="mt-1 block overflow-x-auto rounded bg-[#F6F7F9] p-2 text-xs">
                  cd /app/apps/api/.data && gunzip -c backups/NOMBRE.json.gz &gt; restaurado.json
                  && mv restaurado.json mesa-norte-store.json
                </code>
              </li>
              <li>Reinicia la API enseguida para que lea esos datos.</li>
            </ol>
          </details>
        </>
      )}
    </SuiteShell>
  );
}
