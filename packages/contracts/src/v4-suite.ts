// RESTIA V4 · Fases 59 a 69 (Fidelización, Wallets, Pronóstico, Planificación, Cadena, Menú IA, Asistente Ejecutivo)

export interface V4LoyaltyWalletPass {
  id: string;
  organizationId: string;
  customerId: string;
  provider: 'apple_wallet_sandbox' | 'google_wallet_sandbox' | 'web_card';
  opaqueQrToken: string;
  programName: string;
  tierName: string;
  pointsBalance: number;
  revoked: boolean;
  revokedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface V4ForecastMetrics {
  mae: number;
  wapePct: number | null;
  meanBias: number;
  evaluatedPoints: number;
  excludedClosures: number;
}

export interface V4PurchaseSuggestion {
  ingredientName: string;
  requiredBaseGrams: number;
  safetyGrams: number;
  freeStockGrams: number;
  confirmedIncomingGrams: number;
  netMissingGrams: number;
  packSizeGrams: number;
  suggestedPacks: number;
  surplusGrams: number;
  requiresApproval: boolean;
  explanation: string;
}

export interface V4CentralConsolidation {
  id: string;
  organizationId: string;
  ingredientName: string;
  totalRequestedKg: number;
  centralFreeStockKg: number;
  proposedPurchaseKg: number;
  receivedKg: number;
  pendingKg: number;
  processedReceiptKeys: string[];
  createdAt: string;
}

export interface V4ProductionLot {
  id: string;
  organizationId: string;
  batchCode: string;
  productName: string;
  inputKg: number;
  inputCostMxn: number;
  usableOutputKg: number;
  normalWasteKg: number;
  unitCostPerKgMxn: number;
  quarantined: boolean;
  recalled: boolean;
  affectedBranchIds: string[];
  createdAt: string;
}

export interface V4InventoryTransfer {
  id: string;
  organizationId: string;
  lotId: string;
  fromBranchId: string;
  toBranchId: string;
  crossRfcFiscalReviewRequired: boolean;
  dispatchedKg: number;
  receivedKg: number;
  investigationDiscrepancyKg: number;
  status: 'en_transito' | 'recibido_completo' | 'recibido_con_diferencia';
  processedReceiptKeys: string[];
  createdAt: string;
}

export interface V4UpsellQuote {
  baseTotalMxn: number;
  upsellItemPriceMxn: number;
  promoDiscountMxn: number;
  totalIfAcceptedMxn: number;
  totalIfSkippedMxn: number;
  combinedVariableCostMxn: number | null;
  contributionMxn: number | null;
  marginVerified: boolean;
}

export interface V4ExecutiveBriefing {
  organizationId: string;
  branchId: string;
  asOfIso: string;
  salesMxn: number;
  variableCostMxn: number;
  contributionMxn: number;
  netProfitMxn: number | null;
  netProfitNote: string;
  topIssues: string[];
  readOnly: true;
}

export interface V4ApprovalDraft {
  id: string;
  organizationId: string;
  branchId: string;
  channel: 'whatsapp_sandbox' | 'web';
  kind: 'compra' | 'campana' | 'turno' | 'inventario';
  summary: string;
  estimatedImpactMxn: number;
  status: 'pendiente' | 'aprobado' | 'invalidado' | 'rechazado';
  messageIdempotencyKey: string;
  createdAt: string;
}
