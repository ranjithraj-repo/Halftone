import crypto from 'node:crypto';
import { config } from '../config/env.js';

const API_BASE = 'https://api.razorpay.com/v1';

export function getCredentials(storeData) {
  let keyId = config.razorpay.keyId;
  if (!keyId) keyId = String(storeData?.settings?.razorpayKeyId || '').trim();
  const keySecret = config.razorpay.keySecret;
  if (!keyId || !keySecret) {
    return { ok: false, status: 401, error: 'Razorpay API keys are not configured in .env.' };
  }
  return { ok: true, keyId, keySecret };
}

export async function createOrder(payload, { keyId, keySecret }) {
  let res;
  try {
    res = await fetch(`${API_BASE}/orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}`,
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(20_000),
    });
  } catch (err) {
    return { ok: false, status: 500, error: `Razorpay connection failed: ${err.message}` };
  }

  const data = await res.json().catch(() => null);
  if (!res.ok || !data) {
    const msg = data?.error?.description || `Razorpay API error (HTTP ${res.status})`;
    return { ok: false, status: res.status === 401 ? 401 : 500, error: msg };
  }
  return { ok: true, data };
}

export function safeEqualHex(expectedHex, actual) {
  const a = Buffer.from(String(expectedHex));
  const b = Buffer.from(String(actual));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function verifyPaymentSignature(orderId, paymentId, signature, keySecret) {
  const expected = crypto.createHmac('sha256', keySecret).update(`${orderId}|${paymentId}`).digest('hex');
  return safeEqualHex(expected, signature);
}

export function verifyWebhookSignature(rawBody, signature, secret) {
  const expected = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  return safeEqualHex(expected, signature);
}
