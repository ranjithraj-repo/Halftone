import { findByRazorpayOrderId, saveOrder, appendOrderCsv } from './orderStore.js';
import { createShipment } from './shiprocket.js';
import { sendOrderEmails } from './mailer.js';
import { upsertCustomerFromOrder } from './crmStore.js';

const locks = new Map();

// Checkout verification and the Razorpay webhook can arrive at the same time;
// serialise per order so Shiprocket/CSV/emails run exactly once.
function withLock(key, fn) {
  const prev = locks.get(key) || Promise.resolve();
  const next = prev.catch(() => {}).then(fn);
  locks.set(key, next);
  return next.finally(() => {
    if (locks.get(key) === next) locks.delete(key);
  });
}

export function markOrderPaid(razorpayOrderId, paymentId, verifiedVia, storeData) {
  return withLock(razorpayOrderId, async () => {
    let order = await findByRazorpayOrderId(razorpayOrderId);
    if (!order) return null;

    const alreadyProcessed = Boolean(order.processed);
    order.status = 'paid';
    if (!order.fulfillment_status || order.fulfillment_status === 'new') {
      order.fulfillment_status = 'confirmed';
    }
    if (order.amount_received === undefined || order.amount_received === null || Number(order.amount_received) === 0) {
      order.amount_received = Number(order.total) || 0;
    }
    order.razorpay_payment_id = paymentId;
    if (!order.paid_at) order.paid_at = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
    order.verified_via = verifiedVia;
    order.processed = true;

    if (!alreadyProcessed) {
      try {
        order = await createShipment(order);
      } catch (err) {
        order.shiprocket_error = err.message;
      }
    }

    await saveOrder(order);
    await upsertCustomerFromOrder(order).catch((err) => console.error('[crm] customer upsert failed:', err.message));

    if (!alreadyProcessed) {
      await appendOrderCsv(order);
      sendOrderEmails(order, storeData).catch((err) => console.error('[mailer]', err.message));
    }
    return order;
  });
}
