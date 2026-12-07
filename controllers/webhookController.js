import { config } from '../config/env.js';
import { getStoreData } from '../services/storeData.js';
import { verifyWebhookSignature } from '../services/razorpay.js';
import { markOrderPaid } from '../services/orderProcessing.js';

/** POST /api/webhooks/razorpay — req.body is the raw Buffer (signature is computed over raw bytes). */
export async function razorpayWebhook(req, res) {
  const secret = config.razorpay.webhookSecret;
  if (!secret || secret.includes('REPLACE_WITH')) {
    return res.status(500).json({ ok: false, error: 'Webhook secret not configured.' });
  }

  const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
  const signature = req.get('x-razorpay-signature') || '';
  if (!signature || !verifyWebhookSignature(rawBody, signature, secret)) {
    return res.status(400).json({ ok: false, error: 'Invalid webhook signature.' });
  }

  let event;
  try {
    event = JSON.parse(rawBody.toString('utf8'));
  } catch {
    return res.status(400).json({ ok: false, error: 'Invalid payload.' });
  }

  const type = String(event?.event || '');
  if (type === 'payment.captured' || type === 'order.paid') {
    const payment = event.payload?.payment?.entity || {};
    const orderEntity = event.payload?.order?.entity || {};
    const orderId = String(payment.order_id || orderEntity.id || '');
    const paymentId = String(payment.id || '');
    const payStatus = String(payment.status || '').toLowerCase();
    const ordStatus = String(orderEntity.status || '').toLowerCase();
    const isPaid = payStatus === 'captured' || payStatus === 'paid' || ordStatus === 'paid';
    if (orderId && paymentId && isPaid) {
      await markOrderPaid(orderId, paymentId, `webhook:${type}`, await getStoreData());
    }
  }

  return res.json({ ok: true });
}
