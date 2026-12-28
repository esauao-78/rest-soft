import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Headers,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import type {
  DiscountReasonRecord,
  ExpensePaymentInput,
  PaymentTerms,
  ReconcileSessionInput,
  SaveExpenseInput,
  SessionContext,
} from '@mesa-norte/contracts';
import { AuthService } from '../auth/auth.service';
import { SalesHistoryService } from '../cash/sales-history.service';
import { AutomationsService } from '../crm/automations.service';
import { CrmService, type CreateReservationInput } from '../crm/crm.service';
import { ExpensesService, type SaveCategoryInput } from '../finance/expenses.service';
import { FinanceReportsService } from '../finance/finance-reports.service';
import { FinanceService, type InternalTransferInput } from '../finance/finance.service';
import { drawerId } from '../finance/operation-entries';
import {
  TreasuryService,
  type OtherTransactionInput,
  type SaveAccountInput,
  type SettleReceivablesInput,
} from '../finance/treasury.service';
import {
  SuppliersService,
  type SupplierChargeInput,
  type SupplierPaymentInput,
} from '../finance/suppliers.service';
import { SaasBillingService } from '../saas/saas-billing.service';

const ADMIN_ROLES: ReadonlyArray<SessionContext['role']> = ['owner', 'manager'];

/** Ventas, gastos y finanzas de una sucursal */
@Controller('branches/:branchId')
export class FinanceController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(SaasBillingService) private readonly saas: SaasBillingService,
    @Inject(SalesHistoryService) private readonly sales: SalesHistoryService,
    @Inject(CrmService) private readonly crm: CrmService,
    @Inject(AutomationsService) private readonly automations: AutomationsService,
    @Inject(ExpensesService) private readonly expenses: ExpensesService,
    @Inject(TreasuryService) private readonly treasury: TreasuryService,
    @Inject(FinanceReportsService) private readonly reports: FinanceReportsService,
    @Inject(FinanceService) private readonly finance: FinanceService,
    @Inject(SuppliersService) private readonly suppliers: SuppliersService,
  ) {}

  private branchSession(authHeader: string | undefined, branchId: string) {
    const session = this.auth.authenticateHeader(authHeader);
    if (!session.allowedBranches.some((b) => b.id === branchId)) {
      throw new ForbiddenException('No tienes acceso a esta sucursal o pertenece a otra empresa.');
    }
    return {
      session,
      orgId: session.organization.id,
      branchIds: session.allowedBranches.map((b) => b.id),
      actor: { userId: session.user.id, fullName: session.user.fullName },
    };
  }

  private admin(authHeader: string | undefined, branchId: string) {
    const context = this.branchSession(authHeader, branchId);
    if (!ADMIN_ROLES.includes(context.session.role)) {
      throw new ForbiddenException(
        'Solo el dueño o gerente puede realizar esta operación administrativa.',
      );
    }
    return context;
  }

  private financeAdmin(authHeader: string | undefined, branchId: string) {
    const context = this.admin(authHeader, branchId);
    this.saas.assertModuleEntitled(context.orgId, branchId, 'finanzas');
    return context;
  }

  // ---------- Ventas y cajas ----------

  @Get('cash/history')
  history(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Query('from') from: string,
    @Query('to') to: string,
  ) {
    const { session, orgId } = this.branchSession(auth, branchId);
    const canSeeFinance = this.auth.hasOperationalAction(session, 'finanzas.ver');
    if (!canSeeFinance) this.auth.assertOperationalAction(session, 'caja.cobrar');
    return this.sales.history(orgId, branchId, { from, to }, canSeeFinance);
  }

  @Get('cash/discount-reasons')
  discountReasons(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
  ) {
    const { orgId } = this.branchSession(auth, branchId);
    return { discountReasons: this.sales.discountReasons(orgId) };
  }

  @Post('cash/discount-reasons')
  createDiscountReason(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: Partial<DiscountReasonRecord>,
  ) {
    const { orgId, actor } = this.admin(auth, branchId);
    return this.sales.saveDiscountReason(orgId, null, body, actor);
  }

  @Patch('cash/discount-reasons/:id')
  updateDiscountReason(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Param('id') id: string,
    @Body() body: Partial<DiscountReasonRecord>,
  ) {
    const { orgId, actor } = this.admin(auth, branchId);
    return this.sales.saveDiscountReason(orgId, id, body, actor);
  }

  @Post('cash/sessions/:id/reconciliation')
  reconcileSession(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Param('id') id: string,
    @Body() body: ReconcileSessionInput,
  ) {
    const { orgId, actor } = this.admin(auth, branchId);
    return this.sales.reconcile(orgId, branchId, id, body, actor);
  }

  @Delete('cash/sessions/:id/reconciliation')
  undoReconcileSession(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Param('id') id: string,
  ) {
    const { orgId, actor } = this.admin(auth, branchId);
    return this.sales.undoReconcile(orgId, branchId, id, actor);
  }

  @Post('cash/sessions/:id/movements/:movementId/remove')
  @HttpCode(200)
  removeCashMovement(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Param('id') id: string,
    @Param('movementId') movementId: string,
    @Body() body: { reason?: string },
  ) {
    const { orgId, actor } = this.admin(auth, branchId);
    return this.sales.removeMovement(orgId, branchId, id, movementId, body, actor);
  }

  // ---------- Reservas ----------

  @Get('reservations')
  reservations(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
  ) {
    const { orgId } = this.branchSession(auth, branchId);
    this.saas.assertModuleEntitled(orgId, branchId, 'crm');
    return { reservations: this.crm.listReservations(orgId, branchId) };
  }

  @Patch('reservations/:id')
  updateReservation(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Param('id') id: string,
    @Body() body: CreateReservationInput,
  ) {
    const { orgId, actor } = this.branchSession(auth, branchId);
    this.saas.assertModuleEntitled(orgId, branchId, 'crm');
    const before = this.crm.listReservations(orgId, branchId).find((r) => r.id === id);
    const snapshot = before && { ...before };
    const result = this.crm.updateReservation(orgId, branchId, id, body, actor);
    if (snapshot) void this.automations.reservationChanged(snapshot, result.reservation);
    return result;
  }

  // ---------- Gastos ----------

  @Get('expenses')
  listExpenses(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
  ) {
    const { orgId } = this.financeAdmin(auth, branchId);
    return this.expenses.list(orgId, branchId);
  }

  @Post('expenses')
  createExpense(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: SaveExpenseInput,
  ) {
    const { orgId, actor } = this.financeAdmin(auth, branchId);
    return this.expenses.create(orgId, branchId, body, actor);
  }

  @Post('expenses/import')
  importExpenses(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: { csvText: string; bankAccountId?: string | null },
  ) {
    const { orgId, actor } = this.financeAdmin(auth, branchId);
    return this.expenses.importCsv(orgId, branchId, body, actor);
  }

  @Post('expenses/categories')
  createCategory(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: SaveCategoryInput,
  ) {
    const { orgId, actor } = this.financeAdmin(auth, branchId);
    return this.expenses.saveCategory(orgId, null, body, actor);
  }

  @Patch('expenses/categories/:id')
  updateCategory(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Param('id') id: string,
    @Body() body: SaveCategoryInput,
  ) {
    const { orgId, actor } = this.financeAdmin(auth, branchId);
    return this.expenses.saveCategory(orgId, id, body, actor);
  }

  /** Paga una compra a crédito o una cuenta por pagar */
  @Post('expenses/payables/:id/pay')
  @HttpCode(200)
  payPayable(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Param('id') id: string,
    @Body() body: { bankAccountId: string; paidOn: string },
  ) {
    const { orgId, actor } = this.financeAdmin(auth, branchId);
    return this.finance.settleArAp(orgId, branchId, id, actor, body);
  }

  // ---------- Proveedores ----------

  @Get('suppliers')
  supplierAccounts(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
  ) {
    const { orgId, branchIds } = this.admin(auth, branchId);
    return this.suppliers.overview(orgId, branchIds);
  }

  @Post('suppliers/:id/payments')
  paySupplier(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Param('id') id: string,
    @Body() body: SupplierPaymentInput,
  ) {
    const { orgId, branchIds, actor } = this.financeAdmin(auth, branchId);
    return this.suppliers.pay(orgId, branchIds, id, body, actor);
  }

  @Post('suppliers/:id/charges')
  chargeSupplier(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Param('id') id: string,
    @Body() body: SupplierChargeInput,
  ) {
    const { orgId, branchIds, actor } = this.financeAdmin(auth, branchId);
    return this.suppliers.charge(orgId, branchIds, branchId, id, body, actor);
  }

  @Delete('suppliers/entries/:entryId')
  removeSupplierEntry(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Param('entryId') entryId: string,
  ) {
    const { orgId, branchIds, actor } = this.financeAdmin(auth, branchId);
    return this.suppliers.removeEntry(orgId, branchIds, entryId, actor);
  }

  @Post('expenses/:id/pay')
  @HttpCode(200)
  payExpense(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Param('id') id: string,
    @Body() body: ExpensePaymentInput,
  ) {
    const { orgId, actor } = this.financeAdmin(auth, branchId);
    return this.expenses.pay(orgId, branchId, id, body, actor);
  }

  @Patch('expenses/:id')
  updateExpense(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Param('id') id: string,
    @Body() body: SaveExpenseInput,
  ) {
    const { orgId, actor } = this.financeAdmin(auth, branchId);
    return this.expenses.update(orgId, branchId, id, body, actor);
  }

  @Delete('expenses/:id')
  deleteExpense(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Param('id') id: string,
  ) {
    const { orgId, actor } = this.financeAdmin(auth, branchId);
    return this.expenses.remove(orgId, branchId, id, actor);
  }

  // ---------- Finanzas ----------

  @Get('finance/accounts')
  accounts(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
  ) {
    const { orgId, session } = this.financeAdmin(auth, branchId);
    return {
      today: this.treasury.today(orgId),
      accounts: this.treasury.accounts(orgId),
      drawers: session.allowedBranches.map((b) => ({
        id: drawerId(b.id),
        name: `Caja física · ${b.name}`,
        balanceCents: this.reports.drawerBalanceCents(b.id),
      })),
    };
  }

  @Post('finance/accounts')
  createAccount(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: SaveAccountInput,
  ) {
    const { orgId, actor } = this.financeAdmin(auth, branchId);
    return this.treasury.saveAccount(orgId, null, body, actor);
  }

  @Patch('finance/accounts/:id')
  updateAccount(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Param('id') id: string,
    @Body() body: SaveAccountInput,
  ) {
    const { orgId, actor } = this.financeAdmin(auth, branchId);
    return this.treasury.saveAccount(orgId, id, body, actor);
  }

  @Post('finance/account-transfers')
  transfer(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: InternalTransferInput,
  ) {
    const { orgId, actor } = this.financeAdmin(auth, branchId);
    return this.finance.transferInternal(orgId, branchId, body, actor);
  }

  @Get('finance/receivables')
  receivables(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
  ) {
    const { orgId, branchIds } = this.financeAdmin(auth, branchId);
    return this.treasury.receivables(orgId, branchIds);
  }

  @Post('finance/receivables/settlements')
  settleReceivables(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: SettleReceivablesInput,
  ) {
    const { orgId, branchIds, actor } = this.financeAdmin(auth, branchId);
    return this.treasury.settleReceivables(orgId, branchIds, branchId, body, actor);
  }

  @Delete('finance/receivables/settlements/:id')
  undoSettlement(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Param('id') id: string,
  ) {
    const { orgId, actor } = this.financeAdmin(auth, branchId);
    return this.treasury.undoSettlement(orgId, id, actor);
  }

  @Put('finance/payment-terms')
  saveTerms(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: { terms: PaymentTerms[] },
  ) {
    const { orgId, actor } = this.financeAdmin(auth, branchId);
    return this.treasury.saveTerms(orgId, body.terms, actor);
  }

  @Get('finance/statement')
  statement(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Query('end') end: string,
    @Query('months') months: string | undefined,
    @Query('cost') cost: string | undefined,
    @Query('tips') tips: string | undefined,
    @Query('scope') scope: string | undefined,
  ) {
    const { session, branchIds } = this.financeAdmin(auth, branchId);
    return this.reports.statement(session, {
      branchIds: scope === 'sucursal' ? [branchId] : branchIds,
      endMonth: end,
      count: Number(months) || 3,
      costMode: cost === 'comprada' ? 'comprada' : 'vendida',
      includeTips: tips === '1',
    });
  }

  @Get('finance/cash-flow')
  cashFlow(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Query('mode') mode: string | undefined,
    @Query('from') from: string,
    @Query('to') to: string,
    @Query('frequency') frequency: string | undefined,
    @Query('account') accountId: string | undefined,
  ) {
    const { session } = this.financeAdmin(auth, branchId);
    return this.reports.cashFlow(session, {
      mode: mode === 'previsto' ? 'previsto' : 'realizado',
      from,
      to,
      frequency: frequency === 'semana' || frequency === 'mes' ? frequency : 'dia',
      accountId: accountId || undefined,
    });
  }

  @Get('finance/other-transactions')
  otherTransactions(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
  ) {
    const { orgId } = this.financeAdmin(auth, branchId);
    return { transactions: this.treasury.otherTransactions(orgId) };
  }

  @Post('finance/other-transactions')
  createOtherTransaction(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: OtherTransactionInput,
  ) {
    const { orgId, actor } = this.financeAdmin(auth, branchId);
    return this.treasury.createOtherTransaction(orgId, branchId, body, actor);
  }

  @Delete('finance/other-transactions/:id')
  deleteOtherTransaction(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Param('id') id: string,
  ) {
    const { orgId, actor } = this.financeAdmin(auth, branchId);
    return this.treasury.deleteOtherTransaction(orgId, id, actor);
  }

  @Get('finance/reconciliations')
  reconciliations(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
  ) {
    const { orgId } = this.financeAdmin(auth, branchId);
    return { reconciliations: this.treasury.reconciliations(orgId) };
  }

  @Post('finance/reconciliations')
  createReconciliation(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: Parameters<TreasuryService['createReconciliation']>[1],
  ) {
    const { orgId, actor } = this.financeAdmin(auth, branchId);
    return this.treasury.createReconciliation(orgId, body, actor);
  }

  @Get('finance/reconciliations/:id')
  reconciliation(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Param('id') id: string,
  ) {
    const { orgId } = this.financeAdmin(auth, branchId);
    return this.treasury.reconciliationDetail(orgId, id);
  }

  @Patch('finance/reconciliations/:id')
  updateReconciliation(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Param('id') id: string,
    @Body() body: Parameters<TreasuryService['updateReconciliation']>[2],
  ) {
    const { orgId, actor } = this.financeAdmin(auth, branchId);
    return this.treasury.updateReconciliation(orgId, id, body, actor);
  }

  @Delete('finance/reconciliations/:id')
  deleteReconciliation(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Param('id') id: string,
  ) {
    const { orgId, actor } = this.financeAdmin(auth, branchId);
    return this.treasury.deleteReconciliation(orgId, id, actor);
  }

  /** Pasa la operación a pólizas y dice si los saldos coinciden */
  @Post('finance/accounting-sync')
  @HttpCode(200)
  syncAccounting(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
  ) {
    const { session } = this.branchSession(auth, branchId);
    this.auth.assertOperationalAction(session, 'finanzas.ver');
    return this.reports.syncAccounting(session);
  }
}
