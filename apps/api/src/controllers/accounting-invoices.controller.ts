import { Body, Controller, Get, Headers, HttpCode, Inject, Param, Post, Query } from '@nestjs/common';
import { AccountingInvoicesService } from '../accounting/accounting-invoices.service';
import { FixedAssetsService } from '../accounting/fixed-assets.service';
import { AuthService } from '../auth/auth.service';

/** Facturas ligadas a ventas, compras y gastos, y depreciación de todo el equipo */
@Controller('accounting')
export class AccountingInvoicesController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(AccountingInvoicesService) private readonly invoices: AccountingInvoicesService,
    @Inject(FixedAssetsService) private readonly assets: FixedAssetsService,
  ) {}

  @Get('invoices')
  overview(@Headers('authorization') auth: string | undefined, @Query('month') month?: string) {
    return this.invoices.overview(this.auth.authenticateHeader(auth), month);
  }

  @Post('invoices/:recordId/link')
  @HttpCode(200)
  link(
    @Headers('authorization') auth: string | undefined,
    @Param('recordId') recordId: string,
    @Body() body: { kind?: unknown; id?: unknown },
  ) {
    return this.invoices.link(this.auth.authenticateHeader(auth), recordId, body);
  }

  @Post('invoices/:recordId/unlink')
  @HttpCode(200)
  unlink(@Headers('authorization') auth: string | undefined, @Param('recordId') recordId: string) {
    return this.invoices.unlink(this.auth.authenticateHeader(auth), recordId);
  }

  @Post('invoices/:recordId/expense')
  createExpense(
    @Headers('authorization') auth: string | undefined,
    @Param('recordId') recordId: string,
    @Body() body: { categoryId?: unknown } | undefined,
  ) {
    return this.invoices.createExpense(
      this.auth.authenticateHeader(auth),
      recordId,
      body?.categoryId,
    );
  }

  @Post('assets/depreciate-all')
  @HttpCode(200)
  depreciateAll(
    @Headers('authorization') auth: string | undefined,
    @Body() body: { periodLabel?: string } | undefined,
  ) {
    return this.assets.depreciateAll(this.auth.authenticateHeader(auth), body?.periodLabel ?? '');
  }
}
