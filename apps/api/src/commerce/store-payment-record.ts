import type { StorePaymentStatus } from '@mesa-norte/contracts';
import type { StorefrontCheckoutInput } from './commerce.service';

/** Pago de un carrito de la tienda. El pedido nace hasta que Mercado Pago lo confirma. */
export interface StorePaymentRecord {
  /** También es la referencia externa en Mercado Pago */
  id: string;
  organizationId: string;
  branchId: string;
  slug: string;
  trackingToken: string;
  sellerId: string;
  test: boolean;
  amountCents: number;
  status: StorePaymentStatus;
  detail: string;
  url: string;
  /** Se borra al crear el pedido o al vencer: tiene datos del cliente */
  input: StorefrontCheckoutInput | null;
  requestKey: string | null;
  paymentId: string | null;
  orderId: string | null;
  refundedCents: number;
  /** Claves de reembolsos ya aplicados, para no repetirlos si se pierde la respuesta */
  refundKeys: string[];
  createdAt: string;
  expiresAt: string;
}
