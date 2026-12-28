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
} from '@nestjs/common';
import { AuthService } from '../auth/auth.service';
import { StockCountsService } from '../inventory/stock-counts.service';
import { DataResetService } from '../ops/data-reset.service';

/** Conteos físicos de una sucursal y borrado de datos de la empresa */
@Controller()
export class OperationsController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(StockCountsService) private readonly counts: StockCountsService,
    @Inject(DataResetService) private readonly resets: DataResetService,
  ) {}

  private branch(authHeader: string | undefined, branchId: string) {
    const session = this.auth.authenticateHeader(authHeader);
    if (!session.allowedBranches.some((b) => b.id === branchId)) {
      throw new ForbiddenException('No tienes acceso a esta sucursal o pertenece a otra empresa.');
    }
    if (session.role !== 'owner' && session.role !== 'manager') {
      throw new ForbiddenException('Solo el dueño o gerente puede hacer conteos.');
    }
    return {
      organizationId: session.organization.id,
      actor: { userId: session.user.id, fullName: session.user.fullName },
    };
  }

  private owner(authHeader: string | undefined) {
    const session = this.auth.authenticateHeader(authHeader);
    if (session.role !== 'owner') {
      throw new ForbiddenException('Solo el dueño puede borrar los datos del restaurante.');
    }
    return {
      organizationId: session.organization.id,
      actor: { userId: session.user.id, fullName: session.user.fullName },
    };
  }

  @Get('branches/:branchId/inventory/stock-counts')
  listCounts(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
  ) {
    const { organizationId } = this.branch(auth, branchId);
    return this.counts.list(organizationId, branchId);
  }

  @Post('branches/:branchId/inventory/stock-counts')
  startCount(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: { ingredientIds?: unknown },
  ) {
    const { organizationId, actor } = this.branch(auth, branchId);
    return this.counts.start(organizationId, branchId, body?.ingredientIds, actor);
  }

  @Patch('branches/:branchId/inventory/stock-counts/:id')
  saveCount(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Param('id') id: string,
    @Body() body: { lines?: unknown },
  ) {
    const { organizationId } = this.branch(auth, branchId);
    return this.counts.save(organizationId, branchId, id, body?.lines);
  }

  @Post('branches/:branchId/inventory/stock-counts/:id/finish')
  @HttpCode(200)
  finishCount(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Param('id') id: string,
  ) {
    const { organizationId, actor } = this.branch(auth, branchId);
    return this.counts.finish(organizationId, branchId, id, actor);
  }

  @Delete('branches/:branchId/inventory/stock-counts/:id')
  removeCount(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Param('id') id: string,
  ) {
    const { organizationId, actor } = this.branch(auth, branchId);
    return this.counts.remove(organizationId, branchId, id, actor);
  }

  @Get('organization/data-reset')
  resetState(@Headers('authorization') auth: string | undefined) {
    return this.resets.state(this.owner(auth).organizationId);
  }

  @Post('organization/data-reset/:kind')
  @HttpCode(200)
  reset(
    @Headers('authorization') auth: string | undefined,
    @Param('kind') kind: string,
    @Body() body: { confirm?: unknown },
  ) {
    const { organizationId, actor } = this.owner(auth);
    return this.resets.reset(organizationId, kind, body?.confirm, actor);
  }
}
