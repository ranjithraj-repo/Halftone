import { config } from '../config/env.js';
import { getStoreData } from '../services/storeData.js';
import {
  listOrders,
  findByReceipt,
  saveOrder,
  deleteOrder,
  generateReceipt,
  appendOrderCsv,
  removeReceiptsFromCsv,
  getOrderCost,
  getOrderAmountReceived,
  isQaOrder,
} from '../services/orderStore.js';
import { createShipment, isConfigured as isShiprocketConfigured } from '../services/shiprocket.js';
import { sendOrderEmails, sendOrderInvoiceEmail } from '../services/mailer.js';
import { createInvoicePdf, renderInvoicePrintDocument, renderStickerPrintDocument, renderPressroomSheetDocument } from '../services/orderDocuments.js';
import { evaluateCoupon } from '../services/couponService.js';
import { upsertCustomerFromOrder } from '../services/crmStore.js';
import { getStagingData, addStagingBatch, removeStagingBatch, pruneProductFromBatches } from '../services/stagingStore.js';
import {
  getOrderItemKey,
  getOrderStagingCounts,
  buildStagingSnapshot,
  allocateStagingProcess,
} from '../services/stagingAggregator.js';
import { httpError } from '../services/fsUtil.js';

const isoNow = () => new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
const round = (n, digits) => Number(n.toFixed(digits));

function decorateOrder(order, catalog) {
  const trashed = Boolean(order.trashed);
  const cost = getOrderCost(order, catalog);
  const amountReceived = getOrderAmountReceived(order);
  const shipping = Math.max(0, Math.round(Number(order.shipping) || 0));
  const stg = getOrderStagingCounts(order);
  return {
    ...order,
    trashed,
    staged: Boolean(order.staged),
    staged_at: order.staged_at || null,
    staged_pending_qty: order.staged && !trashed ? stg.pendingQty : 0,
    staged_processed_qty: stg.processedQty,
    qa_mode: isQaOrder(order),
    fulfillment_status: order.fulfillment_status || (order.status === 'paid' ? 'confirmed' : order.status === 'cancelled' ? 'cancelled' : 'new'),
    cost,
    amount_received: amountReceived,
    profit: !trashed && amountReceived > 0 ? amountReceived - cost - shipping : 0,
  };
}

function buildOmsListPayload(orders, storeData, stagingData) {
  const catalog = new Map((storeData?.products || []).filter((p) => p?.id).map((p) => [String(p.id), p]));
  const decorated = orders.map((o) => decorateOrder(o, catalog));
  const active = decorated.filter((o) => !o.trashed);

  const summary = {
    totalOrders: active.length,
    newOrPending: active.filter((o) => ['new', 'confirmed'].includes(o.fulfillment_status) && o.status !== 'cancelled').length,
    inProduction: active.filter((o) => ['printing', 'packed'].includes(o.fulfillment_status)).length,
    shippedOrDelivered: active.filter((o) => ['shipped', 'delivered'].includes(o.fulfillment_status)).length,
    cancelled: active.filter((o) => o.status === 'cancelled' || o.fulfillment_status === 'cancelled').length,
    totalReceived: active.reduce((sum, o) => sum + o.amount_received, 0),
    trashedOrders: decorated.length - active.length,
  };

  return {
    orders: decorated,
    summary,
    staging: buildStagingSnapshot(orders, storeData, stagingData),
  };
}

/** GET /api/admin/oms/orders */
export async function listOmsOrders(_req, res) {
  const [orders, storeData, stagingData] = await Promise.all([listOrders(), getStoreData(), getStagingData()]);
  const payload = buildOmsListPayload(orders, storeData, stagingData);

  return res.json({
    ok: true,
    ...payload,
    shiprocketConfigured: isShiprocketConfigured(),
    smtpConfigured: config.mail.enabled,
    textMessagingConfigured: config.messaging.configured,
  });
}

/** POST /api/admin/oms/orders — creates a manual / WhatsApp / walk-in order in OMS. */
export async function createManualOrder(req, res) {
  const body = req.body;
  const storeData = await getStoreData();
  const catalog = new Map((storeData?.products || []).filter((p) => p?.id).map((p) => [String(p.id), p]));
  const d = config.shiprocket.defaults;

  const items = [];
  let subtotal = 0;
  let computedCost = 0;
  let totalWeight = 0;
  let maxLength = 0;
  let maxBreadth = 0;
  let totalHeight = 0;

  for (const rawItem of body.items) {
    const prod = catalog.get(String(rawItem.productId || ''));
    const unitPrice = Math.max(0, Math.round(Number(rawItem.price) || 0));
    const unitCost =
      rawItem.costPrice !== undefined
        ? Math.max(0, Math.round(Number(rawItem.costPrice) || 0))
        : Math.max(0, Math.round(Number(prod?.costPrice) || 0));
    const qty = rawItem.quantity;
    const lineTotal = unitPrice * qty;
    subtotal += lineTotal;
    computedCost += unitCost * qty;

    const ship = prod?.shipping && typeof prod.shipping === 'object' ? prod.shipping : {};
    const w = Math.max(0.05, Number(ship.weightKg ?? d.weightKg) || d.weightKg);
    const l = Math.max(1, Number(ship.lengthCm ?? d.lengthCm) || d.lengthCm);
    const b = Math.max(1, Number(ship.breadthCm ?? d.breadthCm) || d.breadthCm);
    const h = Math.max(0.5, Number(ship.heightCm ?? d.heightCm) || d.heightCm);
    totalWeight += w * qty;
    maxLength = Math.max(maxLength, l);
    maxBreadth = Math.max(maxBreadth, b);
    totalHeight += h * qty;

    items.push({
      productId: String(rawItem.productId || 'custom'),
      sku: String(rawItem.sku || prod?.sku || ''),
      name: String(rawItem.name || prod?.name || 'Item'),
      modeLabel: String(rawItem.modeLabel || storeData?.modes?.[prod?.mode]?.label || ''),
      variant: String(rawItem.variant || ''),
      variantLabel: rawItem.variant ? String(prod?.variantLabel || 'Option') : '',
      color: String(rawItem.color || 'Standard'),
      texture: String(rawItem.texture || 'Standard Stock'),
      quantity: qty,
      price: unitPrice,
      costPrice: unitCost,
      lineTotal,
      weightKg: round(w, 3),
    });
  }

  let discount = Math.max(0, Math.round(Number(body.discount) || 0));
  let couponCode = String(body.couponCode || '').trim().toUpperCase();
  if (couponCode && body.discount === undefined) {
    const couponCheck = evaluateCoupon(couponCode, subtotal, storeData);
    if (!couponCheck.ok) return res.status(400).json({ ok: false, error: couponCheck.error });
    discount = couponCheck.discount;
    couponCode = couponCheck.coupon.code;
  }
  discount = Math.min(subtotal, discount);

  const shipping =
    body.shipping !== undefined
      ? Math.max(0, Math.round(Number(body.shipping) || 0))
      : Math.max(0, Math.round(Number(storeData?.settings?.shippingFee) || 0));
  const total = Math.max(0, subtotal - discount) + shipping;
  const cost = body.cost !== undefined ? Math.max(0, Math.round(Number(body.cost) || 0)) : computedCost;
  const amountReceived =
    body.amount_received !== undefined
      ? Math.max(0, Math.round(Number(body.amount_received) || 0))
      : body.status === 'paid'
        ? total
        : 0;

  const receipt = await generateReceipt();
  const now = isoNow();
  const order = {
    receipt,
    razorpay_order_id: null,
    razorpay_payment_id: null,
    status: body.status,
    fulfillment_status: body.status === 'cancelled' ? 'cancelled' : body.fulfillment_status,
    source: body.source || 'manual',
    processed: body.status === 'paid',
    created_at: now,
    paid_at: body.status === 'paid' ? now : null,
    subtotal,
    discount,
    coupon_code: couponCode,
    shipping,
    total,
    cost,
    amount_received: body.status === 'cancelled' ? 0 : amountReceived,
    currency: 'INR',
    admin_notes: body.admin_notes || '',
    items,
    package: {
      weight: round(Math.max(0.1, totalWeight), 3),
      length: round(Math.max(1, maxLength), 1),
      breadth: round(Math.max(1, maxBreadth), 1),
      height: round(Math.max(1, Math.min(60, totalHeight)), 1),
    },
    customer: body.customer,
  };

  await saveOrder(order);
  await upsertCustomerFromOrder(order).catch((err) => console.error('[crm] customer upsert failed:', err.message));
  if (order.status === 'paid') {
    await appendOrderCsv(order);
  }

  return res.status(201).json({ ok: true, order: decorateOrder(order, catalog) });
}

/** PATCH /api/admin/oms/orders/:receipt */
export async function updateOmsOrder(req, res) {
  const existing = await findByReceipt(req.params.receipt);
  if (!existing) throw httpError(404, 'Order not found.');

  const storeData = await getStoreData();
  const catalog = new Map((storeData?.products || []).filter((p) => p?.id).map((p) => [String(p.id), p]));
  const patch = req.body;
  const next = { ...existing };

  if (patch.customer && typeof patch.customer === 'object') {
    next.customer = { ...(existing.customer || {}), ...patch.customer };
  }
  if (patch.status !== undefined) next.status = patch.status;
  if (patch.fulfillment_status !== undefined) next.fulfillment_status = patch.fulfillment_status;
  if (patch.coupon_code !== undefined) next.coupon_code = patch.coupon_code.toUpperCase();
  if (patch.discount !== undefined) next.discount = Math.max(0, Math.round(patch.discount));
  if (patch.shipping !== undefined) next.shipping = Math.max(0, Math.round(patch.shipping));
  if (patch.cost !== undefined) next.cost = Math.max(0, Math.round(patch.cost));
  if (patch.shiprocket_courier !== undefined) next.shiprocket_courier = patch.shiprocket_courier;
  if (patch.shiprocket_awb !== undefined) next.shiprocket_awb = patch.shiprocket_awb;
  if (patch.tracking_url !== undefined) next.tracking_url = patch.tracking_url;
  if (patch.admin_notes !== undefined) next.admin_notes = patch.admin_notes;

  if (patch.total !== undefined) {
    next.total = Math.max(0, Math.round(patch.total));
  } else if (patch.discount !== undefined || patch.shipping !== undefined) {
    const sub = Math.max(0, Math.round(Number(next.subtotal) || 0));
    const disc = Math.min(sub, Math.max(0, Math.round(Number(next.discount) || 0)));
    const ship = Math.max(0, Math.round(Number(next.shipping) || 0));
    next.discount = disc;
    next.total = Math.max(0, sub - disc) + ship;
  }

  if (patch.amount_received !== undefined) {
    next.amount_received = Math.max(0, Math.round(patch.amount_received));
  } else if (patch.status === 'paid' && (!existing.paid_at || Number(existing.amount_received || 0) === 0)) {
    next.amount_received = Number(next.total) || 0;
  } else if (patch.status === 'cancelled' || patch.fulfillment_status === 'cancelled') {
    next.amount_received = 0;
  }

  if (next.status === 'paid' && !next.paid_at) {
    next.paid_at = isoNow();
    next.processed = true;
  }
  if (next.status === 'cancelled' && patch.fulfillment_status === undefined) {
    next.fulfillment_status = 'cancelled';
  }
  if (next.fulfillment_status === 'cancelled' && patch.status === undefined && existing.status === 'pending') {
    next.status = 'cancelled';
  }
  next.updated_at = isoNow();

  await saveOrder(next);
  await upsertCustomerFromOrder(next).catch((err) => console.error('[crm] customer upsert failed:', err.message));

  return res.json({ ok: true, order: decorateOrder(next, catalog) });
}

/** POST /api/admin/oms/orders/:receipt/stage — manually toggle an order into/out of Staged Items print queue. */
export async function toggleOrderStage(req, res) {
  const existing = await findByReceipt(req.params.receipt);
  if (!existing) throw httpError(404, 'Order not found.');
  if (existing.trashed) {
    return res.status(400).json({ ok: false, error: 'Restore this order from Trash before staging it.' });
  }
  const f = String(existing.fulfillment_status || '').toLowerCase();
  if (existing.status === 'cancelled' || existing.status === 'refunded' || f === 'cancelled') {
    return res.status(400).json({ ok: false, error: 'Cancelled or refunded orders cannot be staged for printing.' });
  }

  const desired = typeof req.body?.staged === 'boolean' ? req.body.staged : !Boolean(existing.staged);
  if (!desired) {
    const counts = getOrderStagingCounts(existing);
    if (counts.processedQty > 0) {
      return res.status(400).json({
        ok: false,
        error: `${counts.processedQty} unit(s) from ${existing.receipt} are already in Processed. Move them back from the Processed tab first to unstage.`,
      });
    }
  }

  const now = isoNow();
  const next = {
    ...existing,
    staged: desired,
    staged_at: desired ? (existing.staged_at || now) : null,
    updated_at: now,
  };
  await saveOrder(next);

  const [orders, storeData, stagingData] = await Promise.all([listOrders(), getStoreData(), getStagingData()]);
  const payload = buildOmsListPayload(orders, storeData, stagingData);
  const catalog = new Map((storeData?.products || []).filter((p) => p?.id).map((p) => [String(p.id), p]));
  return res.json({ ok: true, order: decorateOrder(next, catalog), ...payload });
}

/** POST /api/admin/oms/staging/process — moves selected staged product quantities to Processed batches. */
export async function processStagedItems(req, res) {
  const [orders, storeData] = await Promise.all([listOrders(), getStoreData()]);
  const result = allocateStagingProcess(orders, storeData, req.body.selections, {
    markPrinting: req.body.markPrinting === true,
    note: req.body.note || '',
  });
  if (!result.ok) {
    return res.status(400).json({ ok: false, error: result.error });
  }

  await Promise.all(result.modifiedOrders.map((o) => saveOrder(o)));
  const stagingData = await addStagingBatch(result.batch);
  const latestOrders = await listOrders();
  const payload = buildOmsListPayload(latestOrders, storeData, stagingData);
  return res.json({ ok: true, batch: result.batch, ...payload });
}

/** POST /api/admin/oms/staging/batches/:batchId/revert — returns a Processed batch back into Staged Items. */
export async function revertStagingBatch(req, res) {
  const { data: stagingData, removed } = await removeStagingBatch(req.params.batchId);
  if (!removed) throw httpError(404, 'Processed batch not found.');

  const byReceipt = new Map();
  for (const alloc of removed.allocations || []) {
    const receipt = String(alloc.receipt || '');
    if (!receipt) continue;
    if (!byReceipt.has(receipt)) byReceipt.set(receipt, []);
    byReceipt.get(receipt).push(alloc);
  }

  const now = isoNow();
  for (const [receipt, allocs] of byReceipt.entries()) {
    const order = await findByReceipt(receipt);
    if (!order || !Array.isArray(order.items)) continue;
    for (const alloc of allocs) {
      const idx = Number(alloc.itemIdx);
      const item = order.items[idx] || order.items.find((it) => String(it.name || '') === String(alloc.name || ''));
      if (!item) continue;
      item.processed_qty = Math.max(0, (Number(item.processed_qty) || 0) - (Number(alloc.qty) || 0));
    }
    order.staged = true;
    order.updated_at = now;
    await saveOrder(order);
  }

  const [orders, storeData] = await Promise.all([listOrders(), getStoreData()]);
  const payload = buildOmsListPayload(orders, storeData, stagingData);
  return res.json({ ok: true, revertedBatchId: removed.id, ...payload });
}

/** POST /api/admin/oms/staging/revert-product — moves all processed units of one product back to Staged Items. */
export async function revertProcessedProduct(req, res) {
  const targetKey = String(req.body.key || '').trim();
  const [orders, storeData] = await Promise.all([listOrders(), getStoreData()]);
  const catalog = new Map((storeData?.products || []).filter((p) => p?.id).map((p) => [String(p.id), p]));
  const now = isoNow();

  const modified = [];
  for (const order of orders) {
    if (!Array.isArray(order.items)) continue;
    let changed = false;
    const nextItems = order.items.map((item) => {
      if (getOrderItemKey(item, catalog) === targetKey && Number(item.processed_qty) > 0) {
        changed = true;
        return { ...item, processed_qty: 0 };
      }
      return item;
    });
    if (changed) {
      modified.push({ ...order, items: nextItems, staged: true, updated_at: now });
    }
  }

  await Promise.all(modified.map((o) => saveOrder(o)));
  const stagingData = await pruneProductFromBatches(targetKey);
  const latestOrders = await listOrders();
  const payload = buildOmsListPayload(latestOrders, storeData, stagingData);
  return res.json({ ok: true, ...payload });
}

/** GET /oms/print-staging — printable A4 Pressroom Job Sheet for Staged Items. */
export async function printPressroomSheet(req, res) {
  const [orders, storeData, stagingData] = await Promise.all([listOrders(), getStoreData(), getStagingData()]);
  const stagingSnapshot = buildStagingSnapshot(orders, storeData, stagingData);
  const modeFilter = String(req.query.mode || 'all').trim() || 'all';
  const assetUrl = req.app.locals.assetUrl || ((p) => p);
  const scriptHref = assetUrl('/js/oms-print.js');
  const html = renderPressroomSheetDocument(stagingSnapshot, storeData, { modeFilter, scriptHref });
  res.set('Cache-Control', 'no-store');
  return res.type('html').send(html);
}

/** POST /api/admin/oms/orders/:receipt/shiprocket */
export async function pushOrderToShiprocket(req, res) {
  const existing = await findByReceipt(req.params.receipt);
  if (!existing) throw httpError(404, 'Order not found.');
  if (!isShiprocketConfigured()) {
    return res.status(400).json({ ok: false, error: 'Shiprocket credentials are not configured in .env.' });
  }
  if (existing.shiprocket_order_id) {
    return res.status(400).json({ ok: false, error: `Already pushed to Shiprocket (Order ID: ${existing.shiprocket_order_id}).` });
  }

  const updated = await createShipment({ ...existing, paid_at: existing.paid_at || isoNow() });
  updated.updated_at = isoNow();
  await saveOrder(updated);

  if (updated.shiprocket_error && !updated.shiprocket_order_id) {
    return res.status(502).json({ ok: false, error: updated.shiprocket_error, order: updated });
  }

  const storeData = await getStoreData();
  const catalog = new Map((storeData?.products || []).filter((p) => p?.id).map((p) => [String(p.id), p]));
  return res.json({ ok: true, order: decorateOrder(updated, catalog) });
}

/** POST /api/admin/oms/orders/:receipt/resend-email */
export async function resendOrderEmails(req, res) {
  const existing = await findByReceipt(req.params.receipt);
  if (!existing) throw httpError(404, 'Order not found.');
  if (!config.mail.enabled) {
    return res.status(400).json({ ok: false, error: 'SMTP is not configured in .env (set SMTP_HOST, SMTP_USER, SMTP_PASSWORD).' });
  }

  const storeData = await getStoreData();
  const emailNotifications = await sendOrderEmails(existing, storeData);
  const sentCustomer = emailNotifications.customer?.status === 'sent';
  const updated = {
    ...existing,
    email_notifications: emailNotifications,
    ...(sentCustomer ? { email_sent: true, email_sent_at: emailNotifications.at } : {}),
    updated_at: isoNow(),
  };
  await saveOrder(updated);

  const catalog = new Map((storeData?.products || []).filter((p) => p?.id).map((p) => [String(p.id), p]));
  return res.json({ ok: true, order: decorateOrder(updated, catalog), email_notifications: emailNotifications });
}

/** POST /api/admin/oms/orders/:receipt/send-invoice */
export async function sendOrderInvoice(req, res) {
  const existing = await findByReceipt(req.params.receipt);
  if (!existing) throw httpError(404, 'Order not found.');
  if (!String(existing.customer?.email || '').trim()) {
    return res.status(400).json({ ok: false, error: 'Customer email address is missing on this order.' });
  }
  if (!config.mail.enabled) {
    return res.status(400).json({ ok: false, error: 'SMTP is not configured in .env (set SMTP_HOST, SMTP_USER, SMTP_PASSWORD).' });
  }

  const storeData = await getStoreData();
  const invoiceEmail = await sendOrderInvoiceEmail(existing, storeData);
  const updated = {
    ...existing,
    invoice_email: invoiceEmail,
    ...(invoiceEmail.status === 'sent' ? { email_sent: true, email_sent_at: invoiceEmail.at } : {}),
    updated_at: isoNow(),
  };
  await saveOrder(updated);

  const catalog = new Map((storeData?.products || []).filter((p) => p?.id).map((p) => [String(p.id), p]));
  if (invoiceEmail.status !== 'sent') {
    return res.status(502).json({
      ok: false,
      error: invoiceEmail.error || 'Could not send invoice email.',
      order: decorateOrder(updated, catalog),
      invoice_email: invoiceEmail,
    });
  }
  return res.json({ ok: true, order: decorateOrder(updated, catalog), invoice_email: invoiceEmail });
}

/** GET /oms/invoice/:receipt (.pdf optional suffix) */
export async function downloadInvoicePdf(req, res) {
  const cleanReceipt = String(req.params.receipt || '').replace(/\.pdf$/i, '').trim();
  const order = await findByReceipt(cleanReceipt);
  if (!order) {
    return res.status(404).send('Order not found.');
  }
  const storeData = await getStoreData();
  const pdfBuffer = await createInvoicePdf(order, storeData);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="invoice-${order.receipt}.pdf"`);
  res.setHeader('Cache-Control', 'no-store');
  return res.send(pdfBuffer);
}

/** GET /oms/print?type=invoice|sticker&receipts=HT-1,HT-2 */
export async function printOmsDocuments(req, res) {
  const docType = String(req.query.type || 'invoice').toLowerCase() === 'sticker' ? 'sticker' : 'invoice';
  const receipts = [...new Set(String(req.query.receipts || '').split(',').map((s) => s.trim()).filter(Boolean))].slice(0, 200);
  const orders = (await Promise.all(receipts.map((r) => findByReceipt(r)))).filter(Boolean);

  if (!orders.length) {
    return res.status(404).send('<!DOCTYPE html><meta charset="utf-8"><p style="font-family:sans-serif;padding:24px">No matching orders found to print.</p>');
  }

  const storeData = await getStoreData();
  const assetUrl = req.app.locals.assetUrl || ((p) => p);
  const scriptHref = assetUrl('/js/oms-print.js');
  const html = docType === 'sticker'
    ? renderStickerPrintDocument(orders, storeData, { scriptHref })
    : renderInvoicePrintDocument(orders, storeData, { scriptHref });

  res.set('Cache-Control', 'no-store');
  return res.type('html').send(html);
}

async function resolveOrdersBatch(rawReceipts) {
  const receipts = [...new Set((rawReceipts || []).map((r) => String(r || '').trim()).filter(Boolean))];
  const orders = await Promise.all(receipts.map((receipt) => findByReceipt(receipt)));
  return orders.filter(Boolean);
}

/** POST /api/admin/oms/orders/trash — soft-deletes selected orders into Trash (excludes from profits). */
export async function trashOmsOrders(req, res) {
  const targets = await resolveOrdersBatch(req.body.receipts);
  const now = isoNow();
  await Promise.all(
    targets.map((order) => saveOrder({ ...order, trashed: true, trashed_at: now, updated_at: now })),
  );
  return res.json({
    ok: true,
    trashedCount: targets.length,
    trashedReceipts: targets.map((o) => o.receipt),
  });
}

/** POST /api/admin/oms/orders/restore — restores selected orders from Trash back to OMS & CRM. */
export async function restoreOmsOrders(req, res) {
  const targets = await resolveOrdersBatch(req.body.receipts);
  const now = isoNow();
  await Promise.all(
    targets.map((order) => {
      const { trashed: _t, trashed_at: _ta, ...rest } = order;
      return saveOrder({ ...rest, updated_at: now });
    }),
  );
  return res.json({
    ok: true,
    restoredCount: targets.length,
    restoredReceipts: targets.map((o) => o.receipt),
  });
}

/** POST /api/admin/oms/orders/delete-permanent — permanently erases orders and all CSV/profit traces. */
export async function permanentDeleteOmsOrders(req, res) {
  const targets = await resolveOrdersBatch(req.body.receipts);
  const deletedReceipts = targets.map((o) => o.receipt);
  await Promise.all(deletedReceipts.map((receipt) => deleteOrder(receipt)));
  await removeReceiptsFromCsv(deletedReceipts);
  return res.json({
    ok: true,
    deletedCount: deletedReceipts.length,
    deletedReceipts,
  });
}

/** DELETE /api/admin/oms/orders/:receipt — moves to Trash, or deletes totally when already trashed / ?permanent=true. */
export async function deleteOmsOrder(req, res) {
  const existing = await findByReceipt(req.params.receipt);
  if (!existing) throw httpError(404, 'Order not found.');

  const forcePermanent = String(req.query.permanent || '').toLowerCase() === 'true';
  if (existing.trashed || forcePermanent) {
    await deleteOrder(existing.receipt);
    await removeReceiptsFromCsv([existing.receipt]);
    return res.json({ ok: true, deletedPermanent: true, deletedReceipt: existing.receipt });
  }

  const now = isoNow();
  await saveOrder({ ...existing, trashed: true, trashed_at: now, updated_at: now });
  return res.json({ ok: true, trashed: true, trashedReceipt: existing.receipt });
}
