import { findByReceipt, sanitizeReceipt, saveOrder } from '../services/orderStore.js';
import { trackShipment } from '../services/shiprocket.js';

/** GET|POST /api/orders/track — public order status lookup by receipt reference. */
export async function trackOrder(req, res) {
  const raw = req.method === 'POST' ? req.body?.order_id : req.query.order_id;
  const receipt = sanitizeReceipt(typeof raw === 'string' ? raw.slice(0, 60) : '');
  if (!receipt) {
    return res.status(400).json({ ok: false, error: 'Please enter a valid order reference (e.g. HT-20261204-123).' });
  }

  const order = await findByReceipt(receipt);
  if (!order) return res.status(404).json({ ok: false, error: 'Order reference not found.' });

  const live = await trackShipment(order);

  if (live.ok) {
    let updated = false;
    if (live.awb_code && !order.shiprocket_awb) {
      order.shiprocket_awb = live.awb_code;
      updated = true;
    }
    if (live.courier_name && !order.shiprocket_courier) {
      order.shiprocket_courier = live.courier_name;
      updated = true;
    }
    if (updated) await saveOrder(order);
  }

  const FULFILLMENT_LABELS = {
    new: 'Order Received',
    confirmed: 'Order Confirmed',
    printing: 'Printing in Pressroom',
    packed: 'Packed / Ready for Dispatch',
    shipped: 'Shipped',
    delivered: 'Delivered',
    cancelled: 'Cancelled',
  };

  let status;
  if (order.status === 'cancelled' || order.fulfillment_status === 'cancelled') {
    status = 'Cancelled';
  } else if (order.status === 'refunded') {
    status = 'Refunded';
  } else if (live.ok && live.current_status) {
    status = live.current_status;
  } else if (order.fulfillment_status && FULFILLMENT_LABELS[order.fulfillment_status]) {
    status = FULFILLMENT_LABELS[order.fulfillment_status];
  } else if (order.status === 'paid') {
    status = order.shiprocket_order_id ? 'Packed / Ready for Dispatch' : 'Payment Confirmed';
  } else if (order.status === 'cod') {
    status = 'Cash on Delivery — Confirmed';
  } else {
    status = 'Pending Payment';
  }

  const c = order.customer || {};
  return res.json({
    ok: true,
    tracking: {
      receipt: String(order.receipt || receipt),
      status,
      paid_at: String(order.paid_at || ''),
      city: String(c.city || ''),
      state: String(c.state || ''),
      total: Number(order.total) || 0,
      items: (order.items || []).map((i) => ({ name: String(i.name || ''), quantity: Number(i.quantity) || 1 })),
      awb_code: String(live.awb_code || order.shiprocket_awb || ''),
      courier_name: String(live.courier_name || order.shiprocket_courier || ''),
      etd: String(live.etd || ''),
      track_url: String(live.track_url || order.tracking_url || ''),
      activities: live.activities || [],
    },
  });
}
