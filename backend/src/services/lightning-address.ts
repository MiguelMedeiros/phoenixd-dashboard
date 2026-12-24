import type { PhoenixdService } from './phoenixd.js';

const REQUEST_TIMEOUT_MS = 30_000;
const MAX_RESPONSE_BYTES = 1_000_000;

// Same rules as phoenixd: a LUD-16 username and a domain name with at least two labels, so that the
// address can't point to anything else than the LNURL record of this user on this domain.
const USERNAME = /^[a-z0-9._+-]+$/;
const DOMAIN =
  /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;

type PhoenixdPayments = Pick<PhoenixdService, 'payLnAddress' | 'payInvoice' | 'decodeInvoice'>;
type PaymentResult = Awaited<ReturnType<PhoenixdService['payInvoice']>>;

interface LightningAddressPayment {
  address: string;
  amountSat: number;
  message?: string;
}

/** phoenixd returns 200 with a `reason` when a payment fails. */
function assertPaid(result: PaymentResult): PaymentResult {
  const { reason } = result as { reason?: string };
  if (reason) {
    throw new Error(reason);
  }
  return result;
}

/** Fetches JSON from an LNURL service, which is not trusted: time and size are bounded. */
async function fetchLnurlJson<T>(url: string): Promise<T> {
  const response = await fetch(url, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  if (!response.ok) {
    throw new Error(`LNURL request failed: ${response.status}`);
  }

  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of response.body ?? []) {
    size += chunk.byteLength;
    if (size > MAX_RESPONSE_BYTES) {
      throw new Error('LNURL response is too large');
    }
    chunks.push(chunk);
  }

  const data = JSON.parse(Buffer.concat(chunks).toString('utf8')) as T & { status?: string };
  if (data.status === 'ERROR') {
    throw new Error(`LNURL error: ${JSON.stringify(data)}`);
  }
  return data;
}

/** Resolves a Lightning Address to an invoice (LUD-16, LUD-06). The invoice is not verified. */
async function requestInvoice({
  address,
  amountSat,
  message,
}: LightningAddressPayment): Promise<string> {
  const [user, domain, ...rest] = address.toLowerCase().split('@');
  if (rest.length > 0 || !USERNAME.test(user) || !DOMAIN.test(domain ?? '')) {
    throw new Error('Invalid Lightning Address format');
  }

  const lnurl = await fetchLnurlJson<{
    tag?: string;
    callback?: string;
    minSendable?: number;
    maxSendable?: number;
    commentAllowed?: number;
  }>(`https://${domain}/.well-known/lnurlp/${user}`);

  if (lnurl.tag !== 'payRequest' || !lnurl.callback) {
    throw new Error('Not a valid LNURL-pay endpoint');
  }

  // LNURL uses millisats
  const amountMsat = amountSat * 1000;
  if (lnurl.minSendable && amountMsat < lnurl.minSendable) {
    throw new Error(`Amount too low. Minimum: ${lnurl.minSendable / 1000} sats`);
  }
  if (lnurl.maxSendable && amountMsat > lnurl.maxSendable) {
    throw new Error(`Amount too high. Maximum: ${lnurl.maxSendable / 1000} sats`);
  }

  const callback = new URL(lnurl.callback);
  callback.searchParams.set('amount', amountMsat.toString());
  if (message && lnurl.commentAllowed && message.length <= lnurl.commentAllowed) {
    callback.searchParams.set('comment', message);
  }

  const { pr } = await fetchLnurlJson<{ pr?: string }>(callback.toString());
  if (!pr) {
    throw new Error('LNURL service did not return an invoice');
  }
  return pr;
}

/**
 * Pays a Lightning Address through phoenixd. When phoenixd can't connect to the address domain, the
 * address is resolved here instead, with the same checks as phoenixd. Any other phoenixd error is
 * final: retrying would bypass the reason why phoenixd refused to pay.
 */
export async function payLightningAddress(
  phoenixd: PhoenixdPayments,
  payment: LightningAddressPayment
): Promise<PaymentResult> {
  const { address, amountSat, message } = payment;
  let result: PaymentResult | undefined;

  try {
    result = await phoenixd.payLnAddress({ address, amountSat, message });
  } catch (error) {
    if (!(error as Error).message.includes('could not connect')) {
      throw error;
    }
    console.log('Phoenixd cannot connect to the address domain, trying manual LNURL resolution...');
  }

  if (result) {
    return assertPaid(result);
  }

  const invoice = await requestInvoice(payment);

  // LUD-06: the invoice amount must be the one chosen by the user, not by the service
  const { amount } = await phoenixd.decodeInvoice(invoice);
  if (amount !== amountSat * 1000) {
    throw new Error('Invoice amount does not match the requested amount');
  }

  return assertPaid(await phoenixd.payInvoice({ invoice, amountSat }));
}
