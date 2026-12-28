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
  Req,
} from '@nestjs/common';
import type { SaveFormInput, SubmitFormInput } from '@mesa-norte/contracts';
import type { Request } from 'express';
import { AuthService } from '../auth/auth.service';
import { FormsService } from '../crm/forms.service';
import { SaasBillingService } from '../saas/saas-billing.service';

/** Formularios, encuestas y cuestionarios de una sucursal */
@Controller('branches/:branchId/forms')
export class FormsController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(SaasBillingService) private readonly saas: SaasBillingService,
    @Inject(FormsService) private readonly forms: FormsService,
  ) {}

  private manager(authHeader: string | undefined, branchId: string) {
    const session = this.auth.authenticateHeader(authHeader);
    if (!session.allowedBranches.some((b) => b.id === branchId)) {
      throw new ForbiddenException('No tienes acceso a esta sucursal o pertenece a otra empresa.');
    }
    if (session.role !== 'owner' && session.role !== 'manager') {
      throw new ForbiddenException('Solo el dueño o gerente puede ver los formularios.');
    }
    this.saas.assertModuleEntitled(session.organization.id, branchId, 'crm');
    return {
      organizationId: session.organization.id,
      actor: { userId: session.user.id, fullName: session.user.fullName },
    };
  }

  @Get()
  list(@Headers('authorization') auth: string | undefined, @Param('branchId') branchId: string) {
    return this.forms.state(this.manager(auth, branchId).organizationId, branchId);
  }

  @Post()
  create(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: SaveFormInput,
  ) {
    const { organizationId, actor } = this.manager(auth, branchId);
    return this.forms.save(organizationId, branchId, null, body ?? {}, actor);
  }

  @Patch('google-review')
  saveReviewUrl(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: { url?: unknown },
  ) {
    const { organizationId, actor } = this.manager(auth, branchId);
    return this.forms.saveReviewUrl(organizationId, branchId, body?.url, actor);
  }

  @Patch(':id')
  update(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Param('id') id: string,
    @Body() body: SaveFormInput,
  ) {
    const { organizationId, actor } = this.manager(auth, branchId);
    return this.forms.save(organizationId, branchId, id, body ?? {}, actor);
  }

  @Delete(':id')
  remove(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Param('id') id: string,
  ) {
    const { organizationId, actor } = this.manager(auth, branchId);
    return this.forms.remove(organizationId, branchId, id, actor);
  }

  @Get(':id/responses')
  responses(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Param('id') id: string,
  ) {
    return this.forms.responses(this.manager(auth, branchId).organizationId, branchId, id);
  }

  @Delete(':id/responses/:responseId')
  removeResponse(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Param('id') id: string,
    @Param('responseId') responseId: string,
  ) {
    const { organizationId, actor } = this.manager(auth, branchId);
    return this.forms.removeResponse(organizationId, branchId, id, responseId, actor);
  }
}

/** Lo que abre el cliente desde el enlace o el QR, sin sesión */
@Controller('public/forms')
export class PublicFormsController {
  constructor(@Inject(FormsService) private readonly forms: FormsService) {}

  @Get(':slug')
  view(@Param('slug') slug: string) {
    return this.forms.publicForm(slug);
  }

  @Post(':slug')
  @HttpCode(200)
  submit(@Param('slug') slug: string, @Body() body: SubmitFormInput, @Req() req: Request) {
    // El último valor lo escribe el proxy del servidor; los anteriores los puede inventar el visitante
    const connection = req.header('x-forwarded-for')?.split(',').at(-1)?.trim() || req.ip || '';
    return this.forms.submit(slug, body ?? ({} as SubmitFormInput), connection);
  }
}
