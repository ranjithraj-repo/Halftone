import { findByRazorpayOrderId, findEmailSent, markEmailSent, saveOrder, appendOrderCsv } from './orderStore.js';
import { createShipment } from './shiprocket.js';
import { sendOrderEmails } from './mailer.js';
import { createInvoicePdf } from './orderDocuments.js';
import { sendOrderTexts } from './textNotifier.js';
import { upsertCustomerFromOrder } from './crmStore.js';

const locks = new Map();

// Checkout verification and the Razorpay webhook can arrive at the same time;
// serialise per order so Shiprocket/CSV/PDF/emails run exactly once.
function withLock(key, fn) {
  const prev = locks.get(key) || Promise.resolve();
  const next = prev.catch(() => {}).then(fn);
  locks.set(key, next);
  return next.finally(() => {
    if (locks.get(key) === next) locks.delete(key);
  });
}

/** Runs post-confirmation fulfilment, CRM sync, CSV export, invoice PDF generation, and idempotent SMTP emails. */
export async function finalizeConfirmedOrder(rawOrder, storeData) {
  let order = { ...rawOrder };
  const alreadyProcessed = Boolean(order.processed);

  order.status = 'paid';
  if (!order.fulfillment_status || order.fulfillment_status === 'new') {
    order.fulfillment_status = 'confirmed';
  }
  if (order.amount_received === undefined || order.amount_received === null || Number(order.amount_received) === 0) {
    order.amount_received = Number(order.total) || 0;
  }
  if (!order.paid_at) order.paid_at = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  order.processed = true;

  if (!alreadyProcessed) {
    try {
      order = await createShipment(order);
    } catch (err) {
      order.shiprocket_error = err.message;
    }

    try {
      const textRes = await sendOrderTexts(order, storeData);
      if (textRes.configured) order.text_notifications = textRes;
    } catch (err) {
      console.error('[textNotifier]', err.message);
    }
  }

  await saveOrder(order);
  await upsertCustomerFromOrder(order).catch((err) => console.error('[crm] customer upsert failed:', err.message));

  if (!alreadyProcessed) {
    await appendOrderCsv(order);
  }

  const alreadySent = Boolean(order.email_sent) || (await findEmailSent(order.receipt));
  if (!alreadySent) {
    try {
      const invoicePdfBuffer = await createInvoicePdf(order, storeData);
      const emailRes = await sendOrderEmails(order, storeData, { invoicePdfBuffer });
      order.email_notifications = emailRes;

      if (emailRes.customer?.status === 'sent') {
        order = (await markEmailSent(order.receipt, { email_notifications: emailRes })) || {
          ...order,
          email_sent: true,
          email_sent_at: emailRes.at,
        };
      } else {
        order.email_sent = false;
        await saveOrder(order);
      }
    } catch (err) {
      console.error('[mailer]', err.message);
    }
  }

  return order;
}

export function markOrderPaid(razorpayOrderId, paymentId, verifiedVia, storeData) {
  return withLock(razorpayOrderId, async () => {
    const order = await findByRazorpayOrderId(razorpayOrderId);
    if (!order) return null;
    order.razorpay_payment_id = paymentId;
    order.verified_via = verifiedVia;
    return finalizeConfirmedOrder(order, storeData);
  });
}
