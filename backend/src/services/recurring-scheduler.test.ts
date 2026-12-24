import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const { mockPhoenixd, mockPrisma } = vi.hoisted(() => ({
  mockPhoenixd: {
    payLnAddress: vi.fn(),
    payInvoice: vi.fn(),
    decodeInvoice: vi.fn(),
  },
  mockPrisma: {
    recurringPaymentExecution: { create: vi.fn() },
    recurringPayment: { update: vi.fn() },
    paymentMetadata: { upsert: vi.fn() },
  },
}));

vi.mock('../index.js', () => ({
  phoenixd: mockPhoenixd,
  prisma: mockPrisma,
  broadcastPayment: vi.fn(),
}));

vi.mock('../middleware/auth.js', () => ({ requireAuth: vi.fn() }));

import { executeRecurringPayment } from './recurring-scheduler';

const recurringPayment = {
  id: 'recurring-1',
  contactId: 'contact-1',
  addressId: 'address-1',
  connectionId: null,
  amountSat: 1000,
  frequency: 'daily',
  dayOfWeek: null,
  dayOfMonth: null,
  timeOfDay: '09:00',
  note: null,
  categoryId: null,
  status: 'active',
  nextRunAt: new Date(),
  lastRunAt: null,
  totalPaid: 0,
  paymentCount: 0,
  contact: {
    id: 'contact-1',
    name: 'Alice',
    addresses: [{ id: 'address-1', address: 'alice@domain.com', type: 'lightning_address' }],
  },
};

describe('executeRecurringPayment with the manual LNURL fallback', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    mockPhoenixd.payLnAddress.mockRejectedValue(
      new Error('cannot resolve address: could not connect to domain.com')
    );
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(
          Response.json({ tag: 'payRequest', callback: 'https://domain.com/callback' })
        )
        .mockResolvedValueOnce(Response.json({ pr: 'lnbc-invoice' }))
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('does not pay an invoice for another amount', async () => {
    mockPhoenixd.decodeInvoice.mockResolvedValue({ amount: 50000000 });
    mockPhoenixd.payInvoice.mockResolvedValue({ paymentId: 'pay-1', paymentHash: 'hash' });

    const result = await executeRecurringPayment(recurringPayment);

    expect(result.success).toBe(false);
    expect(mockPhoenixd.payInvoice).not.toHaveBeenCalled();
  });

  it('records a payment that phoenixd could not send as failed', async () => {
    mockPhoenixd.decodeInvoice.mockResolvedValue({ amount: 1000000 });
    mockPhoenixd.payInvoice.mockResolvedValue({ reason: 'not enough funds' });

    const result = await executeRecurringPayment(recurringPayment);

    expect(result).toEqual({ success: false, error: 'not enough funds' });
    expect(mockPrisma.recurringPaymentExecution.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ status: 'failed' }),
    });
  });
});
