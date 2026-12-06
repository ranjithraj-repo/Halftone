import { config } from '../config/env.js';
import { getStoreData } from '../services/storeData.js';
import * as razorpay from '../services/razorpay.js';
import { saveOrder, generateReceipt } from '../services/orderStore.js';
import { markOrderPaid, finalizeConfirmedOrder } from '../services/orderProcessing.js';
import { evaluateCoupon } from '../services/couponService.js';
import { upsertCustomerFromOrder } from '../services/crmStore.js';

const isoNow = () => new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
const round = (n, digits) => Number(n.toFixed(digits));

/** POST /api/coupons/validate — checks a coupon code against an order subtotal. */
export async function validateCoupon(req, res) {
  const storeData = await getStoreData();
  const result = evaluateCoupon(req.body.code, req.body.subtotal, storeData);
  if (!result.ok) {
    return res.status(400).json({ ok: false, error: result.error });
  }
  return res.json({ ok: true, coupon: result.coupon, discount: result.discount });
}

function buildServerOrderDraft(rawItems, rawCouponCode, storeData) {
  if (!Array.isArray(storeData?.products) || !storeData.products.length) {
    return { ok: false, status: 500, error: 'Store catalog could not be loaded on the server.' };
  }

  const catalog = new Map(storeData.products.filter((p) => p?.id).map((p) => [String(p.id), p]));
  const d = config.shiprocket.defaults;

  const items = [];
  let subtotal = 0;
  let totalCost = 0;
  let totalWeight = 0;
  let maxLength = 0;
  let maxBreadth = 0;
  let totalHeight = 0;

  for (const item of rawItems) {
    const prod = catalog.get(item.productId);
    if (!prod) {
      return { ok: false, status: 400, error: 'Invalid product or quantity in cart. Please refresh and try again.' };
    }
    const unitPrice = Math.round(Number(prod.price) || 0);
    if (unitPrice <= 0) {
      return { ok: false, status: 400, error: `Invalid price for ${prod.name || prod.id}` };
    }
    const qty = item.quantity;
    const lineTotal = unitPrice * qty;
    const unitCost = Math.max(0, Math.round(Number(prod.costPrice) || 0));
    subtotal += lineTotal;
    totalCost += unitCost * qty;

    const ship = prod.shipping && typeof prod.shipping === 'object' ? prod.shipping : {};
    const w = Math.max(0.05, Number(ship.weightKg ?? d.weightKg) || d.weightKg);
    const l = Math.max(1, Number(ship.lengthCm ?? d.lengthCm) || d.lengthCm);
    const b = Math.max(1, Number(ship.breadthCm ?? d.breadthCm) || d.breadthCm);
    const h = Math.max(0.5, Number(ship.heightCm ?? d.heightCm) || d.heightCm);
    totalWeight += w * qty;
    maxLength = Math.max(maxLength, l);
    maxBreadth = Math.max(maxBreadth, b);
    totalHeight += h * qty;

    const modeKey = String(prod.mode || '');
    items.push({
      productId: String(prod.id),
      sku: String(prod.sku || ''),
      name: String(prod.name || ''),
      modeLabel: String(storeData.modes?.[modeKey]?.label || modeKey),
      color: item.color || 'Standard',
      texture: item.texture || 'Standard Stock',
      quantity: qty,
      price: unitPrice,
      costPrice: unitCost,
      lineTotal,
      weightKg: round(w, 3),
    });
  }

  const pkg = {
    weight: round(Math.max(0.1, totalWeight), 3),
    length: round(Math.max(1, maxLength), 1),
    breadth: round(Math.max(1, maxBreadth), 1),
    height: round(Math.max(1, Math.min(60, totalHeight)), 1),
  };

  let discount = 0;
  let couponCode = '';
  if (String(rawCouponCode || '').trim()) {
    const couponCheck = evaluateCoupon(rawCouponCode, subtotal, storeData);
    if (!couponCheck.ok) {
      return { ok: false, status: 400, error: couponCheck.error };
    }
    discount = couponCheck.discount;
    couponCode = couponCheck.coupon.code;
  }

  const shipping = Math.max(0, Math.round(Number(storeData.settings?.shippingFee) || 0));
  const total = Math.max(0, subtotal - discount) + shipping;

  return { ok: true, items, pkg, subtotal, discount, couponCode, shipping, total, totalCost };
}

/** POST /api/orders — prices are recalculated from the server catalog; client prices are never trusted. */
export async function createOrder(req, res) {
  const { items: rawItems, customer, couponCode: rawCouponCode } = req.body;
  const storeData = await getStoreData();

  const creds = razorpay.getCredentials(storeData);
  if (!creds.ok) return res.status(creds.status).json({ ok: false, error: creds.error });

  const draft = buildServerOrderDraft(rawItems, rawCouponCode, storeData);
  if (!draft.ok) return res.status(draft.status).json({ ok: false, error: draft.error });

  const amountPaise = draft.total * 100;
  if (amountPaise < 100) {
    return res.status(400).json({ ok: false, error: 'Order amount must be at least ₹1 (100 paise).' });
  }

  const receipt = await generateReceipt();
  const rzp = await razorpay.createOrder(
    {
      amount: amountPaise,
      currency: 'INR',
      receipt,
      notes: {
        customer_name: customer.name,
        customer_phone: customer.phone,
        customer_email: customer.email,
        pincode: customer.pincode,
        ...(draft.couponCode ? { coupon_code: draft.couponCode } : {}),
      },
    },
    creds,
  );
  if (!rzp.ok) return res.status(rzp.status).json({ ok: false, error: rzp.error });

  const orderRecord = {
    receipt,
    razorpay_order_id: rzp.data.id,
    razorpay_payment_id: null,
    status: 'pending',
    fulfillment_status: 'new',
    source: 'storefront',
    processed: false,
    created_at: isoNow(),
    paid_at: null,
    subtotal: draft.subtotal,
    discount: draft.discount,
    coupon_code: draft.couponCode,
    shipping: draft.shipping,
    total: draft.total,
    cost: draft.totalCost,
    amount_received: 0,
    currency: 'INR',
    items: draft.items,
    package: draft.pkg,
    customer,
  };
  await saveOrder(orderRecord);
  await upsertCustomerFromOrder(orderRecord).catch((err) => console.error('[crm] customer upsert failed:', err.message));

  return res.json({
    ok: true,
    key_id: creds.keyId,
    order_id: rzp.data.id,
    amount: amountPaise,
    currency: 'INR',
    receipt,
    subtotal: draft.subtotal,
    discount: draft.discount,
    coupon_code: draft.couponCode,
    shipping: draft.shipping,
    total: draft.total,
    brand_name: String(storeData.settings?.brandName || 'Halftoned.in'),
  });
}

/** POST /api/orders/qa — confirms an order straight to OMS/CRM/notifications when QA Mode is enabled in Editor. */
export async function createQaOrder(req, res) {
  const { items: rawItems, customer, couponCode: rawCouponCode } = req.body;
  const storeData = await getStoreData();

  if (storeData?.settings?.qaMode !== true) {
    return res.status(403).json({
      ok: false,
      error: 'QA Mode is currently OFF. Enable QA Mode in the Editor and publish to confirm without payment gateway.',
    });
  }

  const draft = buildServerOrderDraft(rawItems, rawCouponCode, storeData);
  if (!draft.ok) return res.status(draft.status).json({ ok: false, error: draft.error });

  const receipt = await generateReceipt();
  const order = await finalizeConfirmedOrder(
    {
      receipt,
      razorpay_order_id: `QA-${receipt}`,
      razorpay_payment_id: `QA-PAY-${receipt}`,
      status: 'paid',
      fulfillment_status: 'confirmed',
      source: 'qa',
      qa_mode: true,
      verified_via: 'qa_mode',
      processed: false,
      created_at: isoNow(),
      paid_at: isoNow(),
      subtotal: draft.subtotal,
      discount: draft.discount,
      coupon_code: draft.couponCode,
      shipping: draft.shipping,
      total: draft.total,
      cost: draft.totalCost,
      amount_received: draft.total,
      currency: 'INR',
      items: draft.items,
      package: draft.pkg,
      customer,
    },
    storeData,
  );

function formatPublicOrder(order) {
  return {
    receipt: order.receipt,
    razorpay_order_id: order.razorpay_order_id,
    razorpay_payment_id: order.razorpay_payment_id,
    status: order.status,
    fulfillment_status: order.fulfillment_status,
    source: order.source,
    qa_mode: Boolean(order.qa_mode),
    subtotal: order.subtotal,
    discount: order.discount,
    coupon_code: order.coupon_code,
    shipping: order.shipping,
    total: order.total,
    customer: order.customer,
    items: order.items,
    email_status: order.email_notifications?.customer?.status || 'not_configured',
  };
}

  return res.status(201).json({
    ok: true,
    qa: true,
    order: formatPublicOrder(order),
  });
}

/** POST /api/orders/verify — called by the browser after Razorpay checkout succeeds. */
export async function verifyPayment(req, res) {
  const { razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: signature } = req.body;

  const storeData = await getStoreData();
  const creds = razorpay.getCredentials(storeData);
  if (!creds.ok) return res.status(creds.status).json({ ok: false, error: creds.error });

  if (!razorpay.verifyPaymentSignature(orderId, paymentId, signature, creds.keySecret)) {
    return res.status(400).json({ ok: false, error: 'Payment signature verification failed.' });
  }

  const order = await markOrderPaid(orderId, paymentId, 'checkout_verify', storeData);
  if (!order) return res.status(404).json({ ok: false, error: 'Matching order record not found on server.' });

  return res.json({
    ok: true,
    order: formatPublicOrder(order),
  });
}
