import type {
  AccountReconciliation,
  AccountingInvoicesResponse,
  AccountingSyncResult,
  AutomationsState,
  BankAccountRecord,
  CashFlowFrequency,
  CashFlowResponse,
  CashMovementType,
  CustomerInsight,
  CustomerProfile,
  DataResetKind,
  DataResetState,
  DiscountReasonRecord,
  CampaignReach,
  CampaignRecipient,
  CampaignReport,
  CampaignsState,
  EmailCampaignSummary,
  MessageCampaignSummary,
  PublicCampaignLink,
  ReportDays,
  SaveMessageCampaignInput,
  SaveSharedLinkInput,
  SaveSocialInput,
  SharedLink,
  SocialState,
  EmailContent,
  EmailRecipient,
  EmailSender,
  EmailState,
  ExpenseCategoryRecord,
  ExpensePaymentInput,
  ExpensesResponse,
  FormRecord,
  FormResponse,
  FormsState,
  FormSubmitted,
  InvoiceMatch,
  MonthlyStatement,
  OtherTransactionCategory,
  OtherTransactionRecord,
  PaymentTerms,
  PromoDraft,
  PromoPage,
  PromoPagesState,
  FlowEnrollment,
  FlowsState,
  FlowSummary,
  PublicEmailOptOut,
  PublicForm,
  PublicPromo,
  ReceivablesResponse,
  ReconcileSessionInput,
  ReconciliationDetail,
  ReservationRecord,
  SalesHistoryResponse,
  SaveEmailCampaignInput,
  SaveEmailConnectionInput,
  SaveExpenseInput,
  SaveFlowInput,
  SaveFormInput,
  SavePromoInput,
  SaveStockCountLine,
  SaveTaskInput,
  StatementCostMode,
  StockCountRecord,
  SubmitFormInput,
  SuppliersResponse,
  TaskRecord,
  TaskStatus,
  TasksResponse,
  UpdateAutomationsInput,
} from '@mesa-norte/contracts';
import { apiFetch } from './api-client';

const path = (branchId: string, rest: string) => `/branches/${encodeURIComponent(branchId)}${rest}`;
const id = encodeURIComponent;
const query = (params: Record<string, string | undefined>) =>
  new URLSearchParams(
    Object.entries(params).filter((entry): entry is [string, string] => Boolean(entry[1])),
  ).toString();
const send = <T = unknown>(
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  branchId: string,
  rest: string,
  body?: object,
) =>
  apiFetch<T>(path(branchId, rest), {
    method,
    ...(body ? { body: JSON.stringify(body) } : {}),
  });

export interface AccountsResponse {
  today: string;
  accounts: BankAccountRecord[];
  drawers: Array<{ id: string; name: string; balanceCents: number }>;
}

export interface ReservationInput {
  dateLocal: string;
  timeLocal: string;
  durationMinutes?: number;
  partySize: number;
  areaId?: string;
  tableId?: string | null;
  customerName: string;
  customerPhone?: string;
  notes?: string;
  allowWaitlist?: boolean;
}

/** Ventas, gastos, finanzas, reservas, clientes y automatizaciones */
export const suiteApi = {
  // Ventas y cajas
  salesHistory: (branchId: string, from: string, to: string) =>
    apiFetch<SalesHistoryResponse>(path(branchId, `/cash/history?${query({ from, to })}`)),
  addMovement: (
    branchId: string,
    sessionId: string,
    body: {
      type: CashMovementType;
      amountCents: number;
      reason: string;
      bankAccountId?: string | null;
      forTips?: boolean;
      categoryId?: string | null;
    },
  ) => send('POST', branchId, `/cash/sessions/${id(sessionId)}/movements`, body),
  removeMovement: (branchId: string, sessionId: string, movementId: string, reason: string) =>
    send('POST', branchId, `/cash/sessions/${id(sessionId)}/movements/${id(movementId)}/remove`, {
      reason,
    }),
  reconcileSession: (branchId: string, sessionId: string, body: ReconcileSessionInput) =>
    send('POST', branchId, `/cash/sessions/${id(sessionId)}/reconciliation`, body),
  undoReconcileSession: (branchId: string, sessionId: string) =>
    send('DELETE', branchId, `/cash/sessions/${id(sessionId)}/reconciliation`),
  discountReasons: (branchId: string) =>
    apiFetch<{ discountReasons: DiscountReasonRecord[] }>(path(branchId, '/cash/discount-reasons')),
  saveDiscountReason: (
    branchId: string,
    reasonId: string | null,
    body: Partial<Pick<DiscountReasonRecord, 'name' | 'type' | 'value' | 'active'>>,
  ) =>
    reasonId
      ? send('PATCH', branchId, `/cash/discount-reasons/${id(reasonId)}`, body)
      : send('POST', branchId, '/cash/discount-reasons', body),

  // Reservas
  reservations: (branchId: string) =>
    apiFetch<{ reservations: ReservationRecord[] }>(path(branchId, '/reservations')),
  saveReservation: (branchId: string, reservationId: string | null, body: ReservationInput) =>
    send<{ reservation: ReservationRecord }>(
      reservationId ? 'PATCH' : 'POST',
      branchId,
      reservationId ? `/reservations/${id(reservationId)}` : '/reservations',
      body,
    ),

  // Gastos
  expenses: (branchId: string) => apiFetch<ExpensesResponse>(path(branchId, '/expenses')),
  saveExpense: (branchId: string, expenseId: string | null, body: SaveExpenseInput) =>
    expenseId
      ? send('PATCH', branchId, `/expenses/${id(expenseId)}`, body)
      : send('POST', branchId, '/expenses', body),
  payExpense: (branchId: string, expenseId: string, body: ExpensePaymentInput) =>
    send('POST', branchId, `/expenses/${id(expenseId)}/pay`, body),
  payPayable: (
    branchId: string,
    payableId: string,
    body: { bankAccountId: string; paidOn: string },
  ) => send('POST', branchId, `/expenses/payables/${id(payableId)}/pay`, body),
  deleteExpense: (branchId: string, expenseId: string) =>
    send('DELETE', branchId, `/expenses/${id(expenseId)}`),
  importExpenses: (branchId: string, csvText: string, bankAccountId: string | null) =>
    send<{ imported: number; duplicates: number; errors: string[] }>(
      'POST',
      branchId,
      '/expenses/import',
      { csvText, bankAccountId },
    ),
  saveCategory: (
    branchId: string,
    categoryId: string | null,
    body: Partial<Pick<ExpenseCategoryRecord, 'name' | 'parentId' | 'group' | 'active'>>,
  ) =>
    categoryId
      ? send('PATCH', branchId, `/expenses/categories/${id(categoryId)}`, body)
      : send('POST', branchId, '/expenses/categories', body),

  // Finanzas
  accounts: (branchId: string) => apiFetch<AccountsResponse>(path(branchId, '/finance/accounts')),
  saveAccount: (
    branchId: string,
    accountId: string | null,
    body: Partial<Pick<BankAccountRecord, 'name' | 'bankName' | 'last4' | 'kind' | 'active'>> & {
      openingBalanceCents?: number;
    },
  ) =>
    accountId
      ? send('PATCH', branchId, `/finance/accounts/${id(accountId)}`, body)
      : send('POST', branchId, '/finance/accounts', body),
  transfer: (
    branchId: string,
    body: {
      fromAccountId: string;
      toAccountId: string;
      amountCents: number;
      date: string;
      description?: string;
    },
  ) => send('POST', branchId, '/finance/account-transfers', body),
  receivables: (branchId: string) =>
    apiFetch<ReceivablesResponse>(path(branchId, '/finance/receivables')),
  settleReceivables: (
    branchId: string,
    body: { ids: string[]; bankAccountId: string; date: string; depositCents?: number },
  ) => send('POST', branchId, '/finance/receivables/settlements', body),
  undoSettlement: (branchId: string, settlementId: string) =>
    send('DELETE', branchId, `/finance/receivables/settlements/${id(settlementId)}`),
  saveTerms: (branchId: string, terms: PaymentTerms[]) =>
    send('PUT', branchId, '/finance/payment-terms', { terms }),
  statement: (
    branchId: string,
    options: {
      end: string;
      months: number;
      cost: StatementCostMode;
      tips: boolean;
      scope: 'sucursal' | 'empresa';
    },
  ) =>
    apiFetch<MonthlyStatement>(
      path(
        branchId,
        `/finance/statement?${query({
          end: options.end,
          months: String(options.months),
          cost: options.cost,
          tips: options.tips ? '1' : undefined,
          scope: options.scope,
        })}`,
      ),
    ),
  cashFlow: (
    branchId: string,
    options: {
      mode: 'realizado' | 'previsto';
      from: string;
      to: string;
      frequency: CashFlowFrequency;
      account?: string;
    },
  ) => apiFetch<CashFlowResponse>(path(branchId, `/finance/cash-flow?${query({ ...options })}`)),
  otherTransactions: (branchId: string) =>
    apiFetch<{ transactions: OtherTransactionRecord[] }>(
      path(branchId, '/finance/other-transactions'),
    ),
  createOtherTransaction: (
    branchId: string,
    body: {
      date: string;
      category: OtherTransactionCategory;
      description: string;
      bankAccountId: string;
      amountCents: number;
    },
  ) => send('POST', branchId, '/finance/other-transactions', body),
  deleteOtherTransaction: (branchId: string, transactionId: string) =>
    send('DELETE', branchId, `/finance/other-transactions/${id(transactionId)}`),
  reconciliations: (branchId: string) =>
    apiFetch<{ reconciliations: AccountReconciliation[] }>(
      path(branchId, '/finance/reconciliations'),
    ),
  createReconciliation: (
    branchId: string,
    body: { bankAccountId: string; from: string; to: string; statementBalanceCents: number },
  ) =>
    send<{ reconciliation: AccountReconciliation }>(
      'POST',
      branchId,
      '/finance/reconciliations',
      body,
    ),
  reconciliation: (branchId: string, reconciliationId: string) =>
    apiFetch<ReconciliationDetail>(
      path(branchId, `/finance/reconciliations/${id(reconciliationId)}`),
    ),
  updateReconciliation: (
    branchId: string,
    reconciliationId: string,
    body: {
      checkedMovementIds?: string[];
      statementBalanceCents?: number;
      status?: AccountReconciliation['status'];
    },
  ) =>
    send<ReconciliationDetail>(
      'PATCH',
      branchId,
      `/finance/reconciliations/${id(reconciliationId)}`,
      body,
    ),
  deleteReconciliation: (branchId: string, reconciliationId: string) =>
    send('DELETE', branchId, `/finance/reconciliations/${id(reconciliationId)}`),
  accountingInvoices: (month: string) =>
    apiFetch<AccountingInvoicesResponse>(`/accounting/invoices?month=${month}`),
  linkInvoice: (recordId: string, target: Pick<InvoiceMatch, 'kind' | 'id'>) =>
    apiFetch(`/accounting/invoices/${id(recordId)}/link`, {
      method: 'POST',
      body: JSON.stringify({ kind: target.kind, id: target.id }),
    }),
  unlinkInvoice: (recordId: string) =>
    apiFetch(`/accounting/invoices/${id(recordId)}/unlink`, { method: 'POST' }),
  createInvoiceExpense: (recordId: string, categoryId: string) =>
    apiFetch(`/accounting/invoices/${id(recordId)}/expense`, {
      method: 'POST',
      body: JSON.stringify({ categoryId }),
    }),
  depreciateAll: (periodLabel: string) =>
    apiFetch<{ months: number; assets: number }>('/accounting/assets/depreciate-all', {
      method: 'POST',
      body: JSON.stringify({ periodLabel }),
    }),
  syncAccounting: (branchId: string) =>
    send<AccountingSyncResult>('POST', branchId, '/finance/accounting-sync'),

  // Proveedores
  suppliers: (branchId: string) => apiFetch<SuppliersResponse>(path(branchId, '/suppliers')),
  paySupplier: (
    branchId: string,
    supplierId: string,
    body: { amountCents: number; bankAccountId: string; paidOn: string },
  ) => send<SuppliersResponse>('POST', branchId, `/suppliers/${id(supplierId)}/payments`, body),
  chargeSupplier: (
    branchId: string,
    supplierId: string,
    body: { amountCents: number; description: string; dueDate: string },
  ) => send<SuppliersResponse>('POST', branchId, `/suppliers/${id(supplierId)}/charges`, body),
  removeSupplierEntry: (branchId: string, entryId: string) =>
    send<SuppliersResponse>('DELETE', branchId, `/suppliers/entries/${id(entryId)}`),

  // Clientes, tareas y automatizaciones
  customerInsights: (branchId: string) =>
    apiFetch<{ insights: Record<string, CustomerInsight> }>(path(branchId, '/crm/insights')),
  customerProfile: (branchId: string, customerId: string) =>
    apiFetch<CustomerProfile>(path(branchId, `/crm/customers/${id(customerId)}/profile`)),
  tasks: (branchId: string) => apiFetch<TasksResponse>(path(branchId, '/tasks')),
  saveTask: (branchId: string, taskId: string | null, body: SaveTaskInput) =>
    send<{ task: TaskRecord }>(
      taskId ? 'PATCH' : 'POST',
      branchId,
      taskId ? `/tasks/${id(taskId)}` : '/tasks',
      body,
    ),
  setTaskStatus: (branchId: string, taskId: string, status: TaskStatus) =>
    send<{ task: TaskRecord }>('PATCH', branchId, `/tasks/${id(taskId)}/status`, { status }),
  removeTask: (branchId: string, taskId: string) =>
    send('DELETE', branchId, `/tasks/${id(taskId)}`),
  // Formularios y encuestas
  forms: (branchId: string) => apiFetch<FormsState>(path(branchId, '/forms')),
  saveForm: (branchId: string, formId: string | null, body: SaveFormInput) =>
    send<{ form: FormRecord }>(
      formId ? 'PATCH' : 'POST',
      branchId,
      formId ? `/forms/${id(formId)}` : '/forms',
      body,
    ),
  deleteForm: (branchId: string, formId: string) =>
    send('DELETE', branchId, `/forms/${id(formId)}`),
  formResponses: (branchId: string, formId: string) =>
    apiFetch<{ form: FormRecord; responses: FormResponse[] }>(
      path(branchId, `/forms/${id(formId)}/responses`),
    ),
  deleteFormResponse: (branchId: string, formId: string, responseId: string) =>
    send('DELETE', branchId, `/forms/${id(formId)}/responses/${id(responseId)}`),
  saveGoogleReview: (branchId: string, url: string) =>
    send<FormsState>('PATCH', branchId, '/forms/google-review', { url }),
  publicForm: (slug: string) => apiFetch<PublicForm>(`/public/forms/${id(slug)}`, {}, null),
  submitForm: (slug: string, body: SubmitFormInput) =>
    apiFetch<FormSubmitted>(
      `/public/forms/${id(slug)}`,
      { method: 'POST', body: JSON.stringify(body) },
      null,
    ),
  // Páginas de promociones
  promoPages: (branchId: string) => apiFetch<PromoPagesState>(path(branchId, '/promo-pages')),
  savePromoPage: (branchId: string, pageId: string | null, body: SavePromoInput) =>
    send<{ page: PromoPage }>(
      pageId ? 'PATCH' : 'POST',
      branchId,
      pageId ? `/promo-pages/${id(pageId)}` : '/promo-pages',
      body,
    ),
  deletePromoPage: (branchId: string, pageId: string) =>
    send('DELETE', branchId, `/promo-pages/${id(pageId)}`),
  draftPromoPage: (
    branchId: string,
    body: { brief: string; couponCode: string | null; endsOn: string },
  ) => send<{ draft: PromoDraft }>('POST', branchId, '/promo-pages/draft', body),
  publicPromo: (slug: string, signal?: AbortSignal) =>
    apiFetch<PublicPromo>(`/public/promo-pages/${id(slug)}`, { signal }, null),
  countPromo: (slug: string, kind: 'visita' | 'clic') =>
    apiFetch(
      `/public/promo-pages/${id(slug)}/count`,
      { method: 'POST', body: JSON.stringify({ kind }), keepalive: true },
      null,
    ),
  // Correos masivos
  // ---------- Campañas ----------
  campaigns: (branchId: string) => apiFetch<CampaignsState>(path(branchId, '/campaigns')),
  saveCampaign: (branchId: string, campaignId: string | null, body: SaveMessageCampaignInput) =>
    send<{ campaign: MessageCampaignSummary; reach: CampaignReach }>(
      campaignId ? 'PATCH' : 'POST',
      branchId,
      campaignId ? `/campaigns/${id(campaignId)}` : '/campaigns',
      body,
    ),
  deleteCampaign: (branchId: string, campaignId: string) =>
    send('DELETE', branchId, `/campaigns/${id(campaignId)}`),
  launchCampaign: (branchId: string, campaignId: string, scheduledFor: string | null) =>
    send('POST', branchId, `/campaigns/${id(campaignId)}/launch`, { scheduledFor }),
  testCampaign: (branchId: string, campaignId: string, phone: string) =>
    send('POST', branchId, `/campaigns/${id(campaignId)}/test`, { phone }),
  changeCampaign: (
    branchId: string,
    campaignId: string,
    action: 'cancelar' | 'detener' | 'continuar',
  ) => send('POST', branchId, `/campaigns/${id(campaignId)}/status`, { action }),
  campaignRecipients: (branchId: string, campaignId: string) =>
    apiFetch<{ recipients: CampaignRecipient[] }>(
      path(branchId, `/campaigns/${id(campaignId)}/recipients`),
    ),
  campaignReport: (branchId: string, days: ReportDays) =>
    apiFetch<CampaignReport>(path(branchId, `/campaigns/report?days=${days}`)),
  saveCampaignLink: (branchId: string, linkId: string | null, body: SaveSharedLinkInput) =>
    send<{ link: SharedLink }>(
      linkId ? 'PATCH' : 'POST',
      branchId,
      linkId ? `/campaigns/links/${id(linkId)}` : '/campaigns/links',
      body,
    ),
  deleteCampaignLink: (branchId: string, linkId: string) =>
    send('DELETE', branchId, `/campaigns/links/${id(linkId)}`),
  social: (branchId: string) => apiFetch<SocialState>(path(branchId, '/campaigns/social')),
  connectSocial: (branchId: string, body: SaveSocialInput) =>
    send<SocialState>('PUT', branchId, '/campaigns/social', body),
  disconnectSocial: (branchId: string) =>
    send<SocialState>('DELETE', branchId, '/campaigns/social'),
  publicCampaignLink: (code: string, signal?: AbortSignal) =>
    apiFetch<PublicCampaignLink>(`/public/campaign-links/${id(code)}`, { signal }, null),
  countCampaignLink: (code: string) =>
    apiFetch(`/public/campaign-links/${id(code)}/visit`, { method: 'POST' }, null),
  email: (branchId: string) => apiFetch<EmailState>(path(branchId, '/email')),
  emailSenders: (branchId: string, body: SaveEmailConnectionInput) =>
    send<{ senders: EmailSender[] }>('POST', branchId, '/email/connection/senders', body),
  connectEmail: (branchId: string, body: SaveEmailConnectionInput) =>
    send<EmailState>('PUT', branchId, '/email/connection', body),
  disconnectEmail: (branchId: string) => send<EmailState>('DELETE', branchId, '/email/connection'),
  testEmail: (branchId: string, content: EmailContent, to: string) =>
    send('POST', branchId, '/email/test', { content, to }),
  saveEmailCampaign: (branchId: string, campaignId: string | null, body: SaveEmailCampaignInput) =>
    send<{ campaign: EmailCampaignSummary; reach: number }>(
      campaignId ? 'PATCH' : 'POST',
      branchId,
      campaignId ? `/email/campaigns/${id(campaignId)}` : '/email/campaigns',
      body,
    ),
  deleteEmailCampaign: (branchId: string, campaignId: string) =>
    send('DELETE', branchId, `/email/campaigns/${id(campaignId)}`),
  launchEmailCampaign: (branchId: string, campaignId: string, scheduledFor: string | null) =>
    send<{ campaign: EmailCampaignSummary }>(
      'POST',
      branchId,
      `/email/campaigns/${id(campaignId)}/launch`,
      { scheduledFor },
    ),
  changeEmailCampaign: (
    branchId: string,
    campaignId: string,
    action: 'cancelar' | 'detener' | 'continuar',
  ) =>
    send<{ campaign: EmailCampaignSummary }>(
      'POST',
      branchId,
      `/email/campaigns/${id(campaignId)}/status`,
      { action },
    ),
  emailRecipients: (branchId: string, campaignId: string) =>
    apiFetch<{ recipients: EmailRecipient[] }>(
      path(branchId, `/email/campaigns/${id(campaignId)}/recipients`),
    ),
  emailOptOutInfo: (token: string) =>
    apiFetch<PublicEmailOptOut>(`/public/email-baja/${id(token)}`, {}, null),
  emailOptOut: (token: string) =>
    apiFetch<PublicEmailOptOut>(`/public/email-baja/${id(token)}`, { method: 'POST' }, null),

  automations: (branchId: string) => apiFetch<AutomationsState>(path(branchId, '/automations')),
  updateAutomations: (branchId: string, body: UpdateAutomationsInput) =>
    send<AutomationsState>('PATCH', branchId, '/automations', body),
  retryAutomation: (branchId: string, runId: string) =>
    send<AutomationsState>('POST', branchId, `/automations/runs/${id(runId)}/retry`),
  flows: (branchId: string) => apiFetch<FlowsState>(path(branchId, '/flows')),
  saveFlow: (branchId: string, flowId: string | null, body: SaveFlowInput) =>
    send<{ flow: FlowSummary }>(
      flowId ? 'PATCH' : 'POST',
      branchId,
      flowId ? `/flows/${id(flowId)}` : '/flows',
      body,
    ),
  toggleFlow: (branchId: string, flowId: string, enabled: boolean) =>
    send<{ flow: FlowSummary }>('PATCH', branchId, `/flows/${id(flowId)}/enabled`, { enabled }),
  deleteFlow: (branchId: string, flowId: string) => send('DELETE', branchId, `/flows/${id(flowId)}`),
  flowPeople: (branchId: string, flowId: string) =>
    apiFetch<{ enrollments: FlowEnrollment[] }>(path(branchId, `/flows/${id(flowId)}/enrollments`)),
  enrollInFlow: (branchId: string, flowId: string, customerId: string) =>
    send('POST', branchId, `/flows/${id(flowId)}/enrollments`, { customerId }),
  stopInFlow: (branchId: string, flowId: string, enrollmentId: string) =>
    send('POST', branchId, `/flows/${id(flowId)}/enrollments/${id(enrollmentId)}/stop`),

  // Conteos físicos y borrado de datos
  stockCounts: (branchId: string) =>
    apiFetch<{ counts: StockCountRecord[] }>(path(branchId, '/inventory/stock-counts')),
  startStockCount: (branchId: string, ingredientIds: string[]) =>
    send<{ count: StockCountRecord }>('POST', branchId, '/inventory/stock-counts', {
      ingredientIds,
    }),
  saveStockCount: (branchId: string, countId: string, lines: SaveStockCountLine[]) =>
    send<{ count: StockCountRecord }>(
      'PATCH',
      branchId,
      `/inventory/stock-counts/${id(countId)}`,
      { lines },
    ),
  finishStockCount: (branchId: string, countId: string) =>
    send<{ count: StockCountRecord }>(
      'POST',
      branchId,
      `/inventory/stock-counts/${id(countId)}/finish`,
    ),
  removeStockCount: (branchId: string, countId: string) =>
    send<{ removed: true; restored: number }>(
      'DELETE',
      branchId,
      `/inventory/stock-counts/${id(countId)}`,
    ),
  dataReset: () => apiFetch<DataResetState>('/organization/data-reset'),
  resetData: (kind: DataResetKind, confirm: string) =>
    apiFetch<DataResetState>(`/organization/data-reset/${kind}`, {
      method: 'POST',
      body: JSON.stringify({ confirm }),
    }),
};
