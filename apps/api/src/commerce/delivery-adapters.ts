import type {
  ExternalDeliveryConnectorState,
  ExternalDeliveryProvider,
} from '@mesa-norte/contracts';

export interface ExternalDeliveryAdapter {
  readonly provider: ExternalDeliveryProvider;
  canActivate(state: ExternalDeliveryConnectorState): boolean;
  describeStatus(state: ExternalDeliveryConnectorState): string;
}

class BaseDeliveryAdapter implements ExternalDeliveryAdapter {
  constructor(
    public readonly provider: ExternalDeliveryProvider,
    private readonly displayName: string,
  ) {}

  canActivate(state: ExternalDeliveryConnectorState): boolean {
    return (
      state.accessVerified &&
      state.coverageVerified &&
      state.authorizedTestsPassed
    );
  }

  describeStatus(state: ExternalDeliveryConnectorState): string {
    if (!this.canActivate(state)) {
      return `${this.displayName}: inactivo — requiere verificar acceso, cobertura y pruebas autorizadas antes de activarse.`;
    }
    return state.enabled
      ? `${this.displayName}: activo y verificado`
      : `${this.displayName}: listo para activar`;
  }
}

export const DELIVERY_ADAPTERS: Record<
  ExternalDeliveryProvider,
  ExternalDeliveryAdapter
> = {
  uber_direct: new BaseDeliveryAdapter('uber_direct', 'Uber Direct'),
  uber_eats: new BaseDeliveryAdapter('uber_eats', 'Uber Eats'),
  didi_food: new BaseDeliveryAdapter('didi_food', 'DiDi Food'),
  rappi: new BaseDeliveryAdapter('rappi', 'Rappi'),
};
