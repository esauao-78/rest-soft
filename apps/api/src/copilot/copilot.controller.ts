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
  Post,
  Req,
} from '@nestjs/common';
import type { SessionContext } from '@mesa-norte/contracts';
import type { Request } from 'express';
import { AuthService } from '../auth/auth.service';
import { publicApiOrigin } from '../common/web-origin';
import { CopilotService } from './copilot.service';

/** Copiloto en la página de Restia: solo para quien lo tiene activado en Equipo */
@Controller('branches/:branchId/copilot')
export class CopilotController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(CopilotService) private readonly copilot: CopilotService,
  ) {}

  private session(authHeader: string | undefined, branchId: string): SessionContext {
    const session = this.auth.authenticateHeader(authHeader);
    if (!session.allowedBranches.some((b) => b.id === branchId)) {
      throw new ForbiddenException('No tienes acceso a esta sucursal o pertenece a otra empresa.');
    }
    if (!session.allowedViews?.includes('copiloto')) {
      throw new ForbiddenException('El copiloto no está activado para tu cuenta. Pídelo a tu administrador.');
    }
    return session;
  }

  @Get()
  state(@Headers('authorization') auth: string | undefined, @Param('branchId') branchId: string) {
    return this.copilot.state(this.session(auth, branchId), branchId);
  }

  @Delete()
  clear(@Headers('authorization') auth: string | undefined, @Param('branchId') branchId: string) {
    return this.copilot.clear(this.session(auth, branchId), branchId);
  }

  @Post('messages')
  @HttpCode(200)
  ask(
    @Headers('authorization') auth: string | undefined,
    @Headers('origin') origin: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: { text?: unknown },
    @Req() req: Request,
  ) {
    return this.copilot.ask(this.session(auth, branchId), branchId, body?.text, {
      web: origin,
      api: publicApiOrigin(req),
    });
  }

  @Post('proposals/:id')
  @HttpCode(200)
  decide(
    @Headers('authorization') auth: string | undefined,
    @Headers('origin') origin: string | undefined,
    @Param('branchId') branchId: string,
    @Param('id') id: string,
    @Body() body: { accept?: unknown },
    @Req() req: Request,
  ) {
    return this.copilot.decide(this.session(auth, branchId), branchId, id, body?.accept === true, {
      web: origin,
      api: publicApiOrigin(req),
    });
  }
}
