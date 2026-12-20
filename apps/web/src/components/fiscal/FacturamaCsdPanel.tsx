'use client';

import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Lock, ShieldCheck, Upload } from 'lucide-react';
import type { FiscalEntityCsdRecord } from '@mesa-norte/contracts';
import { apiClient } from '@/lib/api-client';

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        const comma = reader.result.indexOf(',');
        resolve(comma >= 0 ? reader.result.slice(comma + 1) : reader.result);
      } else {
        reject(new Error('No se pudo leer el archivo seleccionado.'));
      }
    };
    reader.onerror = () => reject(new Error('Error al leer el archivo.'));
    reader.readAsDataURL(file);
  });
}

export function FacturamaCsdPanel() {
  const [entities, setEntities] = useState<FiscalEntityCsdRecord[]>([]);
  const [moduleError, setModuleError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Alta entidad fiscal por RFC
  const [rfc, setRfc] = useState('');
  const [legalName, setLegalName] = useState('');
  const [regimen, setRegimen] = useState<'601' | '605' | '612' | '616' | '621' | '626'>('601');
  const [postalCode, setPostalCode] = useState('82000');
  const [series, setSeries] = useState('A');
  const [email, setEmail] = useState('');

  // Carga CSD (.cer, .key, contraseña)
  const [selectedEntityId, setSelectedEntityId] = useState('');
  const [cerFile, setCerFile] = useState<File | null>(null);
  const [keyFile, setKeyFile] = useState<File | null>(null);
  const [csdPassword, setCsdPassword] = useState('');

  const loadEntities = useCallback(async () => {
    try {
      const res = await apiClient.getFiscalEntitiesOverview();
      setEntities(res.entities);
      setModuleError(null);
      if (res.entities[0] && !selectedEntityId) {
        setSelectedEntityId(res.entities[0].id);
      }
    } catch (err) {
      setModuleError(
        err instanceof Error
          ? err.message
          : 'Activa el módulo fiscal.facturama en /plataforma para usar Facturama Multiemisor.',
      );
    }
  }, [selectedEntityId]);

  useEffect(() => {
    void loadEntities();
  }, [loadEntities]);

  const handleSaveEntity = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiClient.upsertFiscalEntity({
        rfc: rfc.trim().toUpperCase(),
        legalName: legalName.trim().toUpperCase(),
        regimenFiscal: regimen,
        fiscalPostalCode: postalCode.trim(),
        defaultSeries: series.trim().toUpperCase() || 'A',
        notificationEmail: email.trim(),
      });
      setSelectedEntityId(res.entity.id);
      setNotice(`Entidad fiscal ${res.entity.rfc} guardada correctamente.`);
      await loadEntities();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar la entidad fiscal.');
    } finally {
      setBusy(false);
    }
  };

  const handleUploadCsd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEntityId || !cerFile || !keyFile) {
      setError('Selecciona la entidad fiscal y carga ambos archivos (.cer y .key).');
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const [cerBase64, keyBase64] = await Promise.all([
        fileToBase64(cerFile),
        fileToBase64(keyFile),
      ]);
      const res = await apiClient.uploadFacturamaCsdSandbox(selectedEntityId, {
        cerBase64,
        cerFileName: cerFile.name,
        keyBase64,
        keyFileName: keyFile.name,
        csdPassword,
      });
      setCerFile(null);
      setKeyFile(null);
      setCsdPassword('');
      setNotice(res.message);
      await loadEntities();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo validar el CSD.');
    } finally {
      setBusy(false);
    }
  };

  if (moduleError) {
    return (
      <section className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-950">
        <div className="flex items-start gap-2">
          <Lock className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <p className="font-bold">Facturama Multiemisor y carga segura de CSD (Fase 37A)</p>
            <p className="mt-0.5">
              Activa el módulo <code>fiscal.facturama</code> en <strong>/plataforma</strong> para
              dar de alta entidades por RFC y cargar tus archivos <strong>.cer</strong>,{' '}
              <strong>.key</strong> y contraseña del SAT (en modo Sandbox).
            </p>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="space-y-4 rounded-xl border border-[#103D40]/20 bg-[#F4F9F9] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-[#103D40]">
          <ShieldCheck className="h-5 w-5 shrink-0" />
          <div>
            <h2 className="text-sm font-extrabold">
              Facturama Multiemisor · Alta de RFC y Carga Segura de CSD (.cer / .key)
            </h2>
            <p className="text-[11px] text-[#48606A]">
              Solo <strong>CSD</strong> (nunca e.firma/FIEL). Modo <strong>Sandbox</strong>: no se
              conservan archivos .cer/.key ni contraseñas en base de datos ni navegador.
            </p>
          </div>
        </div>
        <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[10px] font-bold text-amber-900">
          API Lite · Sandbox
        </span>
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-2.5 text-xs text-red-800">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-2.5 text-xs text-emerald-800">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Formulario Alta Entidad Fiscal por RFC */}
        <form onSubmit={handleSaveEntity} className="space-y-2.5 rounded-xl bg-white p-4 text-xs ring-1 ring-[#DFE5E8]">
          <h3 className="font-bold text-[#103D40]">1. Registrar Entidad Fiscal (RFC)</h3>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <input
              value={rfc}
              onChange={(e) => setRfc(e.target.value)}
              required
              placeholder="RFC Emisor (ej. REST010101AAA)"
              className="h-9 rounded-lg border border-[#DFE5E8] px-2.5 uppercase"
            />
            <input
              value={postalCode}
              onChange={(e) => setPostalCode(e.target.value)}
              required
              maxLength={5}
              placeholder="CP Fiscal (5 dígitos)"
              className="h-9 rounded-lg border border-[#DFE5E8] px-2.5 font-mono"
            />
          </div>
          <input
            value={legalName}
            onChange={(e) => setLegalName(e.target.value)}
            required
            placeholder="Razón Social (sin régimen de capital, exacto como SAT)"
            className="h-9 w-full rounded-lg border border-[#DFE5E8] px-2.5 uppercase"
          />
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <select
              value={regimen}
              onChange={(e) =>
                setRegimen(e.target.value as '601' | '605' | '612' | '616' | '621' | '626')
              }
              className="h-9 rounded-lg border border-[#DFE5E8] bg-white px-2"
            >
              <option value="601">601 · PM General</option>
              <option value="612">612 · PF Empresarial</option>
              <option value="626">626 · RESICO</option>
              <option value="621">621 · RIF</option>
            </select>
            <input
              value={series}
              onChange={(e) => setSeries(e.target.value)}
              placeholder="Serie (A)"
              className="h-9 rounded-lg border border-[#DFE5E8] px-2.5 uppercase"
            />
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Correo notificaciones"
              className="h-9 rounded-lg border border-[#DFE5E8] px-2.5"
            />
          </div>
          <button
            type="submit"
            disabled={busy}
            className="h-9 w-full rounded-lg bg-[#103D40] font-bold text-white hover:bg-[#0B2C2E] disabled:opacity-50"
          >
            Guardar entidad fiscal
          </button>
        </form>

        {/* Formulario Carga Segura CSD (.cer, .key, contraseña) */}
        <form onSubmit={handleUploadCsd} className="space-y-2.5 rounded-xl bg-white p-4 text-xs ring-1 ring-[#DFE5E8]">
          <h3 className="flex items-center gap-1.5 font-bold text-[#103D40]">
            <Upload className="h-4 w-4 text-[#BD400D]" />
            <span>2. Cargar Certificado CSD (.cer y .key)</span>
          </h3>
          <select
            value={selectedEntityId}
            onChange={(e) => setSelectedEntityId(e.target.value)}
            required
            className="h-9 w-full rounded-lg border border-[#DFE5E8] bg-white px-2"
          >
            <option value="">Selecciona entidad fiscal...</option>
            {entities.map((ent) => (
              <option key={ent.id} value={ent.id}>
                {ent.rfc} · {ent.legalName} ({ent.status})
              </option>
            ))}
          </select>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <label className="block space-y-1 rounded-lg border border-dashed border-[#DFE5E8] bg-[#F6F7F9] p-2">
              <span className="font-semibold text-[#48606A]">Archivo .cer (CSD) *</span>
              <input
                type="file"
                accept=".cer"
                required
                onChange={(e) => setCerFile(e.target.files?.[0] ?? null)}
                className="block w-full text-[11px]"
              />
            </label>
            <label className="block space-y-1 rounded-lg border border-dashed border-[#DFE5E8] bg-[#F6F7F9] p-2">
              <span className="font-semibold text-[#48606A]">Archivo .key (Llave) *</span>
              <input
                type="file"
                accept=".key"
                required
                onChange={(e) => setKeyFile(e.target.files?.[0] ?? null)}
                className="block w-full text-[11px]"
              />
            </label>
          </div>
          <input
            type="password"
            value={csdPassword}
            onChange={(e) => setCsdPassword(e.target.value)}
            required
            placeholder="Contraseña de la llave privada (.key) — nunca se guarda"
            className="h-9 w-full rounded-lg border border-[#DFE5E8] px-2.5"
          />
          <button
            type="submit"
            disabled={busy || !selectedEntityId || !cerFile || !keyFile}
            className="h-9 w-full rounded-lg bg-[#BD400D] font-bold text-white hover:bg-[#9F350A] disabled:opacity-50"
          >
            Validar y transferir CSD (Sandbox)
          </button>
        </form>
      </div>

      {entities.length > 0 && (
        <div className="space-y-1.5 text-xs">
          {entities.map((ent) => (
            <div
              key={ent.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white px-3 py-2 ring-1 ring-[#DFE5E8]"
            >
              <div>
                <p className="font-bold text-[#103D40]">
                  {ent.rfc} · {ent.legalName} (Régimen {ent.regimenFiscal} · CP {ent.fiscalPostalCode})
                </p>
                <p className="text-[11px] text-[#48606A]">
                  CSD: {ent.csdSerialNumber ?? 'Sin cargar'}
                  {ent.csdValidUntil ? ` · Vigente hasta ${ent.csdValidUntil}` : ''}
                  {ent.csdFingerprintSha256 ? ` · Huella ${ent.csdFingerprintSha256.slice(0, 10)}...` : ''}
                </p>
              </div>
              <span
                className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                  ent.status === 'csd_cargado_sandbox'
                    ? 'bg-emerald-100 text-emerald-800'
                    : ent.status === 'csd_vencido'
                      ? 'bg-red-100 text-red-800'
                      : 'bg-slate-100 text-slate-700'
                }`}
              >
                {ent.status}
              </span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
