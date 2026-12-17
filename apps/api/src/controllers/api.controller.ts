import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Headers,
  Inject,
  NotFoundException,
  Param,
  Patch,
  Post,
  Put,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import type {
  BranchFloorResponse,
  FloorState,
  MembershipRole,
  OnboardingState,
  SessionContext,
} from '@mesa-norte/contracts';
import { AuthService } from '../auth/auth.service';
import { TenantStoreService } from '../store/tenant-store.service';

type RequestWithId = Request & { requestId?: string };

const ADMIN_ROLES: readonly MembershipRole[] = ['owner', 'manager'];

@Controller()
export class ApiController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(TenantStoreService) private readonly store: TenantStoreService,
  ) {}

  private requireSession(authHeader?: string): SessionContext {
    return this.auth.authenticateHeader(authHeader);
  }

  private requireAdmin(session: SessionContext): void {
    if (!ADMIN_ROLES.includes(session.role)) {
      throw new ForbiddenException(
        'Solo el dueño o gerente puede realizar esta operación administrativa.',
      );
    }
  }

  private toActor(session: SessionContext) {
    return { userId: session.user.id, fullName: session.user.fullName };
  }

  private assertBranchAccess(session: SessionContext, branchId: string): void {
    const allowed = session.allowedBranches.some((b) => b.id === branchId);
    if (!allowed) {
      throw new ForbiddenException(
        'No tienes acceso a esta sucursal o pertenece a otra empresa.',
      );
    }
  }

  @Get('health')
  health(@Req() req: RequestWithId) {
    return {
      ok: true,
      requestId: req.requestId ?? 'req-health',
      authProvider: this.auth.provider,
      storageMode: process.env.DATABASE_URL ? 'postgresql_prisma' : 'local_tenant_store',
      phase: '02',
    };
  }

  @Get('auth/test-accounts')
  listTestAccounts(@Req() req: RequestWithId) {
    return {
      requestId: req.requestId ?? 'req-accounts',
      authProvider: this.auth.provider,
      accounts: this.store.listTestAccounts(),
    };
  }

  @Post('auth/login')
  login(@Body() body: { email?: string }, @Req() req: RequestWithId) {
    if (!body?.email || typeof body.email !== 'string') {
      throw new BadRequestException('Ingresa un correo electrónico válido.');
    }
    const result = this.auth.loginByEmail(body.email);
    return {
      requestId: req.requestId ?? 'req-login',
      ...result,
    };
  }

  @Get('auth/me')
  me(@Headers('authorization') authHeader: string | undefined, @Req() req: RequestWithId) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-me',
      session,
    };
  }

  @Get('branches/:branchId/floor')
  getBranchFloor(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Req() req: RequestWithId,
  ): BranchFloorResponse {
    const session = this.requireSession(authHeader);
    this.assertBranchAccess(session, branchId);

    const branch = this.store.findBranchScoped(session.organization.id, branchId);
    const floor = this.store.getFloorScoped(session.organization.id, branchId);
    if (!branch || !floor) {
      throw new NotFoundException('Sucursal no encontrada en tu empresa.');
    }

    return {
      requestId: req.requestId ?? 'req-floor',
      branch,
      floor,
    };
  }

  @Put('branches/:branchId/floor')
  saveBranchFloor(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: { floor?: FloorState },
    @Req() req: RequestWithId,
  ): BranchFloorResponse {
    const session = this.requireSession(authHeader);
    this.assertBranchAccess(session, branchId);

    if (!body?.floor || !Array.isArray(body.floor.tables)) {
      throw new BadRequestException('El estado del salón enviado no es válido.');
    }

    const branch = this.store.findBranchScoped(session.organization.id, branchId);
    const saved = this.store.saveFloorScoped(
      session.organization.id,
      branchId,
      body.floor,
      this.toActor(session),
    );
    if (!branch || !saved) {
      throw new NotFoundException('No se pudo guardar el salón de esta sucursal.');
    }

    return {
      requestId: req.requestId ?? 'req-floor-save',
      branch,
      floor: saved,
    };
  }

  @Get('team/members')
  listTeam(
    @Headers('authorization') authHeader: string | undefined,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.requireAdmin(session);

    return {
      requestId: req.requestId ?? 'req-team',
      organization: session.organization,
      branches: session.allowedBranches,
      members: this.store.listOrganizationMembers(session.organization.id),
      invitations: this.store.listOrganizationInvitations(session.organization.id),
    };
  }

  @Post('team/invitations')
  createInvitation(
    @Headers('authorization') authHeader: string | undefined,
    @Body() body: { email?: string; role?: MembershipRole; branchIds?: string[] },
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.requireAdmin(session);

    if (!body?.email || !body.email.includes('@')) {
      throw new BadRequestException('Ingresa un correo electrónico válido para invitar.');
    }
    const role: MembershipRole = body.role ?? 'waiter';
    const branchIds =
      Array.isArray(body.branchIds) && body.branchIds.length > 0
        ? body.branchIds
        : session.allowedBranches.map((b) => b.id);

    const invitation = this.store.createInvitation({
      organizationId: session.organization.id,
      email: body.email,
      role,
      branchIds,
      actor: this.toActor(session),
    });

    return {
      requestId: req.requestId ?? 'req-invite',
      invitation,
    };
  }

  @Post('team/members/:membershipId/revoke')
  revokeMember(
    @Headers('authorization') authHeader: string | undefined,
    @Param('membershipId') membershipId: string,
    @Body() body: { reason?: string },
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.requireAdmin(session);

    const res = this.store.setMembershipStatus({
      organizationId: session.organization.id,
      membershipId,
      status: 'revoked',
      reason: body?.reason || 'Revocación de acceso por gerencia',
      actor: this.toActor(session),
    });

    if (!res.ok) {
      throw new ForbiddenException(res.error ?? 'No se pudo revocar el acceso.');
    }

    return {
      requestId: req.requestId ?? 'req-revoke',
      member: res.member,
    };
  }

  @Post('team/members/:membershipId/restore')
  restoreMember(
    @Headers('authorization') authHeader: string | undefined,
    @Param('membershipId') membershipId: string,
    @Body() body: { reason?: string },
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.requireAdmin(session);

    const res = this.store.setMembershipStatus({
      organizationId: session.organization.id,
      membershipId,
      status: 'active',
      reason: body?.reason || 'Reactivación de acceso por gerencia',
      actor: this.toActor(session),
    });

    if (!res.ok) {
      throw new ForbiddenException(res.error ?? 'No se pudo reactivar el acceso.');
    }

    return {
      requestId: req.requestId ?? 'req-restore',
      member: res.member,
    };
  }

  @Patch('team/members/:membershipId/branches')
  updateMemberBranches(
    @Headers('authorization') authHeader: string | undefined,
    @Param('membershipId') membershipId: string,
    @Body() body: { branchIds?: string[] },
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.requireAdmin(session);

    if (!Array.isArray(body?.branchIds)) {
      throw new BadRequestException('Selecciona al menos una lista válida de sucursales.');
    }

    const res = this.store.updateMembershipBranches({
      organizationId: session.organization.id,
      membershipId,
      branchIds: body.branchIds,
      actor: this.toActor(session),
    });

    if (!res.ok) {
      throw new ForbiddenException(res.error ?? 'No se pudieron actualizar sucursales.');
    }

    return {
      requestId: req.requestId ?? 'req-branches',
      member: res.member,
    };
  }

  @Get('onboarding')
  getOnboarding(
    @Headers('authorization') authHeader: string | undefined,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-onboarding',
      onboarding: this.store.getOnboarding(session.organization.id),
    };
  }

  @Patch('onboarding')
  updateOnboarding(
    @Headers('authorization') authHeader: string | undefined,
    @Body() body: Partial<OnboardingState> & { markCompleted?: boolean },
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.requireAdmin(session);

    const updated = this.store.updateOnboarding(
      session.organization.id,
      body ?? {},
      this.toActor(session),
    );

    return {
      requestId: req.requestId ?? 'req-onboarding-save',
      onboarding: updated,
    };
  }

  @Get('audit')
  listAudit(
    @Headers('authorization') authHeader: string | undefined,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.requireAdmin(session);

    return {
      requestId: req.requestId ?? 'req-audit',
      logs: this.store.listAuditLogs(session.organization.id),
    };
  }
}
