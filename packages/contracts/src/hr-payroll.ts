export type HrPayrollFrequency = 'semanal' | 'quincenal' | 'mensual';

export type HrPayrollType = 'ordinaria' | 'extraordinaria';

export type HrPayrollPeriodStatus =
  | 'borrador'
  | 'calculado'
  | 'autorizado'
  | 'timbrado'
  | 'pagado'
  | 'conciliado';

export interface HrTipDistributionShare {
  employmentId: string;
  employeeCode: string;
  employeeName: string;
  weight: number; // porcentaje, puntos u horas
  assignedCents: number;
  deliveredCents: number;
}

export interface HrTipPoolRecord {
  id: string;
  organizationId: string;
  branchId: string;
  periodLabel: string;
  policyName: string;
  /** Propinas cobradas en POS en el periodo (conciliación) */
  posTipsReceivedCents: number;
  poolTotalCents: number;
  assignedTotalCents: number;
  deliveredTotalCents: number;
  discrepancyCents: number;
  shares: HrTipDistributionShare[];
  status: 'abierto' | 'asignado' | 'entregado';
  createdBy: string;
  createdAt: string;
}

export interface HrLoanAdvanceRecord {
  id: string;
  organizationId: string;
  branchId: string;
  employmentId: string;
  employeeCode: string;
  employeeName: string;
  kind: 'anticipo' | 'prestamo';
  originalAmountCents: number;
  installmentCents: number;
  remainingBalanceCents: number;
  /** Periodos donde ya se descontó (impide doble descuento al recalcular) */
  appliedPeriodIds: string[];
  authorizedBy: string;
  reason: string;
  createdAt: string;
}

export interface HrIsrBracket {
  lowerLimitCents: number;
  fixedFeeCents: number;
  excessRatePercent: number;
}

/** Parámetros fiscales mexicanos versionados por ejercicio y vigencia */
export interface HrMxFiscalParameters {
  version: string;
  fiscalYear: number;
  effectiveFrom: string;
  effectiveUntil: string;
  umaDailyCents: number;
  smgDailyCents: number;
  imssEmployeeRatePercent: number;
  imssEmployerRatePercent: number;
  infonavitEmployerRatePercent: number;
  defaultIsnStatePercent: number;
  employmentSubsidyMaxSalaryCents: number;
  employmentSubsidyMonthlyCents: number;
  isrMonthlyBrackets: HrIsrBracket[];
  fiscalSpecialistApproved: boolean;
}

export interface HrPayrollConceptLine {
  code: string;
  kind: 'percepcion' | 'deduccion' | 'otro_pago' | 'carga_patronal';
  label: string;
  taxableCents: number;
  exemptCents: number;
  amountCents: number;
  explanation: string;
}

export interface HrPayrollCfdiRecord {
  id: string;
  receiptId: string;
  uuid: string;
  status: 'vigente' | 'cancelado' | 'sustituido';
  pacProvider: 'sw_sapien_sandbox';
  pacRequestId: string;
  substitutedByUuid: string | null;
  xmlPreview: string;
  stampedAt: string;
  canceledAt: string | null;
}

export interface HrPayrollReceipt {
  id: string;
  organizationId: string;
  branchId: string;
  periodId: string;
  employmentId: string;
  employeeCode: string;
  employeeName: string;
  workedDays: number;
  dailySalaryCents: number;
  sbcDailyCents: number;
  taxableEarningsCents: number;
  exemptEarningsCents: number;
  grossEarningsCents: number;
  isrWithheldCents: number;
  subsidyCents: number;
  imssEmployeeCents: number;
  advancesDeductedCents: number;
  totalDeductionsCents: number;
  netPayCents: number;
  employerImssCents: number;
  employerInfonavitCents: number;
  employerIsnCents: number;
  totalEmployerCostCents: number;
  fiscalParamsVersion: string;
  concepts: HrPayrollConceptLine[];
  activeCfdiUuid: string | null;
  cfdiHistory: HrPayrollCfdiRecord[];
}

export interface HrPayrollPeriod {
  id: string;
  organizationId: string;
  branchId: string;
  employerId: string | null;
  employerName: string;
  payrollType: HrPayrollType;
  frequency: HrPayrollFrequency;
  startDate: string;
  endDate: string;
  status: HrPayrollPeriodStatus;
  version: number;
  totalNetPayCents: number;
  totalWithholdingsCents: number;
  totalEmployerBurdenCents: number;
  totalPayrollCostCents: number;
  reconciledToFinance: boolean;
  financeExpenseId: string | null;
  authorizedBy: string | null;
  authorizedAt: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface HrPayrollOverviewResponse {
  requestId: string;
  branchId: string;
  branchName: string;
  fiscalParameters: HrMxFiscalParameters;
  tipPools: HrTipPoolRecord[];
  loansAdvances: HrLoanAdvanceRecord[];
  periods: HrPayrollPeriod[];
  receipts: HrPayrollReceipt[];
}

/**
 * Reparto determinista de propinas en centavos enteros usando método de mayores residuos.
 * Garantiza que la suma de asignaciones sea SIEMPRE exactamente igual a totalCents.
 */
export function distributeTipPoolDeterministic(
  totalCents: number,
  participants: Array<{
    employmentId: string;
    employeeCode: string;
    employeeName: string;
    weight: number;
  }>,
): HrTipDistributionShare[] {
  const safeTotal = Math.max(0, Math.round(totalCents));
  const valid = participants.filter((p) => p.weight > 0);
  const sumWeights = valid.reduce((acc, p) => acc + p.weight, 0);
  if (safeTotal === 0 || valid.length === 0 || sumWeights <= 0) {
    return participants.map((p) => ({
      ...p,
      assignedCents: 0,
      deliveredCents: 0,
    }));
  }

  const prelim = valid.map((p, index) => {
    const exact = (safeTotal * p.weight) / sumWeights;
    const floorVal = Math.floor(exact);
    return {
      ...p,
      index,
      floorVal,
      remainder: exact - floorVal,
    };
  });

  let assignedSum = prelim.reduce((acc, x) => acc + x.floorVal, 0);
  let remainingCents = safeTotal - assignedSum;

  // Orden determinista: mayor residuo, luego employeeCode ascendente
  const byRemainder = [...prelim].sort((a, b) => {
    if (Math.abs(b.remainder - a.remainder) > 1e-12) {
      return b.remainder - a.remainder;
    }
    return a.employeeCode.localeCompare(b.employeeCode);
  });

  for (let i = 0; i < byRemainder.length && remainingCents > 0; i += 1) {
    byRemainder[i]!.floorVal += 1;
    remainingCents -= 1;
    assignedSum += 1;
  }
  void assignedSum;

  const byId = new Map(prelim.map((x) => [x.employmentId, x.floorVal]));
  return participants.map((p) => ({
    ...p,
    assignedCents: byId.get(p.employmentId) ?? 0,
    deliveredCents: 0,
  }));
}

export function createDefaultMxFiscalParameters(year = 2026): HrMxFiscalParameters {
  return {
    version: `MX-SAT-IMSS-${year}.1-SANDBOX`,
    fiscalYear: year,
    effectiveFrom: `${year}-01-01`,
    effectiveUntil: `${year}-12-31`,
    umaDailyCents: 11314, // Referencia parametrizable (validar con especialista fiscal antes de prod)
    smgDailyCents: 27880,
    imssEmployeeRatePercent: 2.375,
    imssEmployerRatePercent: 18.5,
    infonavitEmployerRatePercent: 5.0,
    defaultIsnStatePercent: 3.0,
    employmentSubsidyMaxSalaryCents: 908100,
    employmentSubsidyMonthlyCents: 39012,
    isrMonthlyBrackets: [
      { lowerLimitCents: 1, fixedFeeCents: 0, excessRatePercent: 1.92 },
      { lowerLimitCents: 74605, fixedFeeCents: 1432, excessRatePercent: 6.4 },
      { lowerLimitCents: 633206, fixedFeeCents: 37183, excessRatePercent: 10.88 },
      { lowerLimitCents: 1112802, fixedFeeCents: 89363, excessRatePercent: 16.0 },
      { lowerLimitCents: 1293583, fixedFeeCents: 118288, excessRatePercent: 17.92 },
      { lowerLimitCents: 1548772, fixedFeeCents: 164018, excessRatePercent: 21.36 },
      { lowerLimitCents: 3123650, fixedFeeCents: 500412, excessRatePercent: 23.52 },
      { lowerLimitCents: 4923301, fixedFeeCents: 923689, excessRatePercent: 30.0 },
    ],
    fiscalSpecialistApproved: false,
  };
}

/** Calcula ISR mensualizado proporcional al periodo y desglose completo */
export function calculateMexicanPayrollReceipt(params: {
  workedDays: number;
  periodDays: number;
  dailySalaryCents: number;
  sbcDailyCents: number;
  bonusCents?: number;
  overtimeHours?: number;
  advancesCents?: number;
  isnRatePercent?: number;
  fiscal: HrMxFiscalParameters;
}): {
  taxableEarningsCents: number;
  exemptEarningsCents: number;
  grossEarningsCents: number;
  isrWithheldCents: number;
  subsidyCents: number;
  imssEmployeeCents: number;
  advancesDeductedCents: number;
  totalDeductionsCents: number;
  netPayCents: number;
  employerImssCents: number;
  employerInfonavitCents: number;
  employerIsnCents: number;
  totalEmployerCostCents: number;
  concepts: HrPayrollConceptLine[];
} {
  const { fiscal } = params;
  const periodDays = Math.max(1, params.periodDays);
  const workedDays = Math.max(0, params.workedDays);
  const salaryCents = Math.round(workedDays * params.dailySalaryCents);
  const bonusCents = Math.max(0, Math.round(params.bonusCents ?? 0));

  // Horas extra dobles: 50% exento hasta tope 5 UMA/semana (aprox parametrizado)
  const hourlyCents = Math.round(params.dailySalaryCents / 8);
  const overtimeTotalCents = Math.round(
    Math.max(0, params.overtimeHours ?? 0) * hourlyCents * 2,
  );
  const overtimeExemptCap = Math.round(fiscal.umaDailyCents * 5);
  const overtimeExemptCents = Math.min(
    Math.round(overtimeTotalCents * 0.5),
    overtimeExemptCap,
  );
  const overtimeTaxableCents = Math.max(0, overtimeTotalCents - overtimeExemptCents);

  const taxableEarningsCents = salaryCents + bonusCents + overtimeTaxableCents;
  const exemptEarningsCents = overtimeExemptCents;
  const grossEarningsCents = taxableEarningsCents + exemptEarningsCents;

  // Anualizar/mensualizar base gravable a 30.4 días para tarifa ISR
  const monthlyFactor = 30.4 / periodDays;
  const monthlyTaxableCents = Math.round(taxableEarningsCents * monthlyFactor);

  let bracket = fiscal.isrMonthlyBrackets[0]!;
  for (const b of fiscal.isrMonthlyBrackets) {
    if (monthlyTaxableCents >= b.lowerLimitCents) {
      bracket = b;
    }
  }
  const excess = Math.max(0, monthlyTaxableCents - bracket.lowerLimitCents);
  const monthlyIsr =
    bracket.fixedFeeCents + Math.round((excess * bracket.excessRatePercent) / 100);
  const rawPeriodIsr = Math.round(monthlyIsr / monthlyFactor);

  const subsidyCents =
    monthlyTaxableCents <= fiscal.employmentSubsidyMaxSalaryCents && taxableEarningsCents > 0
      ? Math.round(fiscal.employmentSubsidyMonthlyCents / monthlyFactor)
      : 0;

  const isrWithheldCents = Math.max(0, rawPeriodIsr - subsidyCents);

  // Cuota obrera IMSS (exenta si gana SMG exacto)
  const imssBaseCents = Math.round(params.sbcDailyCents * workedDays);
  const imssEmployeeCents =
    params.dailySalaryCents <= fiscal.smgDailyCents
      ? 0
      : Math.round((imssBaseCents * fiscal.imssEmployeeRatePercent) / 100);

  const maxDeductibleAdvance = Math.max(
    0,
    grossEarningsCents - isrWithheldCents - imssEmployeeCents,
  );
  const advancesDeductedCents = Math.min(
    Math.max(0, Math.round(params.advancesCents ?? 0)),
    maxDeductibleAdvance,
  );

  const totalDeductionsCents =
    isrWithheldCents + imssEmployeeCents + advancesDeductedCents;
  const netPayCents = Math.max(0, grossEarningsCents - totalDeductionsCents);

  // Cargas patronales
  const employerImssCents = Math.round(
    (imssBaseCents * fiscal.imssEmployerRatePercent) / 100,
  );
  const employerInfonavitCents = Math.round(
    (imssBaseCents * fiscal.infonavitEmployerRatePercent) / 100,
  );
  const isnRate = params.isnRatePercent ?? fiscal.defaultIsnStatePercent;
  const employerIsnCents = Math.round((grossEarningsCents * isnRate) / 100);
  const totalEmployerCostCents =
    grossEarningsCents + employerImssCents + employerInfonavitCents + employerIsnCents;

  const concepts: HrPayrollConceptLine[] = [
    {
      code: 'P001',
      kind: 'percepcion',
      label: 'Sueldos, salarios y rayas',
      taxableCents: salaryCents,
      exemptCents: 0,
      amountCents: salaryCents,
      explanation: `${workedDays} días × $${(params.dailySalaryCents / 100).toFixed(2)}/día`,
    },
  ];
  if (bonusCents > 0) {
    concepts.push({
      code: 'P010',
      kind: 'percepcion',
      label: 'Bonos y comisiones',
      taxableCents: bonusCents,
      exemptCents: 0,
      amountCents: bonusCents,
      explanation: 'Bono gravado del periodo',
    });
  }
  if (overtimeTotalCents > 0) {
    concepts.push({
      code: 'P019',
      kind: 'percepcion',
      label: 'Horas extra dobles',
      taxableCents: overtimeTaxableCents,
      exemptCents: overtimeExemptCents,
      amountCents: overtimeTotalCents,
      explanation: `${params.overtimeHours} h (50% exento hasta 5 UMA)`,
    });
  }
  if (subsidyCents > 0) {
    concepts.push({
      code: 'O002',
      kind: 'otro_pago',
      label: 'Subsidio para el empleo aplicado',
      taxableCents: 0,
      exemptCents: subsidyCents,
      amountCents: subsidyCents,
      explanation: `Tabla ${fiscal.version}`,
    });
  }
  concepts.push(
    {
      code: 'D002',
      kind: 'deduccion',
      label: 'ISR retenido',
      taxableCents: 0,
      exemptCents: 0,
      amountCents: isrWithheldCents,
      explanation: `Base mensualizada $${(monthlyTaxableCents / 100).toFixed(2)} · Tarifa ${fiscal.version}`,
    },
    {
      code: 'D001',
      kind: 'deduccion',
      label: 'Seguridad social (IMSS cuota obrera)',
      taxableCents: 0,
      exemptCents: 0,
      amountCents: imssEmployeeCents,
      explanation: `SBC $${(params.sbcDailyCents / 100).toFixed(2)} × ${workedDays} d × ${fiscal.imssEmployeeRatePercent}%`,
    },
  );
  if (advancesDeductedCents > 0) {
    concepts.push({
      code: 'D004',
      kind: 'deduccion',
      label: 'Anticipo / Préstamo de nómina',
      taxableCents: 0,
      exemptCents: 0,
      amountCents: advancesDeductedCents,
      explanation: 'Descuento idempotente por periodo (no se repite al recalcular)',
    });
  }
  concepts.push(
    {
      code: 'CP01',
      kind: 'carga_patronal',
      label: 'IMSS Patronal',
      taxableCents: 0,
      exemptCents: 0,
      amountCents: employerImssCents,
      explanation: `${fiscal.imssEmployerRatePercent}% sobre base SBC`,
    },
    {
      code: 'CP02',
      kind: 'carga_patronal',
      label: 'INFONAVIT Patronal (5%)',
      taxableCents: 0,
      exemptCents: 0,
      amountCents: employerInfonavitCents,
      explanation: `${fiscal.infonavitEmployerRatePercent}% sobre base SBC`,
    },
    {
      code: 'CP03',
      kind: 'carga_patronal',
      label: `Impuesto Estatal Sobre Nóminas (${isnRate}%)`,
      taxableCents: 0,
      exemptCents: 0,
      amountCents: employerIsnCents,
      explanation: `${isnRate}% sobre percepciones brutas`,
    },
  );

  return {
    taxableEarningsCents,
    exemptEarningsCents,
    grossEarningsCents,
    isrWithheldCents,
    subsidyCents,
    imssEmployeeCents,
    advancesDeductedCents,
    totalDeductionsCents,
    netPayCents,
    employerImssCents,
    employerInfonavitCents,
    employerIsnCents,
    totalEmployerCostCents,
    concepts,
  };
}
