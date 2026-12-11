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

function getValidVariants(prod) {
  if (!prod || prod.productType === 'standalone') return [];
  return Array.isArray(prod.variants)
    ? prod.variants.filter((v) => v && String(v.label || '').trim())
    : [];
}

function resolveProductVariant(prod, requestedVariant) {
  const variants = getValidVariants(prod);
  if (!variants.length) return { ok: true, variant: null };

  const reqLabel = String(requestedVariant || '').trim().toLowerCase();
  if (reqLabel) {
    const match = variants.find((v) => String(v.label || '').trim().toLowerCase() === reqLabel);
    if (!match) {
      return { ok: false, error: `Selected option "${requestedVariant}" is no longer available for ${prod.name || prod.id}.` };
    }
    return { ok: true, variant: match };
  }
  const fallback = variants.find((v) => v.isDefault) || variants[0];
  return { ok: true, variant: fallback };
}

function isProductOrVariantSoldOut(prod, variant = null) {
  if (!prod) return false;
  if (prod.soldOut === true) return true;
  if (variant && variant.soldOut === true) return true;
  const variants = getValidVariants(prod);
  if (variants.length > 0 && variants.every((v) => v.soldOut === true)) return true;
  return false;
}

function resolveShipDims(prod, defaults, variant = null) {
  const varShip = variant?.shipping && typeof variant.shipping === 'object' ? variant.shipping : null;
  const prodShip = prod?.shipping && typeof prod.shipping === 'object' ? prod.shipping : {};
  const ship = varShip || prodShip;
  return {
    w: Math.max(0.05, Number(ship.weightKg ?? prodShip.weightKg ?? defaults.weightKg) || defaults.weightKg),
    l: Math.max(1, Number(ship.lengthCm ?? prodShip.lengthCm ?? defaults.lengthCm) || defaults.lengthCm),
    b: Math.max(1, Number(ship.breadthCm ?? prodShip.breadthCm ?? defaults.breadthCm) || defaults.breadthCm),
    h: Math.max(0.5, Number(ship.heightCm ?? prodShip.heightCm ?? defaults.heightCm) || defaults.heightCm),
  };
}

export function buildServerOrderDraft(rawItems, rawCouponCode, storeData) {
  if (!Array.isArray(storeData?.products) || !storeData.products.length) {
    return { ok: false, status: 500, error: 'Store catalog could not be loaded on the server.' };
  }

  const catalog = new Map(storeData.products.filter((p) => p?.id).map((p) => [String(p.id), p]));
  const d = config.shiprocket.defaults;
  const rules = Array.isArray(storeData.cartSuggestions) && storeData.cartSuggestions.length
    ? storeData.cartSuggestions
    : (storeData.freeGift?.enabled && storeData.freeGift?.productId
      ? [{
        id: 'legacy-free-gift',
        active: true,
        productId: storeData.freeGift.productId,
        variant: '',
        matchMode: 'all',
        triggerProductIds: [],
        minOrder: storeData.freeGift.minOrder ?? 500,
        rewardType: 'free',
        offerPrice: 0,
      }]
      : []);

  const regularRaw = rawItems.filter((i) => !i.isCartOffer && !i.isFreeGift);
  const offerRaw = rawItems.filter((i) => i.isCartOffer || i.isFreeGift);

  const items = [];
  const paidProductIds = new Set();
  let paidSubtotal = 0;
  let subtotal = 0;
  let totalCost = 0;
  let totalWeight = 0;
  let maxLength = 0;
  let maxBreadth = 0;
  let totalHeight = 0;

  for (const item of regularRaw) {
    const prod = catalog.get(item.productId);
    if (!prod) {
      return { ok: false, status: 400, error: 'Invalid product or quantity in cart. Please refresh and try again.' };
    }
    const variantRes = resolveProductVariant(prod, item.variant);
    if (!variantRes.ok) {
      return { ok: false, status: 400, error: variantRes.error };
    }
    const selectedVar = variantRes.variant;
    if (isProductOrVariantSoldOut(prod, selectedVar)) {
      const soldName = (selectedVar && selectedVar.name && selectedVar.name.trim()) || prod.name || prod.id;
      const optNote = selectedVar ? ` (${selectedVar.label})` : '';
      return { ok: false, status: 400, error: `"${soldName}${optNote}" is currently sold out and cannot be ordered.` };
    }
    const baseUnitPrice = Math.round(Number(selectedVar ? selectedVar.price : prod.price) || 0);
    if (baseUnitPrice <= 0) {
      return { ok: false, status: 400, error: `Invalid price for ${prod.name || prod.id}` };
    }
    const qty = item.quantity;
    const rawBd = (selectedVar && selectedVar.bulkDiscount && typeof selectedVar.bulkDiscount === 'object')
      ? selectedVar.bulkDiscount
      : prod.bulkDiscount;
    const bd = rawBd && typeof rawBd === 'object' ? rawBd : null;
    const bulkMin = Math.max(2, Math.round(Number(bd?.minQty) || 10));
    const bulkPct = Math.min(99, Math.max(0, Number(bd?.discountPercent) || 0));
    const bulkApplied = Boolean(bd && bd.enabled === true && bulkPct > 0 && qty >= bulkMin);
    const unitPrice = bulkApplied
      ? Math.max(1, Math.round((baseUnitPrice * (100 - bulkPct)) / 100))
      : baseUnitPrice;
    const lineTotal = unitPrice * qty;
    const rawCost = selectedVar && selectedVar.costPrice !== undefined ? selectedVar.costPrice : prod.costPrice;
    const unitCost = Math.max(0, Math.round(Number(rawCost) || 0));
    paidSubtotal += lineTotal;
    subtotal += lineTotal;
    totalCost += unitCost * qty;
    paidProductIds.add(String(prod.id));

    const { w, l, b, h } = resolveShipDims(prod, d, selectedVar);
    totalWeight += w * qty;
    maxLength = Math.max(maxLength, l);
    maxBreadth = Math.max(maxBreadth, b);
    totalHeight += h * qty;

    const modeKey = String(prod.mode || '');
    const modeLabel = String(storeData.modes?.[modeKey]?.label || modeKey);
    const baseVariantText = selectedVar ? String(selectedVar.label).trim() : '';
    const variantText = bulkApplied
      ? `${baseVariantText ? `${baseVariantText} · ` : ''}Bulk ${bulkPct}% off (${bulkMin}+)`
      : baseVariantText;
    items.push({
      productId: String(prod.id),
      sku: String((selectedVar && selectedVar.sku) || prod.sku || ''),
      name: String((selectedVar && selectedVar.name && selectedVar.name.trim()) || prod.name || ''),
      modeLabel,
      variantLabel: variantText ? (baseVariantText ? String(prod.variantLabel || 'Option').trim() : 'Bulk Tier') : '',
      variant: variantText,
      color: item.color || 'Standard',
      texture: item.texture || 'Standard Stock',
      quantity: qty,
      price: unitPrice,
      costPrice: unitCost,
      lineTotal,
      weightKg: round(w, 3),
    });
  }

  const seenRules = new Set();
  for (const item of offerRaw) {
    const prod = catalog.get(item.productId);
    if (!prod) {
      return { ok: false, status: 400, error: 'Invalid cart suggestion product. Please refresh and try again.' };
    }
    const rule = rules.find((r) => String(r.id) === String(item.offerRuleId || ''))
      || (item.isFreeGift ? rules.find((r) => r.active !== false && r.productId === item.productId) : null);
    if (!rule || rule.active === false || String(rule.productId) !== String(prod.id)) {
      return { ok: false, status: 400, error: 'This cart suggestion offer is not currently active.' };
    }
    const ruleKey = String(rule.id);
    if (seenRules.has(ruleKey) || item.quantity !== 1) {
      return { ok: false, status: 400, error: 'Each promotional suggestion may only be claimed once per order.' };
    }
    seenRules.add(ruleKey);

    const minOrder = Math.max(0, Math.round(Number(rule.minOrder) || 0));
    const matchMode = rule.matchMode === 'selected' ? 'selected' : 'all';
    const triggers = Array.isArray(rule.triggerProductIds) ? rule.triggerProductIds.filter(Boolean) : [];
    const matchesTrigger = matchMode === 'selected' ? triggers.some((id) => paidProductIds.has(id)) : paidProductIds.size > 0;
    if (!matchesTrigger) {
      return { ok: false, status: 400, error: `Selected trigger items are required in cart for ${prod.name}.` };
    }
    if (paidSubtotal < minOrder) {
      return {
        ok: false,
        status: 400,
        error: `Offer for ${prod.name} requires a minimum order of ₹${minOrder.toLocaleString('en-IN')}.`,
      };
    }

    const variants = getValidVariants(prod);
    const chosenVar = rule.variant
      ? variants.find((v) => String(v.label).trim().toLowerCase() === String(rule.variant).trim().toLowerCase())
      : (variants.find((v) => v.isDefault) || variants[0] || null);
    if (isProductOrVariantSoldOut(prod, chosenVar)) {
      return { ok: false, status: 400, error: `"${prod.name || prod.id}" is currently sold out.` };
    }
    const regularPrice = Math.round(Number(chosenVar ? chosenVar.price : prod.price || 0));
    const rewardType = rule.rewardType === 'discounted' ? 'discounted' : 'free';
    const rawOffer = Math.max(0, Math.round(Number(rule.offerPrice) || 0));
    const unitPrice = rewardType === 'free'
      ? 0
      : (regularPrice > 0 ? Math.max(1, Math.min(regularPrice, rawOffer || 1)) : Math.max(1, rawOffer || 1));
    const rawCost = chosenVar && chosenVar.costPrice !== undefined ? chosenVar.costPrice : prod.costPrice;
    const unitCost = Math.max(0, Math.round(Number(rawCost) || 0));

    subtotal += unitPrice;
    totalCost += unitCost;
    const { w, l, b, h } = resolveShipDims(prod, d, chosenVar);
    totalWeight += w;
    maxLength = Math.max(maxLength, l);
    maxBreadth = Math.max(maxBreadth, b);
    totalHeight += h;

    const modeKey = String(prod.mode || '');
    const modeLabel = String(storeData.modes?.[modeKey]?.label || modeKey);
    const isFree = rewardType === 'free';
    items.push({
      productId: String(prod.id),
      sku: String((chosenVar && chosenVar.sku) || prod.sku || ''),
      name: String(prod.name || ''),
      modeLabel,
      variantLabel: isFree ? 'Free Gift' : 'Cart Offer',
      variant: chosenVar
        ? `${chosenVar.label} · ${isFree ? `Free ₹${minOrder}+` : `Offer ₹${unitPrice}`}`
        : (isFree ? `Free with ₹${minOrder.toLocaleString('en-IN')}+ order` : `Special cart rate ₹${unitPrice.toLocaleString('en-IN')}`),
      color: 'Standard',
      texture: 'Standard Stock',
      quantity: 1,
      price: unitPrice,
      costPrice: unitCost,
      lineTotal: unitPrice,
      isFreeGift: isFree,
      isCartOffer: true,
      offerRuleId: ruleKey,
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

  const baseShipping = Math.max(0, Math.round(Number(storeData.settings?.shippingFee) || 0));
  const freeAbove = Math.max(0, Math.round(Number(storeData.settings?.freeShippingThreshold) || 0));
  const shipping = freeAbove > 0 && subtotal >= freeAbove ? 0 : baseShipping;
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
