import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import express from 'express';
import request from 'supertest';

// Use vi.hoisted to create mocks that work with hoisted vi.mock calls
const {
  mockCreateInvoice,
  mockCreateOffer,
  mockGetLnAddress,
  mockGetSwapInAddress,
  mockPayInvoice,
  mockPayOffer,
  mockPayLnAddress,
  mockSendToAddress,
  mockBumpFee,
  mockDecodeInvoice,
  mockDecodeOffer,
  mockExportCsv,
} = vi.hoisted(() => ({
  mockCreateInvoice: vi.fn(),
  mockCreateOffer: vi.fn(),
  mockGetLnAddress: vi.fn(),
  mockGetSwapInAddress: vi.fn(),
  mockPayInvoice: vi.fn(),
  mockPayOffer: vi.fn(),
  mockPayLnAddress: vi.fn(),
  mockSendToAddress: vi.fn(),
  mockBumpFee: vi.fn(),
  mockDecodeInvoice: vi.fn(),
  mockDecodeOffer: vi.fn(),
  mockExportCsv: vi.fn(),
}));

// Mock the auth middleware to allow all requests
vi.mock('../middleware/auth.js', () => ({
  requireAuth: (_req: unknown, _res: unknown, next: () => void) => next(),
  AuthenticatedRequest: {},
}));

// Mock the phoenixd service
vi.mock('../index.js', () => ({
  phoenixd: {
    createInvoice: mockCreateInvoice,
    createOffer: mockCreateOffer,
    getLnAddress: mockGetLnAddress,
    getSwapInAddress: mockGetSwapInAddress,
    payInvoice: mockPayInvoice,
    payOffer: mockPayOffer,
    payLnAddress: mockPayLnAddress,
    sendToAddress: mockSendToAddress,
    bumpFee: mockBumpFee,
    decodeInvoice: mockDecodeInvoice,
    decodeOffer: mockDecodeOffer,
    exportCsv: mockExportCsv,
  },
}));

import { phoenixdRouter } from './phoenixd';

const mockPhoenixd = {
  createInvoice: mockCreateInvoice,
  createOffer: mockCreateOffer,
  getLnAddress: mockGetLnAddress,
  getSwapInAddress: mockGetSwapInAddress,
  payInvoice: mockPayInvoice,
  payOffer: mockPayOffer,
  payLnAddress: mockPayLnAddress,
  sendToAddress: mockSendToAddress,
  bumpFee: mockBumpFee,
  decodeInvoice: mockDecodeInvoice,
  decodeOffer: mockDecodeOffer,
  exportCsv: mockExportCsv,
};

describe('Phoenixd Routes', () => {
  let app: express.Express;
  let consoleSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.resetAllMocks();
    // Silence console.error during tests (expected errors from route handlers)
    consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    app = express();
    app.use(express.json());
    app.use('/api/phoenixd', phoenixdRouter);
  });

  afterEach(() => {
    consoleSpy.mockRestore();
  });

  describe('POST /createinvoice', () => {
    it('should create invoice with all parameters', async () => {
      const mockInvoice = {
        amountSat: 5000,
        paymentHash: 'a'.repeat(64),
        serialized: 'lnbc50u1...',
      };

      mockPhoenixd.createInvoice.mockResolvedValueOnce(mockInvoice);

      const response = await request(app).post('/api/phoenixd/createinvoice').send({
        description: 'Test payment',
        amountSat: '5000',
        expirySeconds: '3600',
        externalId: 'ext-1',
      });

      expect(response.status).toBe(200);
      expect(response.body).toEqual(mockInvoice);
    });

    it('should create zero-amount invoice', async () => {
      mockPhoenixd.createInvoice.mockResolvedValueOnce({
        amountSat: 0,
        paymentHash: 'b'.repeat(64),
        serialized: 'lnbc1...',
      });

      const response = await request(app)
        .post('/api/phoenixd/createinvoice')
        .send({ description: 'Variable amount' });

      expect(response.status).toBe(200);
      expect(response.body.amountSat).toBe(0);
    });

    it('should use default description when none provided', async () => {
      mockPhoenixd.createInvoice.mockResolvedValueOnce({
        amountSat: 1000,
        paymentHash: 'c'.repeat(64),
        serialized: 'lnbc10u1...',
      });

      await request(app).post('/api/phoenixd/createinvoice').send({ amountSat: '1000' });

      expect(mockPhoenixd.createInvoice).toHaveBeenCalledWith(
        expect.objectContaining({
          description: 'Phoenixd Dashboard Payment',
        })
      );
    });

    it('should handle invoice creation error', async () => {
      mockPhoenixd.createInvoice.mockRejectedValueOnce(new Error('Failed to create invoice'));

      const response = await request(app)
        .post('/api/phoenixd/createinvoice')
        .send({ amountSat: '1000' });

      expect(response.status).toBe(500);
      expect(response.body.error).toBe('Failed to create invoice');
    });
  });

  describe('POST /createoffer', () => {
    it('should create bolt12 offer', async () => {
      const mockOffer = { offer: 'lno1...' };

      mockPhoenixd.createOffer.mockResolvedValueOnce(mockOffer);

      const response = await request(app)
        .post('/api/phoenixd/createoffer')
        .send({ description: 'My offer', amountSat: '10000' });

      expect(response.status).toBe(200);
      expect(response.body).toHaveProperty('offer');
    });

    it('should create offer without amount', async () => {
      mockPhoenixd.createOffer.mockResolvedValueOnce({ offer: 'lno1noamount...' });

      const response = await request(app)
        .post('/api/phoenixd/createoffer')
        .send({ description: 'Tips accepted' });

      expect(response.status).toBe(200);
      expect(mockPhoenixd.createOffer).toHaveBeenCalledWith({
        description: 'Tips accepted',
        amountSat: undefined,
      });
    });
  });

  describe('GET /getlnaddress', () => {
    it('should return lightning address', async () => {
      mockPhoenixd.getLnAddress.mockResolvedValueOnce('user@example.com');

      const response = await request(app).get('/api/phoenixd/getlnaddress');

      expect(response.status).toBe(200);
      expect(response.body).toEqual({ address: 'user@example.com' });
    });

    it('should handle missing lightning address', async () => {
      mockPhoenixd.getLnAddress.mockRejectedValueOnce(new Error('LN address not configured'));

      const response = await request(app).get('/api/phoenixd/getlnaddress');

      expect(response.status).toBe(500);
    });
  });

  describe('GET /getswapinaddress', () => {
    it('should return the current swap-in address', async () => {
      mockPhoenixd.getSwapInAddress.mockResolvedValueOnce({
        address: 'bc1qswapin',
        index: 7,
      });

      const response = await request(app).get('/api/phoenixd/getswapinaddress');

      expect(response.status).toBe(200);
      expect(response.body).toEqual({ address: 'bc1qswapin', index: 7 });
    });
  });

  describe('POST /payinvoice', () => {
    const mockPaymentResult = {
      recipientAmountSat: 1000,
      routingFeeSat: 10,
      paymentId: 'pay-1',
      paymentHash: 'a'.repeat(64),
      paymentPreimage: 'b'.repeat(64),
    };

    it('should pay invoice successfully', async () => {
      mockPhoenixd.payInvoice.mockResolvedValueOnce(mockPaymentResult);

      const response = await request(app)
        .post('/api/phoenixd/payinvoice')
        .send({ invoice: 'lnbc100n1...' });

      expect(response.status).toBe(200);
      expect(response.body).toEqual(mockPaymentResult);
    });

    it('should pay invoice with specified amount', async () => {
      mockPhoenixd.payInvoice.mockResolvedValueOnce(mockPaymentResult);

      await request(app)
        .post('/api/phoenixd/payinvoice')
        .send({ invoice: 'lnbc1...', amountSat: '5000' });

      expect(mockPhoenixd.payInvoice).toHaveBeenCalledWith({
        invoice: 'lnbc1...',
        amountSat: 5000,
      });
    });

    it('should handle payment failure', async () => {
      mockPhoenixd.payInvoice.mockRejectedValueOnce(new Error('Route not found'));

      const response = await request(app)
        .post('/api/phoenixd/payinvoice')
        .send({ invoice: 'lnbc1...' });

      expect(response.status).toBe(500);
      expect(response.body.error).toBe('Route not found');
    });

    it('should handle insufficient balance', async () => {
      mockPhoenixd.payInvoice.mockRejectedValueOnce(new Error('Insufficient balance'));

      const response = await request(app)
        .post('/api/phoenixd/payinvoice')
        .send({ invoice: 'lnbc1000000n1...' });

      expect(response.status).toBe(500);
    });

    it('should handle phoenixd returning reason field in response', async () => {
      // When phoenixd returns HTTP 200 but with a reason field indicating failure
      // Use type assertion since phoenixd can return error responses with different shape
      mockPhoenixd.payInvoice.mockResolvedValueOnce({
        reason: 'payment could not be sent through existing channels',
      });

      const response = await request(app)
        .post('/api/phoenixd/payinvoice')
        .send({ invoice: 'lnbc1...' });

      expect(response.status).toBe(500);
      expect(response.body.error).toBe('payment could not be sent through existing channels');
    });

    it('should handle phoenixd returning no_route_to_recipient reason', async () => {
      mockPhoenixd.payInvoice.mockResolvedValueOnce({
        reason: 'no_route_to_recipient',
      });

      const response = await request(app)
        .post('/api/phoenixd/payinvoice')
        .send({ invoice: 'lnbc1...' });

      expect(response.status).toBe(500);
      expect(response.body.error).toBe('no_route_to_recipient');
    });
  });

  describe('POST /payoffer', () => {
    it('should pay bolt12 offer', async () => {
      const mockResult = {
        recipientAmountSat: 5000,
        routingFeeSat: 20,
        paymentId: 'pay-2',
        paymentHash: 'c'.repeat(64),
        paymentPreimage: 'd'.repeat(64),
      };

      mockPhoenixd.payOffer.mockResolvedValueOnce(mockResult);

      const response = await request(app).post('/api/phoenixd/payoffer').send({
        offer: 'lno1...',
        amountSat: '5000',
        message: 'Great work!',
      });

      expect(response.status).toBe(200);
      expect(mockPhoenixd.payOffer).toHaveBeenCalledWith({
        offer: 'lno1...',
        amountSat: 5000,
        message: 'Great work!',
      });
    });
  });

  describe('POST /paylnaddress', () => {
    it('should pay to lightning address', async () => {
      const mockResult = {
        recipientAmountSat: 1000,
        routingFeeSat: 5,
        paymentId: 'pay-3',
        paymentHash: 'e'.repeat(64),
        paymentPreimage: 'f'.repeat(64),
      };

      mockPhoenixd.payLnAddress.mockResolvedValueOnce(mockResult);

      const response = await request(app).post('/api/phoenixd/paylnaddress').send({
        address: 'user@getalby.com',
        amountSat: '1000',
        message: 'Thanks!',
      });

      expect(response.status).toBe(200);
      expect(response.body).toEqual(mockResult);
    });

    it('should handle invalid lightning address', async () => {
      mockPhoenixd.payLnAddress.mockRejectedValueOnce(new Error('Invalid lightning address'));

      const response = await request(app)
        .post('/api/phoenixd/paylnaddress')
        .send({ address: 'invalid', amountSat: '1000' });

      expect(response.status).toBe(500);
    });

    it('should handle phoenixd returning reason field in LN address payment', async () => {
      // When phoenixd returns HTTP 200 but with a reason field indicating failure
      // Use type assertion since phoenixd can return error responses with different shape
      mockPhoenixd.payLnAddress.mockResolvedValueOnce({
        reason: 'payment could not be sent through existing channels',
      });

      const response = await request(app).post('/api/phoenixd/paylnaddress').send({
        address: 'user@getalby.com',
        amountSat: '1000',
      });

      expect(response.status).toBe(500);
      expect(response.body.error).toBe('payment could not be sent through existing channels');
    });

    describe('manual LNURL fallback', () => {
      const payment = {
        recipientAmountSat: 1000,
        routingFeeSat: 5,
        paymentId: 'pay-fallback',
        paymentHash: 'a'.repeat(64),
        paymentPreimage: 'b'.repeat(64),
      };
      const mockFetch = vi.fn();

      function serveLnurl(invoice = { pr: 'lnbc-invoice' }) {
        mockFetch
          .mockResolvedValueOnce(
            Response.json({
              tag: 'payRequest',
              callback: 'https://domain.com/callback',
              minSendable: 1000,
              maxSendable: 100000000,
            })
          )
          .mockResolvedValueOnce(Response.json(invoice));
      }

      function pay(address = 'user@domain.com') {
        return request(app).post('/api/phoenixd/paylnaddress').send({ address, amountSat: '1000' });
      }

      beforeEach(() => {
        vi.stubGlobal('fetch', mockFetch);
        vi.spyOn(console, 'log').mockImplementation(() => {});
        mockPhoenixd.payLnAddress.mockRejectedValue(
          new Error(
            'Phoenixd API error: 500 - cannot resolve address: could not connect to domain.com'
          )
        );
      });

      afterEach(() => {
        vi.unstubAllGlobals();
      });

      it('should pay the invoice when its amount is the requested one', async () => {
        serveLnurl();
        mockPhoenixd.decodeInvoice.mockResolvedValueOnce({ amount: 1000000 });
        mockPhoenixd.payInvoice.mockResolvedValueOnce(payment);

        const response = await pay();

        expect(response.status).toBe(200);
        expect(response.body).toEqual(payment);
        expect(mockFetch.mock.calls[0][0]).toBe('https://domain.com/.well-known/lnurlp/user');
        expect(mockFetch.mock.calls[1][0]).toBe('https://domain.com/callback?amount=1000000');
        expect(mockPhoenixd.payInvoice).toHaveBeenCalledWith({
          invoice: 'lnbc-invoice',
          amountSat: 1000,
        });
      });

      it.each([
        ['larger', { amount: 50000000 }],
        ['smaller', { amount: 999000 }],
        ['missing', {}],
      ])('should not pay an invoice whose amount is %s', async (_case, decoded) => {
        serveLnurl();
        mockPhoenixd.decodeInvoice.mockResolvedValueOnce(decoded);
        mockPhoenixd.payInvoice.mockResolvedValueOnce(payment);

        const response = await pay();

        expect(response.status).toBe(500);
        expect(response.body.error).toContain('does not match the requested amount');
        expect(mockPhoenixd.payInvoice).not.toHaveBeenCalled();
      });

      it.each([
        "invoice's amount doesn't match input",
        'response from domain.com is too large',
        'amount too small (min=5000000 msat)',
      ])('should not retry an address phoenixd rejected: %s', async (reason) => {
        mockPhoenixd.payLnAddress.mockReset();
        mockPhoenixd.payLnAddress.mockRejectedValueOnce(
          new Error(`Phoenixd API error: 500 - cannot resolve address: ${reason}`)
        );

        const response = await pay();

        expect(response.status).toBe(500);
        expect(response.body.error).toContain(reason);
        expect(mockFetch).not.toHaveBeenCalled();
      });

      it.each(['user@domain.com/path', 'user@domain.com:8443', 'a/../b@domain.com', 'user@host'])(
        'should not fetch the malformed address %s',
        async (address) => {
          const response = await pay(address);

          expect(response.status).toBe(500);
          expect(response.body.error).toBe('Invalid Lightning Address format');
          expect(mockFetch).not.toHaveBeenCalled();
        }
      );

      it('should reject an oversized LNURL response', async () => {
        mockFetch.mockResolvedValueOnce(new Response(' '.repeat(1000001)));

        const response = await pay();

        expect(response.status).toBe(500);
        expect(response.body.error).toContain('too large');
      });

      it('should fail when the address domain is unreachable', async () => {
        mockFetch.mockRejectedValueOnce(new Error('fetch failed'));

        expect((await pay()).status).toBe(500);
        expect(mockPhoenixd.payInvoice).not.toHaveBeenCalled();
      });
    });

    it('should pass message parameter to phoenixd', async () => {
      const mockResult = {
        recipientAmountSat: 1000,
        routingFeeSat: 5,
        paymentId: 'pay-4',
        paymentHash: 'g'.repeat(64),
        paymentPreimage: 'h'.repeat(64),
      };

      mockPhoenixd.payLnAddress.mockResolvedValueOnce(mockResult);

      await request(app).post('/api/phoenixd/paylnaddress').send({
        address: 'user@getalby.com',
        amountSat: '1000',
        message: 'Payment for services',
      });

      expect(mockPhoenixd.payLnAddress).toHaveBeenCalledWith({
        address: 'user@getalby.com',
        amountSat: 1000,
        message: 'Payment for services',
      });
    });
  });

  describe('POST /sendtoaddress', () => {
    it('should send on-chain payment', async () => {
      mockPhoenixd.sendToAddress.mockResolvedValueOnce('onchain-tx-id-123');

      const response = await request(app).post('/api/phoenixd/sendtoaddress').send({
        address: 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4',
        amountSat: '50000',
        feerateSatByte: '10',
      });

      expect(response.status).toBe(200);
      expect(response.body).toEqual({ txId: 'onchain-tx-id-123' });
    });

    it('should handle invalid bitcoin address', async () => {
      mockPhoenixd.sendToAddress.mockRejectedValueOnce(new Error('Invalid address'));

      const response = await request(app).post('/api/phoenixd/sendtoaddress').send({
        address: 'invalid-address',
        amountSat: '50000',
        feerateSatByte: '10',
      });

      expect(response.status).toBe(500);
    });
  });

  describe('POST /bumpfee', () => {
    it('should bump transaction fee', async () => {
      mockPhoenixd.bumpFee.mockResolvedValueOnce('new-tx-id-456');

      const response = await request(app)
        .post('/api/phoenixd/bumpfee')
        .send({ feerateSatByte: '20' });

      expect(response.status).toBe(200);
      expect(response.body).toEqual({ txId: 'new-tx-id-456' });
      expect(mockPhoenixd.bumpFee).toHaveBeenCalledWith(20);
    });

    it('should handle no pending transactions', async () => {
      mockPhoenixd.bumpFee.mockRejectedValueOnce(new Error('No pending transactions'));

      const response = await request(app)
        .post('/api/phoenixd/bumpfee')
        .send({ feerateSatByte: '20' });

      expect(response.status).toBe(500);
    });
  });

  describe('POST /decodeinvoice', () => {
    it('should decode bolt11 invoice', async () => {
      const mockDecoded = {
        chain: 'mainnet',
        amount: 100000,
        paymentHash: 'a'.repeat(64),
        description: 'Test payment',
        minFinalCltvExpiryDelta: 40,
        paymentSecret: 'b'.repeat(64),
        timestampSeconds: 1700000000,
      };

      mockPhoenixd.decodeInvoice.mockResolvedValueOnce(mockDecoded);

      const response = await request(app)
        .post('/api/phoenixd/decodeinvoice')
        .send({ invoice: 'lnbc1m1...' });

      expect(response.status).toBe(200);
      expect(response.body).toEqual(mockDecoded);
    });

    it('should handle invalid invoice', async () => {
      mockPhoenixd.decodeInvoice.mockRejectedValueOnce(new Error('Invalid invoice format'));

      const response = await request(app)
        .post('/api/phoenixd/decodeinvoice')
        .send({ invoice: 'invalid' });

      expect(response.status).toBe(500);
    });

    it('should handle expired invoice', async () => {
      mockPhoenixd.decodeInvoice.mockRejectedValueOnce(new Error('Invoice expired'));

      const response = await request(app)
        .post('/api/phoenixd/decodeinvoice')
        .send({ invoice: 'lnbc1expired...' });

      expect(response.status).toBe(500);
    });
  });

  describe('POST /decodeoffer', () => {
    it('should decode bolt12 offer', async () => {
      const mockDecoded = {
        chain: 'mainnet',
        chainHashes: ['hash1', 'hash2'],
      };

      mockPhoenixd.decodeOffer.mockResolvedValueOnce(mockDecoded);

      const response = await request(app)
        .post('/api/phoenixd/decodeoffer')
        .send({ offer: 'lno1...' });

      expect(response.status).toBe(200);
      expect(response.body).toEqual(mockDecoded);
    });

    it('should handle invalid offer', async () => {
      mockPhoenixd.decodeOffer.mockRejectedValueOnce(new Error('Invalid offer'));

      const response = await request(app)
        .post('/api/phoenixd/decodeoffer')
        .send({ offer: 'invalid' });

      expect(response.status).toBe(500);
    });
  });

  describe('POST /export', () => {
    it('should export payments as CSV', async () => {
      const csvData = 'date,type,amount\n2024-01-01,incoming,1000';

      mockPhoenixd.exportCsv.mockResolvedValueOnce(csvData);

      const response = await request(app)
        .post('/api/phoenixd/export')
        .send({ from: '1704067200', to: '1706745600' });

      expect(response.status).toBe(200);
      expect(response.body).toEqual({ message: csvData });
    });

    it('should export all payments when no dates specified', async () => {
      mockPhoenixd.exportCsv.mockResolvedValueOnce('all,data');

      const response = await request(app).post('/api/phoenixd/export').send({});

      expect(response.status).toBe(200);
      expect(mockPhoenixd.exportCsv).toHaveBeenCalledWith(undefined, undefined);
    });
  });
});
