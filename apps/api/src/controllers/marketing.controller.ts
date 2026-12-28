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
import type { SaveTaskInput, UpdateAutomationsInput } from '@mesa-norte/contracts';
import { AuthService } from '../auth/auth.service';
import { AutomationsService } from '../crm/automations.service';
import { CustomerInsightsService } from '../crm/customer-insights.service';
import { TasksService } from '../crm/tasks.service';
import { SaasBillingService } from '../saas/saas-billing.service';

/** Ficha del cliente, tareas y automatizaciones de una sucursal */
@Controller('branches/:branchId')
export class MarketingController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(SaasBillingService) private readonly saas: SaasBillingService,
    @Inject(CustomerInsightsService) private readonly insights: CustomerInsightsService,
    @Inject(TasksService) private readonly tasks: TasksService,
    @Inject(AutomationsService) private readonly automations: AutomationsService,
  ) {}

  private session(authHeader: string | undefined, branchId: string) {
    const session = this.auth.authenticateHeader(authHeader);
    if (!session.allowedBranches.some((b) => b.id === branchId)) {
      throw new ForbiddenException('No tienes acceso a esta sucursal o pertenece a otra empresa.');
    }
    return session;
  }

  private manager(authHeader: string | undefined, branchId: string) {
    const session = this.session(authHeader, branchId);
    if (session.role !== 'owner' && session.role !== 'manager') {
      throw new ForbiddenException('Solo el dueño o gerente puede usar las automatizaciones.');
    }
    this.saas.assertModuleEntitled(session.organization.id, branchId, 'crm');
    return {
      organizationId: session.organization.id,
      actor: { userId: session.user.id, fullName: session.user.fullName },
    };
  }

  // ---------- Clientes ----------

  @Get('crm/insights')
  customerInsights(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
  ) {
    const session = this.session(auth, branchId);
    return {
      insights: this.insights.insights(
        session.organization.id,
        session.allowedBranches.map((b) => b.id),
      ),
    };
  }

  @Get('crm/customers/:customerId/profile')
  customerProfile(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Param('customerId') customerId: string,
  ) {
    const session = this.session(auth, branchId);
    return this.insights.profile(
      session.organization.id,
      session.allowedBranches.map((b) => b.id),
      customerId,
    );
  }

  // ---------- Tareas ----------

  @Get('tasks')
  listTasks(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
  ) {
    return this.tasks.list(this.session(auth, branchId), branchId);
  }

  @Post('tasks')
  createTask(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: SaveTaskInput,
  ) {
    return this.tasks.save(this.session(auth, branchId), branchId, null, body ?? {});
  }

  @Patch('tasks/:id')
  updateTask(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Param('id') id: string,
    @Body() body: SaveTaskInput,
  ) {
    return this.tasks.save(this.session(auth, branchId), branchId, id, body ?? {});
  }

  @Patch('tasks/:id/status')
  setTaskStatus(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Param('id') id: string,
    @Body() body: { status?: unknown },
  ) {
    return this.tasks.setStatus(this.session(auth, branchId), branchId, id, body?.status);
  }

  @Delete('tasks/:id')
  removeTask(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Param('id') id: string,
  ) {
    return this.tasks.remove(this.session(auth, branchId), branchId, id);
  }

  // ---------- Automatizaciones ----------

  @Get('automations')
  automationsState(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
  ) {
    const { organizationId } = this.manager(auth, branchId);
    return this.automations.state(organizationId, branchId);
  }

  @Patch('automations')
  updateAutomations(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: UpdateAutomationsInput,
  ) {
    const { organizationId, actor } = this.manager(auth, branchId);
    return this.automations.update(organizationId, branchId, body ?? {}, actor);
  }

  @Post('automations/runs/:id/retry')
  @HttpCode(200)
  retryRun(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Param('id') id: string,
  ) {
    const { organizationId } = this.manager(auth, branchId);
    return this.automations.retry(organizationId, branchId, id);
  }
}
