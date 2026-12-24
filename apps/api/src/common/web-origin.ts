import { BadRequestException } from '@nestjs/common';

/** Dirección de la web a la que regresa Mercado Pago: la configurada o la que hizo la petición */
export function trustedWebOrigin(requestOrigin: string | undefined): string {
  try {
    const url = new URL(process.env.RESTIA_WEB_ORIGIN?.trim() || (requestOrigin ?? ''));
    if (url.protocol === 'https:' || url.hostname === 'localhost') return url.origin;
  } catch {
    // Se informa abajo
  }
  throw new BadRequestException('Abre Restia desde su dirección https para continuar.');
}
