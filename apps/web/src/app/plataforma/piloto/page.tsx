'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  FileText,
  RefreshCw,
  Rocket,
  ShieldAlert,
  Store,
} from 'lucide-react';
import {
  PILOT_STAGE_LABELS,
  formatMxn,
  type IncidentSeverity,
  type PilotOverviewResponse,
  type PilotRestaurantRecord,
  type PilotStage,
} from '@mesa-norte/contracts';
import { apiClient, ApiClientError } from '@/lib/api-client';

type PilotTab = 'piloto' | 'prueba_integral' | 'incidencias' | 'manuales_legal';

const ROLE_MANUALS = [
  {
    role: 'Dueño',
    summary: 'Alta guiada, usuarios y PIN, recetas/márgenes, finanzas y suscripción.',
  },
  {
    role: 'Gerente',
    summary: 'Autorización con PIN, supervisión KDS, impresión/contingencia y arqueo ciego.',
  },
  {
    role: 'Mesero',
    summary: 'Apertura de mesas, modificadores, etiquetas de venta, envío de rondas y precuenta.',
  },
  {
    role: 'Cajero',
    summary: 'Apertura de turno, cobro mixto/parcial por producto, puntos, reembolsos y cierre ciego.',
  },
  {
    role: 'Cocina / KDS',
    summary: 'Comandas por estación sin precios y procedimiento manual ante desconexión.',
  },
  {
    role: 'Almacén',
    summary: 'Compras con actualización automática de stock/CPP, mermas, recetas y conteos.',
  },
  {
    role: 'Contabilidad',
    summary: 'Estado de resultados, bancos, conciliación, CFDI 4.0 individual y Factura Global.',
  },
  {
    role: 'Repartidor',
    summary: 'Entregas asignadas con dirección y teléfono verificados en /operacion/reparto.',
  },
];

const LEGAL_DRAFTS = [
  {
    title: 'Aviso de Privacidad Integral (LFPDPPP México)',
    detail:
      'Define finalidades primarias/secundarias, derechos ARCO (20 días hábiles), cifrado AES-256-GCM y depuración PII en errores.',
  },
  {
    title: 'Términos y Condiciones de Servicio SaaS',
    detail:
      'Establece propiedad 100% de los datos para cada restaurante, niveles de servicio y reglas de uso aceptable.',
  },
  {
    title: 'Política de Facturación, Suscripciones y Cancelación',
    detail:
      'Prueba de 14 días sin cargo automático, cobro por sucursal antes de IVA, protección de turno activo ante impago y exportación de datos 30 días.',
  },
  {
    title: 'Tratamiento de Datos y Subencargados (DPA)',
    detail:
      'Delimita rol de encargado, subencargados autorizados (infraestructura, pagos, PAC CFDI, WhatsApp/IA) y notificación de brechas ≤ 72 h.',
  },
];

export default function PilotoSalidaComercialPage() {
  const [activeTab, setActiveTab] = useState<PilotTab>('piloto');
  const [overview, setOverview] = useState<PilotOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Alta asistida de restaurante voluntario
  const [newName, setNewName] = useState('');
  const [newConcept, setNewConcept] = useState('');
  const [newContact, setNewContact] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newBranches, setNewBranches] = useState('1');

  // Registro de incidencias
  const [incRestId, setIncRestId] = useState('pilot-brisa');
  const [incSeverity, setIncSeverity] = useState<IncidentSeverity>('media');
  const [incCategory, setIncCategory] = useState('Operación POS');
  const [incTitle, setIncTitle] = useState('');
  const [incOwner, setIncOwner] = useState('Soporte Mesa Norte L1');

  const loadOverview = useCallback(async () => {
    setError(null);
    try {
      const res = await apiClient.getPilotOverview();
      setOverview(res);
      if (res.restaurants[0]) {
        setIncRestId((prev) => prev || res.restaurants[0]!.id);
      }
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : 'Inicia sesión como Dueño o Gerente para gestionar el Piloto y Salida Comercial.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const handleAddRestaurant = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiClient.addPilotRestaurant({
        name: newName,
        concept: newConcept,
        contactName: newContact,
        contactPhone: newPhone,
        branchesCount: Number.parseInt(newBranches, 10) || 1,
      });
      setNewName('');
      setNewConcept('');
      setNewContact('');
      setNewPhone('');
      setNewBranches('1');
      setNotice(`Restaurante voluntario "${res.restaurant.name}" registrado en alta asistida.`);
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo registrar el restaurante.');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleChecklist = async (
    r: PilotRestaurantRecord,
    field: 'menuImported' | 'staffTrained' | 'contingencyReady' | 'rehearsalPassed',
  ) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await apiClient.updatePilotRestaurant(r.id, { [field]: !r[field] });
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo actualizar la lista.');
    } finally {
      setBusy(false);
    }
  };

  const handleAuthorizeActivation = async (r: PilotRestaurantRecord) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiClient.updatePilotRestaurant(r.id, {
        authorizeActivation: true,
        stage: 'turno_supervisado',
      });
      setNotice(
        `Autorización expresa registrada para "${res.restaurant.name}". Ya puede iniciar turno supervisado con plan de contingencia.`,
      );
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo autorizar la activación.');
    } finally {
      setBusy(false);
    }
  };

  const handleStageChange = async (r: PilotRestaurantRecord, stage: PilotStage) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await apiClient.updatePilotRestaurant(r.id, { stage });
      setNotice(`Etapa de "${r.name}" actualizada a ${PILOT_STAGE_LABELS[stage]}.`);
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cambiar de etapa.');
    } finally {
      setBusy(false);
    }
  };

  const handleRunShiftValidation = async () => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiClient.runPilotEndToEndShiftCheck();
      setNotice(
        `Prueba integral de 10 pasos completada: ${res.validation.recommendation} (diferencia sin explicar: ${formatMxn(res.validation.independentReconciliation.unexplainedDifferenceCents)}, fugas: ${res.validation.crossTenantLeaks}).`,
      );
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo ejecutar la prueba integral.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateIncident = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiClient.createPilotIncident({
        pilotRestaurantId: incRestId,
        severity: incSeverity,
        category: incCategory,
        title: incTitle,
        description: incTitle,
        ownerName: incOwner,
      });
      setIncTitle('');
      setNotice(`Incidencia "${res.incident.title}" registrada y asignada a ${res.incident.ownerName}.`);
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo registrar la incidencia.');
    } finally {
      setBusy(false);
    }
  };

  const handleResolveIncident = async (incidentId: string) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await apiClient.resolvePilotIncident(
        incidentId,
        'Verificada y corregida durante el piloto supervisado.',
      );
      setNotice('Incidencia marcada como resuelta y auditada.');
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo resolver la incidencia.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F6F7F9] text-[#162A32]">
      <header className="flex flex-wrap items-center justify-between gap-2 bg-[#103D40] px-4 py-3 text-white">
        <div className="flex items-center gap-3">
          <Link
            href="/operacion/mesas"
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-white/15 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/25"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Mesas</span>
          </Link>
          <div>
            <h1 className="text-sm font-bold sm:text-base">
              Piloto Mazatlán y Salida Comercial · Fase 16
            </h1>
            <p className="text-[11px] text-white/80">
              3–5 restaurantes voluntarios · Prueba integral 10 pasos · Manuales por rol · Borradores legales
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Link
            href="/plataforma/operaciones"
            className="inline-flex min-h-[38px] items-center rounded-xl bg-white/15 px-3 py-1.5 text-xs font-bold text-white hover:bg-white/25"
          >
            Seguridad y Ops
          </Link>
          <button
            type="button"
            onClick={() => void loadOverview()}
            disabled={busy}
            aria-label="Actualizar piloto"
            className="inline-flex min-h-[38px] items-center gap-1 rounded-xl bg-white/15 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-white/25"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-4 p-4 sm:p-5">
        {error && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#F5B5B5] bg-[#FFF2F2] p-3.5 text-sm font-semibold text-[#9B1C1C]"
          >
            <span className="flex items-center gap-2">
              <AlertCircle className="h-5 w-5 shrink-0" aria-hidden="true" />
              {error}
            </span>
            <Link
              href="/acceso"
              className="rounded-lg bg-[#9B1C1C] px-3 py-1.5 text-xs font-bold text-white"
            >
              Iniciar sesión
            </Link>
          </div>
        )}

        {notice && (
          <div
            role="status"
            className="flex items-center gap-2 rounded-xl border border-[#9AD8BC] bg-[#E8F7F0] p-3.5 text-sm font-semibold text-[#0B6640]"
          >
            <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span>{notice}</span>
          </div>
        )}

        {overview && (
          <div className="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-950">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
            <div>
              <strong>Compuerta antes de publicar:</strong> {overview.launchGateNotice}
            </div>
          </div>
        )}

        {/* Pestañas */}
        <div
          role="tablist"
          aria-label="Secciones del piloto comercial"
          className="flex flex-wrap gap-2 rounded-xl border border-[#DFE5E8] bg-white p-1.5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'piloto'}
            onClick={() => setActiveTab('piloto')}
            className={`inline-flex min-h-[44px] items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold ${
              activeTab === 'piloto'
                ? 'bg-[#103D40] text-white'
                : 'text-[#162A32] hover:bg-[#F6F7F9]'
            }`}
          >
            <Store className="h-4 w-4" aria-hidden="true" />
            <span>Piloto Mazatlán ({overview?.restaurants.length ?? 0})</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'prueba_integral'}
            onClick={() => setActiveTab('prueba_integral')}
            className={`inline-flex min-h-[44px] items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold ${
              activeTab === 'prueba_integral'
                ? 'bg-[#103D40] text-white'
                : 'text-[#162A32] hover:bg-[#F6F7F9]'
            }`}
          >
            <ClipboardCheck className="h-4 w-4" aria-hidden="true" />
            <span>Prueba Integral (10 pasos) y Recomendación</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'incidencias'}
            onClick={() => setActiveTab('incidencias')}
            className={`inline-flex min-h-[44px] items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold ${
              activeTab === 'incidencias'
                ? 'bg-[#103D40] text-white'
                : 'text-[#162A32] hover:bg-[#F6F7F9]'
            }`}
          >
            <ShieldAlert className="h-4 w-4" aria-hidden="true" />
            <span>Incidencias y Responsables ({overview?.incidents.length ?? 0})</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'manuales_legal'}
            onClick={() => setActiveTab('manuales_legal')}
            className={`inline-flex min-h-[44px] items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold ${
              activeTab === 'manuales_legal'
                ? 'bg-[#103D40] text-white'
                : 'text-[#162A32] hover:bg-[#F6F7F9]'
            }`}
          >
            <BookOpen className="h-4 w-4" aria-hidden="true" />
            <span>Manuales por Rol y Legal (Borrador)</span>
          </button>
        </div>

        {loading ? (
          <div className="rounded-xl border border-[#DFE5E8] bg-white p-8 text-center text-sm text-[#48606A]">
            Cargando cohorte piloto de Mazatlán y estado de salida comercial...
          </div>
        ) : overview && activeTab === 'piloto' ? (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <section className="space-y-3 lg:col-span-8">
              {overview.restaurants.map((r) => (
                <div
                  key={r.id}
                  className="space-y-2.5 rounded-xl border border-[#DFE5E8] bg-white p-4 text-xs"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <strong className="text-sm text-[#162A32]">{r.name}</strong>
                        <span className="rounded-full bg-[#EAF2FF] px-2.5 py-0.5 text-[10px] font-bold text-[#134B9A]">
                          {PILOT_STAGE_LABELS[r.stage]}
                        </span>
                      </div>
                      <div className="mt-0.5 text-[#48606A]">
                        {r.concept} · {r.city} · {r.branchesCount} sucursal(es)
                      </div>
                      <div className="text-[11px] text-[#48606A]">
                        Contacto: {r.contactName} ({r.contactPhone}) · Soporte: {r.supportOwner}
                      </div>
                    </div>
                    <select
                      value={r.stage}
                      disabled={busy}
                      aria-label={`Etapa de ${r.name}`}
                      onChange={(e) => void handleStageChange(r, e.target.value as PilotStage)}
                      className="h-9 rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] px-2 text-xs font-bold"
                    >
                      {(Object.keys(PILOT_STAGE_LABELS) as PilotStage[]).map((st) => (
                        <option key={st} value={st}>
                          {PILOT_STAGE_LABELS[st]}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                    {(
                      [
                        { key: 'menuImported', label: 'Carta importada' },
                        { key: 'staffTrained', label: 'Equipo capacitado' },
                        { key: 'contingencyReady', label: 'Plan contingencia' },
                        { key: 'rehearsalPassed', label: 'Ensayo aprobado' },
                      ] as const
                    ).map((item) => (
                      <button
                        key={item.key}
                        type="button"
                        disabled={busy}
                        onClick={() => void handleToggleChecklist(r, item.key)}
                        className={`rounded-lg border px-2 py-1.5 text-[11px] font-bold ${
                          r[item.key]
                            ? 'border-[#9AD8BC] bg-[#E8F7F0] text-[#0B6640]'
                            : 'border-[#DFE5E8] bg-[#F6F7F9] text-[#48606A]'
                        }`}
                      >
                        {r[item.key] ? '✓ ' : '○ '}
                        {item.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#DFE5E8] pt-2">
                    {r.activationAuthorizedBy ? (
                      <span className="text-[11px] font-bold text-[#0B6640]">
                        ✓ Autorización expresa otorgada por {r.activationAuthorizedBy}
                      </span>
                    ) : (
                      <span className="text-[11px] font-semibold text-[#9B1C1C]">
                        Bloqueado para turno en vivo hasta registrar autorización expresa.
                      </span>
                    )}
                    {!r.activationAuthorizedBy && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleAuthorizeActivation(r)}
                        className="h-8 rounded-lg bg-[#BD400D] px-3 text-[11px] font-bold text-white hover:bg-[#9F350A]"
                      >
                        Registrar autorización expresa
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </section>

            <section className="lg:col-span-4">
              <form
                onSubmit={(e) => void handleAddRestaurant(e)}
                className="space-y-3 rounded-xl border border-[#DFE5E8] bg-white p-4"
              >
                <h2 className="text-sm font-extrabold text-[#162A32]">
                  Alta asistida · Restaurante voluntario (Mazatlán)
                </h2>
                <input
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Nombre comercial del restaurante *"
                  className="h-10 w-full rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] px-3 text-xs"
                />
                <input
                  type="text"
                  required
                  value={newConcept}
                  onChange={(e) => setNewConcept(e.target.value)}
                  placeholder="Giro / concepto (ej. Mariscos, Café...)"
                  className="h-10 w-full rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] px-3 text-xs"
                />
                <input
                  type="text"
                  required
                  value={newContact}
                  onChange={(e) => setNewContact(e.target.value)}
                  placeholder="Dueño o contacto responsable *"
                  className="h-10 w-full rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] px-3 text-xs"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="tel"
                    value={newPhone}
                    onChange={(e) => setNewPhone(e.target.value)}
                    placeholder="Teléfono"
                    className="h-10 rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] px-3 text-xs"
                  />
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={newBranches}
                    onChange={(e) => setNewBranches(e.target.value)}
                    placeholder="Sucursales"
                    className="h-10 rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] px-3 font-mono text-xs"
                  />
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className="h-10 w-full rounded-xl bg-[#103D40] text-xs font-bold text-white hover:bg-[#0B2D30]"
                >
                  Dar de alta en piloto Mazatlán
                </button>
              </form>
            </section>
          </div>
        ) : overview && activeTab === 'prueba_integral' ? (
          <div className="space-y-4">
            <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#DFE5E8] bg-white p-5">
              <div>
                <h2 className="flex items-center gap-2 text-base font-extrabold text-[#162A32]">
                  <Rocket className="h-5 w-5 text-[#103D40]" aria-hidden="true" />
                  Prueba Integral de Turno (10 pasos) y Cuadre Independiente
                </h2>
                <p className="text-xs text-[#48606A]">
                  Ejecuta: Apertura → Pedido mixto → Preparación → Desconexión → Reimpresión →
                  Descuento → Cobro → Reembolso → Factura CFDI → Cierre ciego vs registro independiente.
                </p>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleRunShiftValidation()}
                className="min-h-[44px] rounded-xl bg-[#BD400D] px-5 py-2 text-xs font-bold text-white hover:bg-[#9F350A] disabled:opacity-50"
              >
                Ejecutar prueba integral de 10 pasos
              </button>
            </section>

            {overview.lastShiftValidation && (
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                <section className="space-y-2 rounded-xl border border-[#DFE5E8] bg-white p-5 lg:col-span-7">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-extrabold text-[#162A32]">
                      Verificación paso a paso (10/10)
                    </h3>
                    <span
                      className={`rounded-full px-3 py-1 text-xs font-extrabold ${
                        overview.lastShiftValidation.recommendation ===
                        'LISTO_PARA_PILOTO_SUPERVISADO'
                          ? 'bg-[#E8F7F0] text-[#0B6640]'
                          : 'bg-[#FFF2F2] text-[#9B1C1C]'
                      }`}
                    >
                      {overview.lastShiftValidation.recommendation}
                    </span>
                  </div>
                  <div className="space-y-1.5 text-xs">
                    {overview.lastShiftValidation.steps.map((s) => (
                      <div
                        key={s.stepNumber}
                        className="flex items-start justify-between gap-2 rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] px-3 py-2"
                      >
                        <div>
                          <strong className="text-[#162A32]">
                            {s.stepNumber}. {s.name}
                          </strong>
                          <div className="text-[11px] text-[#48606A]">{s.detail}</div>
                        </div>
                        <span className="shrink-0 rounded bg-[#E8F7F0] px-2 py-0.5 text-[10px] font-bold text-[#0B6640]">
                          {s.passed ? 'OK' : 'FALLO'}
                        </span>
                      </div>
                    ))}
                  </div>
                </section>

                <section className="space-y-3 rounded-xl border border-[#DFE5E8] bg-white p-5 lg:col-span-5">
                  <h3 className="text-sm font-extrabold text-[#162A32]">
                    Cuadre contra registro independiente
                  </h3>
                  <div className="space-y-1.5 rounded-xl bg-[#F6F7F9] p-3.5 font-mono text-xs">
                    <div className="flex justify-between">
                      <span>Fondo inicial:</span>
                      <strong>
                        {formatMxn(overview.lastShiftValidation.independentReconciliation.openingFloatCents)}
                      </strong>
                    </div>
                    <div className="flex justify-between">
                      <span>Pedido bruto / descuento:</span>
                      <strong>
                        {formatMxn(overview.lastShiftValidation.independentReconciliation.grossOrderCents)} / -
                        {formatMxn(overview.lastShiftValidation.independentReconciliation.discountCents)}
                      </strong>
                    </div>
                    <div className="flex justify-between">
                      <span>Efectivo / Tarjeta cobrados:</span>
                      <strong>
                        {formatMxn(overview.lastShiftValidation.independentReconciliation.cashCollectedCents)} /{' '}
                        {formatMxn(overview.lastShiftValidation.independentReconciliation.cardCollectedCents)}
                      </strong>
                    </div>
                    <div className="flex justify-between text-[#BD400D]">
                      <span>Reembolso autorizado (efectivo):</span>
                      <strong>
                        -{formatMxn(overview.lastShiftValidation.independentReconciliation.cashRefundedCents)}
                      </strong>
                    </div>
                    <div className="flex justify-between">
                      <span>CFDI 4.0 timbrado (sandbox):</span>
                      <strong>
                        {formatMxn(overview.lastShiftValidation.independentReconciliation.cfdiStampedCents)}
                      </strong>
                    </div>
                    <div className="flex justify-between border-t border-[#DFE5E8] pt-1.5 text-[#0B6640]">
                      <span>Caja esperada vs independiente:</span>
                      <strong>
                        {formatMxn(
                          overview.lastShiftValidation.independentReconciliation.expectedCashInDrawerCents,
                        )}{' '}
                        vs{' '}
                        {formatMxn(
                          overview.lastShiftValidation.independentReconciliation.independentRecordCashCents,
                        )}
                      </strong>
                    </div>
                    <div className="flex justify-between font-extrabold">
                      <span>Diferencia sin explicar:</span>
                      <span>
                        {formatMxn(
                          overview.lastShiftValidation.independentReconciliation
                            .unexplainedDifferenceCents,
                        )}
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div className="rounded-lg bg-[#E8F7F0] p-2.5 text-[#0B6640]">
                      <div className="text-[11px]">Fugas entre empresas</div>
                      <div className="font-mono text-base font-extrabold">
                        {overview.lastShiftValidation.crossTenantLeaks}
                      </div>
                    </div>
                    <div className="rounded-lg bg-[#E8F7F0] p-2.5 text-[#0B6640]">
                      <div className="text-[11px]">Críticas abiertas</div>
                      <div className="font-mono text-base font-extrabold">
                        {overview.lastShiftValidation.openCriticalIncidents}
                      </div>
                    </div>
                  </div>

                  {overview.lastShiftValidation.blockers.length > 0 && (
                    <div className="rounded-xl border border-[#F5B5B5] bg-[#FFF2F2] p-3 text-xs text-[#9B1C1C]">
                      <strong>Bloqueos detectados:</strong>
                      <ul className="mt-1 list-disc pl-4">
                        {overview.lastShiftValidation.blockers.map((b, idx) => (
                          <li key={idx}>{b}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <div className="rounded-xl bg-amber-50 p-3 text-xs text-amber-950">
                    {overview.lastShiftValidation.prePublishNotice}
                  </div>
                </section>
              </div>
            )}
          </div>
        ) : overview && activeTab === 'incidencias' ? (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <section className="space-y-2.5 lg:col-span-7">
              {overview.incidents.map((inc) => (
                <div
                  key={inc.id}
                  className="space-y-1.5 rounded-xl border border-[#DFE5E8] bg-white p-4 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`rounded px-2 py-0.5 text-[10px] font-extrabold uppercase ${
                          inc.severity === 'critica'
                            ? 'bg-[#9B1C1C] text-white'
                            : inc.severity === 'alta'
                              ? 'bg-[#BD400D] text-white'
                              : 'bg-[#FFF5E0] text-[#8C4300]'
                        }`}
                      >
                        {inc.severity}
                      </span>
                      <strong className="text-sm text-[#162A32]">{inc.title}</strong>
                    </div>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                        inc.status === 'resuelta'
                          ? 'bg-[#E8F7F0] text-[#0B6640]'
                          : 'bg-[#FFF2F2] text-[#9B1C1C]'
                      }`}
                    >
                      {inc.status}
                    </span>
                  </div>
                  <div className="text-[#48606A]">
                    {inc.pilotRestaurantName} · {inc.category} · Responsable:{' '}
                    <strong>{inc.ownerName}</strong>
                  </div>
                  {inc.resolutionNote && (
                    <div className="rounded-lg bg-[#E8F7F0] px-2.5 py-1.5 text-[11px] text-[#0B6640]">
                      Resolución: {inc.resolutionNote}
                    </div>
                  )}
                  {inc.status !== 'resuelta' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleResolveIncident(inc.id)}
                      className="mt-1 h-8 rounded-lg bg-[#103D40] px-3 text-[11px] font-bold text-white"
                    >
                      Marcar como resuelta
                    </button>
                  )}
                </div>
              ))}
            </section>

            <section className="lg:col-span-5">
              <form
                onSubmit={(e) => void handleCreateIncident(e)}
                className="space-y-3 rounded-xl border border-[#DFE5E8] bg-white p-4"
              >
                <h2 className="text-sm font-extrabold text-[#162A32]">
                  Registrar incidencia del piloto
                </h2>
                <select
                  value={incRestId}
                  onChange={(e) => setIncRestId(e.target.value)}
                  className="h-10 w-full rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] px-2.5 text-xs font-bold"
                >
                  {overview.restaurants.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={incSeverity}
                    onChange={(e) => setIncSeverity(e.target.value as IncidentSeverity)}
                    className="h-10 rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] px-2.5 text-xs font-bold"
                  >
                    <option value="critica">Crítica (bloquea salida)</option>
                    <option value="alta">Alta</option>
                    <option value="media">Media</option>
                    <option value="baja">Baja</option>
                  </select>
                  <input
                    type="text"
                    value={incCategory}
                    onChange={(e) => setIncCategory(e.target.value)}
                    placeholder="Categoría"
                    className="h-10 rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] px-3 text-xs"
                  />
                </div>
                <input
                  type="text"
                  required
                  value={incTitle}
                  onChange={(e) => setIncTitle(e.target.value)}
                  placeholder="Descripción breve de la incidencia *"
                  className="h-10 w-full rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] px-3 text-xs"
                />
                <input
                  type="text"
                  required
                  value={incOwner}
                  onChange={(e) => setIncOwner(e.target.value)}
                  placeholder="Responsable asignado *"
                  className="h-10 w-full rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] px-3 text-xs"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="h-10 w-full rounded-xl bg-[#BD400D] text-xs font-bold text-white"
                >
                  Registrar incidencia
                </button>
              </form>
            </section>
          </div>
        ) : overview && activeTab === 'manuales_legal' ? (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <section className="space-y-2.5 rounded-xl border border-[#DFE5E8] bg-white p-5 lg:col-span-6">
              <h2 className="flex items-center gap-2 text-sm font-extrabold text-[#162A32]">
                <BookOpen className="h-4 w-4 text-[#103D40]" aria-hidden="true" />
                Manuales operativos por rol y capacitación ({ROLE_MANUALS.length} roles)
              </h2>
              <div className="space-y-2 text-xs">
                {ROLE_MANUALS.map((m) => (
                  <div
                    key={m.role}
                    className="rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] p-3"
                  >
                    <strong className="text-[#103D40]">{m.role}</strong>
                    <div className="mt-0.5 text-[#48606A]">{m.summary}</div>
                  </div>
                ))}
              </div>
            </section>

            <section className="space-y-2.5 rounded-xl border border-[#DFE5E8] bg-white p-5 lg:col-span-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="flex items-center gap-2 text-sm font-extrabold text-[#162A32]">
                  <FileText className="h-4 w-4 text-[#BD400D]" aria-hidden="true" />
                  Documentos legales y políticas comerciales
                </h2>
                <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[10px] font-extrabold text-amber-950">
                  BORRADOR · REVISIÓN PROFESIONAL PENDIENTE
                </span>
              </div>
              <div className="space-y-2 text-xs">
                {LEGAL_DRAFTS.map((doc) => (
                  <div
                    key={doc.title}
                    className="rounded-xl border border-[#DFE5E8] bg-[#FAFBFD] p-3"
                  >
                    <strong className="text-[#162A32]">{doc.title}</strong>
                    <div className="mt-0.5 text-[#48606A]">{doc.detail}</div>
                  </div>
                ))}
              </div>
              <div className="rounded-xl border border-[#B5D1FB] bg-[#F5F9FF] p-3 text-xs text-[#134B9A]">
                Archivos completos listos para revisión legal/fiscal en el repositorio:{' '}
                <code className="font-mono font-bold">docs/piloto/LEGAL_Y_POLITICAS_BORRADOR.md</code>,{' '}
                <code className="font-mono font-bold">docs/piloto/MANUALES_POR_ROL.md</code> y{' '}
                <code className="font-mono font-bold">docs/piloto/PLAN_PILOTO_MAZATLAN.md</code>.
              </div>
            </section>
          </div>
        ) : null}
      </main>
    </div>
  );
}
