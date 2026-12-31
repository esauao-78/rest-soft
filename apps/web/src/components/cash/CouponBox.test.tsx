import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { CouponCheck, PersistedOrder } from '@mesa-norte/contracts';
import { apiClient } from '@/lib/api-client';
import { CouponBox } from './CouponBox';

vi.mock('@/lib/api-client', () => ({ apiClient: { getOrderCoupons: vi.fn() } }));

const reward: CouponCheck = {
  code: 'CANJE-R1',
  label: 'Limonada gratis',
  description: '',
  birthday: false,
  requiresManager: false,
  discountCents: 4_500,
  choices: [],
  lineId: 'l1',
  reason: null,
  fixable: false,
  pointsCost: 50,
};

function Box() {
  const [applied, setApplied] = useState<CouponCheck | null>(null);
  return (
    <CouponBox
      order={{ id: 'o1', branchId: 'b1' } as PersistedOrder}
      customerId="c1"
      applied={applied}
      onApply={setApplied}
    />
  );
}

describe('Premios por puntos al cobrar', () => {
  it('ofrece canjear, dice cuántos puntos cuesta y permite quitarlo', async () => {
    vi.mocked(apiClient.getOrderCoupons).mockResolvedValue({ coupons: [reward] } as never);
    render(<Box />);
    fireEvent.click(await screen.findByRole('button', { name: 'Canjear' }));
    expect(screen.getByText(/se descuentan al confirmar/)).toBeInTheDocument();
    expect(screen.queryByText(/CANJE-R1/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Quitar' }));
    expect(screen.getByText('Cuesta 50 puntos.')).toBeInTheDocument();
  });
});
