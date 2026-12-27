/**
 * Contratos de Fase 15 · Seguridad, despliegue de prueba, monitoreo y recuperación
 */

export type OpsEnvironment = 'development' | 'staging' | 'production';

export type AlertSeverity = 'ok' | 'warning' | 'critical';

export type AlertCategory = 'disk' | 'queue' | 'payments' | 'printing' | 'redis' | 'worker';

export interface SystemHealthComponent {
  name: string;
  status: 'healthy' | 'degraded' | 'down';
  latencyMs: number;
  detail: string;
}

export interface HealthReadyResponse {
  ok: boolean;
  environment: OpsEnvironment;
  releaseVersion: string;
  uptimeSeconds: number;
  checkedAt: string;
  components: SystemHealthComponent[];
}

export interface OperationalAlert {
  id: string;
  category: AlertCategory;
  severity: AlertSeverity;
  title: string;
  detail: string;
  metricValue: string;
  threshold: string;
  checkedAt: string;
}

export interface RecoveryObjectives {
  rpoTargetMinutes: number;
  rtoTargetMinutes: number;
  pitrEnabled: boolean;
  walRetentionHours: number;
  offsiteDestination: string;
  encryptionAlgorithm: 'AES-256-GCM';
  singleVpsRiskNotice: string;
}

export interface BackupSnapshotRecord {
  id: string;
  createdAt: string;
  environment: OpsEnvironment;
  destination: string;
  encryption: 'AES-256-GCM';
  sizeBytes: number;
  sha256: string;
  organizationsCount: number;
  ordersCount: number;
  paymentsTotalCents: number;
  status: 'completado' | 'verificado';
}

export interface RestoreDrillResult {
  id: string;
  backupId: string;
  executedAt: string;
  targetDatabase: string;
  durationMs: number;
  decryptionVerified: boolean;
  checksumVerified: boolean;
  sourceOrganizationsCount: number;
  restoredOrganizationsCount: number;
  sourcePaymentsTotalCents: number;
  restoredPaymentsTotalCents: number;
  discrepancyCents: number;
  balanceMatched: boolean;
  meetsRtoTarget: boolean;
}

export interface ResilienceSimulationResult {
  id: string;
  executedAt: string;
  scenario: 'worker_restart_and_redis_disconnect';
  workerRestartRecoveryMs: number;
  redisReconnectRecoveryMs: number;
  queuedJobsBeforeFault: number;
  processedJobsAfterRecovery: number;
  lostEvents: number;
  duplicateEvents: number;
  passed: boolean;
}

export interface LoadBenchmarkResult {
  id: string;
  executedAt: string;
  fictionalCompanies: number;
  operatorsPerCompany: number;
  totalConcurrentOperators: number;
  operationsExecuted: number;
  durationMs: number;
  hardware: {
    cpuModel: string;
    cpuCores: number;
    totalMemoryGb: number;
    platform: string;
    nodeVersion: string;
  };
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  maxMs: number;
  errorsCount: number;
  lostOrders: number;
  duplicateOrders: number;
  p95TargetMs: number;
  meetsObjective: boolean;
  capacityDisclaimer: string;
}

export interface DeploymentReleaseState {
  environment: OpsEnvironment;
  currentVersion: string;
  previousVersion: string;
  lastDeployedAt: string;
  rollbackCount: number;
  migrationsCompatible: boolean;
  nonRootContainer: boolean;
  privateNetworkEnforced: boolean;
  httpsEnforced: boolean;
  piiScrubbingEnabled: boolean;
}

export interface OpsStatusOverview {
  health: HealthReadyResponse;
  deployment: DeploymentReleaseState;
  recovery: RecoveryObjectives;
  alerts: OperationalAlert[];
  backups: BackupSnapshotRecord[];
  lastRestoreDrill: RestoreDrillResult | null;
  lastResilienceSimulation: ResilienceSimulationResult | null;
  lastLoadBenchmark: LoadBenchmarkResult | null;
}

const EMAIL_RE = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
const RFC_RE = /\b[A-ZÑ&]{3,4}\d{6}[A-Z0-9]{3}\b/gi;
const PHONE_RE = /(?:\+?52[\s-]?)?(?:\(?\d{3}\)?[\s.-]?){2}\d{4}\b/g;
const BEARER_RE = /Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi;

/**
 * Limpia datos personales (PII) y secretos de mensajes de error o logs técnicos.
 */
export function scrubPii(input: string): string {
  return input
    .replace(BEARER_RE, 'Bearer [REDACTED_TOKEN]')
    .replace(EMAIL_RE, '[REDACTED_EMAIL]')
    .replace(RFC_RE, '[REDACTED_RFC]')
    .replace(PHONE_RE, '[REDACTED_PHONE]');
}

/** Copia completa de los datos guardada en el servidor */
export interface BackupFile {
  name: string;
  sizeBytes: number;
  createdAt: string;
}
