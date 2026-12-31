import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { APPS } from '@/lib/installable-apps';
import { InstallApp } from './InstallApp';

const device = (ua: string) => vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(ua);

describe('Página para instalar una app', () => {
  beforeEach(() => vi.stubGlobal('matchMedia', () => ({ matches: false })));
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('en iPhone explica los pasos porque Safari no tiene botón de instalar', () => {
    device('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari');
    render(<InstallApp app={APPS.repartidor} />);
    expect(screen.getByText(/Agregar a pantalla de inicio/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Instalar app' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Usarla sin instalar' })).toHaveAttribute(
      'href',
      '/repartidor',
    );
  });

  it('en Android instala con el botón y, si el navegador no deja, muestra los pasos', async () => {
    device('Mozilla/5.0 (Linux; Android 15) Chrome');
    render(<InstallApp app={APPS.mesero} />);
    expect(screen.queryByText('Cómo instalarla')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Instalar app' }));
    expect(await screen.findByText(/menú ⋮/)).toBeInTheDocument();
  });
});
