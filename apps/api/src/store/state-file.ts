import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  createInitialCategoriesByOrg,
  createInitialConfigByBranch,
  createInitialModifierTemplatesByOrg,
  createInitialProductsByOrg,
} from './catalog-seed';
import { createSeedDatabase, type PersistedTenantDatabase } from './seed-data';

/** Las tiendas creadas con la marca anterior guardaron su subdominio con ese nombre */
function renameLegacySubdomains(
  stores: PersistedTenantDatabase['storefrontByBranch'],
): PersistedTenantDatabase['storefrontByBranch'] {
  return Object.fromEntries(
    Object.entries(stores).map(([branchId, store]) => [
      branchId,
      { ...store, subdomain: store.subdomain?.replace(/\.mesanorte\.mx$/, '.restia.mx') },
    ]),
  );
}

/** Completa las secciones que no existían cuando se guardaron los datos */
export function hydrateState(input: object): PersistedTenantDatabase {
  const parsed = input as Partial<PersistedTenantDatabase>;
  const seed = createSeedDatabase();
  return {
    ...seed,
    ...(parsed as PersistedTenantDatabase),
    categoriesByOrg: parsed.categoriesByOrg ?? createInitialCategoriesByOrg(),
    productsByOrg: parsed.productsByOrg ?? createInitialProductsByOrg(),
    modifierTemplatesByOrg:
      parsed.modifierTemplatesByOrg ?? createInitialModifierTemplatesByOrg(),
    configByBranch: parsed.configByBranch ?? createInitialConfigByBranch(),
    ordersByBranch: parsed.ordersByBranch ?? seed.ordersByBranch,
    kdsTicketsByBranch: parsed.kdsTicketsByBranch ?? {},
    notificationsByBranch: parsed.notificationsByBranch ?? {},
    cashSessionsByBranch: parsed.cashSessionsByBranch ?? {},
    paymentsByBranch: parsed.paymentsByBranch ?? {},
    refundsByBranch: parsed.refundsByBranch ?? {},
    printPairingsByBranch: parsed.printPairingsByBranch ?? seed.printPairingsByBranch,
    printersByBranch: parsed.printersByBranch ?? seed.printersByBranch,
    printJobsByBranch: parsed.printJobsByBranch ?? {},
    contingencyPolicyByBranch:
      parsed.contingencyPolicyByBranch ?? seed.contingencyPolicyByBranch,
    ingredientsByBranch: parsed.ingredientsByBranch ?? seed.ingredientsByBranch,
    subRecipesByOrg: parsed.subRecipesByOrg ?? seed.subRecipesByOrg,
    productRecipesByOrg: parsed.productRecipesByOrg ?? seed.productRecipesByOrg,
    suppliersByOrg: parsed.suppliersByOrg ?? seed.suppliersByOrg,
    purchasesByBranch: parsed.purchasesByBranch ?? {},
    transfersByOrg: parsed.transfersByOrg ?? {},
    inventoryMovementsByBranch: parsed.inventoryMovementsByBranch ?? {},
    processedInventoryEventKeys: parsed.processedInventoryEventKeys ?? {},
    bankAccountsByOrg: parsed.bankAccountsByOrg ?? seed.bankAccountsByOrg,
    expensesByBranch: parsed.expensesByBranch ?? {},
    arApByBranch: parsed.arApByBranch ?? {},
    bankMovementsByOrg: parsed.bankMovementsByOrg ?? {},
    customersByOrg: parsed.customersByOrg ?? seed.customersByOrg,
    loyaltyConfigByOrg: parsed.loyaltyConfigByOrg ?? seed.loyaltyConfigByOrg,
    loyaltyLedgerByOrg: parsed.loyaltyLedgerByOrg ?? {},
    reservationsByBranch: parsed.reservationsByBranch ?? {},
    storefrontByBranch: renameLegacySubdomains(
      parsed.storefrontByBranch ?? seed.storefrontByBranch,
    ),
    qrSessionsByBranch: parsed.qrSessionsByBranch ?? {},
    driversByBranch: parsed.driversByBranch ?? seed.driversByBranch,
    deliveryAssignmentsByBranch: parsed.deliveryAssignmentsByBranch ?? {},
    orderTrackingByToken: parsed.orderTrackingByToken ?? {},
    whatsappConfigByBranch:
      parsed.whatsappConfigByBranch ?? seed.whatsappConfigByBranch,
    whatsappConversationsByBranch: parsed.whatsappConversationsByBranch ?? {},
    aiUsageMetricsByBranch: parsed.aiUsageMetricsByBranch ?? {},
    processedWhatsappEventIds: parsed.processedWhatsappEventIds ?? {},
    merchantPaymentConfigByBranch:
      parsed.merchantPaymentConfigByBranch ?? seed.merchantPaymentConfigByBranch,
    mpIntentsByBranch: parsed.mpIntentsByBranch ?? {},
    mpWebhookLogsByBranch: parsed.mpWebhookLogsByBranch ?? {},
    processedMpEventIds: parsed.processedMpEventIds ?? {},
    cfdiTaxpayerConfigByBranch:
      parsed.cfdiTaxpayerConfigByBranch ?? seed.cfdiTaxpayerConfigByBranch,
    cfdiInvoicesByOrg: parsed.cfdiInvoicesByOrg ?? seed.cfdiInvoicesByOrg,
    pacSandboxIssuedByRequestId: parsed.pacSandboxIssuedByRequestId ?? {},
    saasPlans: parsed.saasPlans ?? seed.saasPlans,
    saasCoupons: parsed.saasCoupons ?? seed.saasCoupons,
    saasSubscriptionsByOrg:
      parsed.saasSubscriptionsByOrg ?? seed.saasSubscriptionsByOrg,
    saasBillingEvents: parsed.saasBillingEvents ?? seed.saasBillingEvents,
    processedStripeEventIds:
      parsed.processedStripeEventIds ?? seed.processedStripeEventIds,
    platformSupportGrants: parsed.platformSupportGrants ?? [],
    globalPaymentConfig: parsed.globalPaymentConfig,
    encryptedPaymentSecrets: parsed.encryptedPaymentSecrets ?? {},
    encryptedProviderSecrets: parsed.encryptedProviderSecrets ?? {},
    aiModel: parsed.aiModel,
    saasModuleEntitlements: parsed.saasModuleEntitlements ?? [],
    hrEmployersByOrg: parsed.hrEmployersByOrg ?? {},
    hrPeopleByOrg: parsed.hrPeopleByOrg ?? {},
    hrEmploymentsByOrg: parsed.hrEmploymentsByOrg ?? {},
    hrSalaryHistoryByOrg: parsed.hrSalaryHistoryByOrg ?? {},
    hrDocumentsByOrg: parsed.hrDocumentsByOrg ?? {},
    hrDocumentAccessLogsByOrg: parsed.hrDocumentAccessLogsByOrg ?? {},
    encryptedHrSecrets: parsed.encryptedHrSecrets ?? {},
    hrKioskDevicesByOrg: parsed.hrKioskDevicesByOrg ?? {},
    hrCredentialsByOrg: parsed.hrCredentialsByOrg ?? {},
    hrPinHashesByOrg: parsed.hrPinHashesByOrg ?? {},
    hrQrChallengesByOrg: parsed.hrQrChallengesByOrg ?? {},
    hrAttendanceEventsByOrg: parsed.hrAttendanceEventsByOrg ?? {},
    hrAttendanceAdjustmentsByOrg: parsed.hrAttendanceAdjustmentsByOrg ?? {},
    costingBudgetsByBranch: parsed.costingBudgetsByBranch ?? {},
    hrSchedulesByOrg: parsed.hrSchedulesByOrg ?? {},
    hrShiftAssignmentsByOrg: parsed.hrShiftAssignmentsByOrg ?? {},
    hrShiftSwapsByOrg: parsed.hrShiftSwapsByOrg ?? {},
    hrPoliciesByBranch: parsed.hrPoliciesByBranch ?? {},
    hrIncidentsByOrg: parsed.hrIncidentsByOrg ?? {},
    hrVacationBalancesByOrg: parsed.hrVacationBalancesByOrg ?? {},
    hrLeaveRequestsByOrg: parsed.hrLeaveRequestsByOrg ?? {},
    hrFiscalParamsByOrg: parsed.hrFiscalParamsByOrg ?? {},
    hrTipPoolsByOrg: parsed.hrTipPoolsByOrg ?? {},
    hrLoansAdvancesByOrg: parsed.hrLoansAdvancesByOrg ?? {},
    hrPayrollPeriodsByOrg: parsed.hrPayrollPeriodsByOrg ?? {},
    hrPayrollReceiptsByOrg: parsed.hrPayrollReceiptsByOrg ?? {},
    hrPayrollPacByRequestId: parsed.hrPayrollPacByRequestId ?? {},
    hrPortalSessionsByOrg: parsed.hrPortalSessionsByOrg ?? {},
    hrPortalStepUpByOrg: parsed.hrPortalStepUpByOrg ?? {},
    hrPortalAnnouncementsByOrg: parsed.hrPortalAnnouncementsByOrg ?? {},
    hrPortalObjectivesByOrg: parsed.hrPortalObjectivesByOrg ?? {},
    hrPortalCoursesByOrg: parsed.hrPortalCoursesByOrg ?? {},
    hrPortalCorrectionsByOrg: parsed.hrPortalCorrectionsByOrg ?? {},
    hrPortalDeliveriesByOrg: parsed.hrPortalDeliveriesByOrg ?? {},
    equipmentByOrg: parsed.equipmentByOrg ?? {},
    equipmentTransfersByOrg: parsed.equipmentTransfersByOrg ?? {},
    maintenancePlansByOrg: parsed.maintenancePlansByOrg ?? {},
    maintenanceOrdersByOrg: parsed.maintenanceOrdersByOrg ?? {},
    fiscalEntitiesByOrg: parsed.fiscalEntitiesByOrg ?? {},
    accountingFiscalYearsByOrg: parsed.accountingFiscalYearsByOrg ?? {},
    accountingPeriodsByOrg: parsed.accountingPeriodsByOrg ?? {},
    accountingCostCentersByOrg: parsed.accountingCostCentersByOrg ?? {},
    accountingAccountsByOrg: parsed.accountingAccountsByOrg ?? {},
    accountingOpeningBatchesByOrg: parsed.accountingOpeningBatchesByOrg ?? {},
    accountingJournalEntriesByOrg: parsed.accountingJournalEntriesByOrg ?? {},
    accountingRuleExceptionsByOrg: parsed.accountingRuleExceptionsByOrg ?? {},
    fiscalStampPoolsByOrg: parsed.fiscalStampPoolsByOrg ?? {},
    fiscalStampLedgerByOrg: parsed.fiscalStampLedgerByOrg ?? {},
    fiscalStampReservationsByOrg: parsed.fiscalStampReservationsByOrg ?? {},
    fiscalPaymentComplementsByOrg: parsed.fiscalPaymentComplementsByOrg ?? {},
    fiscalCreditNotesByOrg: parsed.fiscalCreditNotesByOrg ?? {},
    fiscalCancellationWorkflowsByOrg: parsed.fiscalCancellationWorkflowsByOrg ?? {},
    fiscalGlobalCorrectionsByOrg: parsed.fiscalGlobalCorrectionsByOrg ?? {},
    fiscalPayrollStampsByOrg: parsed.fiscalPayrollStampsByOrg ?? {},
    cfdiVaultRecordsByOrg: parsed.cfdiVaultRecordsByOrg ?? {},
    satDownloadConfigsByOrg: parsed.satDownloadConfigsByOrg ?? {},
    satDownloadRequestsByOrg: parsed.satDownloadRequestsByOrg ?? {},
    bankStatementLinesByOrg: parsed.bankStatementLinesByOrg ?? {},
    bankImportBatchesByOrg: parsed.bankImportBatchesByOrg ?? {},
    taxRulesByOrg: parsed.taxRulesByOrg ?? {},
    taxWorkpapersByOrg: parsed.taxWorkpapersByOrg ?? {},
    portfolioDocumentsByOrg: parsed.portfolioDocumentsByOrg ?? {},
    portfolioUnappliedByOrg: parsed.portfolioUnappliedByOrg ?? {},
    v2WhatsappNoticesByOrg: parsed.v2WhatsappNoticesByOrg ?? {},
    v2CandidatesByOrg: parsed.v2CandidatesByOrg ?? {},
    v2ChecklistsByOrg: parsed.v2ChecklistsByOrg ?? {},
    v2PurchaseOrdersByOrg: parsed.v2PurchaseOrdersByOrg ?? {},
    v2SurveysByOrg: parsed.v2SurveysByOrg ?? {},
    v2AutomationsByOrg: parsed.v2AutomationsByOrg ?? {},
    fixedAssetsByOrg: parsed.fixedAssetsByOrg ?? {},
    accountingBudgetsByOrg: parsed.accountingBudgetsByOrg ?? {},
    accountingFirmGrantsByOrg: parsed.accountingFirmGrantsByOrg ?? {},
    outboxEvents: parsed.outboxEvents ?? [],
    idempotencyStore: parsed.idempotencyStore ?? {},
  };
}

/**
 * Datos guardados, o null si el archivo no existe. Un archivo ilegible detiene el
 * arranque: seguir con datos nuevos borraría las ventas del restaurante.
 */
export function readStateFile(filePath: string): PersistedTenantDatabase | null {
  if (!fs.existsSync(filePath)) return null;
  let parsed: Partial<PersistedTenantDatabase> | null;
  try {
    parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (err) {
    throw new Error(
      `El archivo de datos ${filePath} no se puede leer (${(err as Error).message}). No se modificó: restaura un respaldo.`,
    );
  }
  if (!parsed || !Array.isArray(parsed.organizations) || !Array.isArray(parsed.memberships)) {
    throw new Error(
      `El archivo de datos ${filePath} está incompleto. No se modificó: restaura un respaldo.`,
    );
  }
  return hydrateState(parsed);
}

/** Escribe a un archivo temporal y lo renombra: un corte a media escritura no daña los datos */
export function writeStateFile(filePath: string, data: PersistedTenantDatabase): void {
  const temporary = `${filePath}.tmp`;
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(temporary, JSON.stringify(data, null, 2), 'utf8');
    fs.renameSync(temporary, filePath);
  } catch (err) {
    console.error(`[datos] No se pudo guardar ${filePath}: ${(err as Error).message}`);
  }
}
