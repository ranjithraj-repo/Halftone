import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { config } from '../config/env.js';
import { readJson, writeFileAtomic } from './fsUtil.js';
import {
  isDbConfigured,
  dbSaveOrder,
  dbOrderExists,
  dbFindOrderByReceipt,
  dbFindOrderByRazorpayId,
  dbListOrders,
  dbDeleteOrder,
} from './db.js';

const ordersDir = () => config.paths.ordersDir;
const csvPath = () => path.join(ordersDir(), 'orders.csv');

export const sanitizeReceipt = (value) => String(value || '').trim().replace(/[^A-Za-z0-9_-]/g, '');

export function isQaOrder(order) {
  return Boolean(
    order &&
      (order.qa_mode === true ||
        order.source === 'qa' ||
        String(order.razorpay_order_id || '').startsWith('QA-') ||
        String(order.razorpay_payment_id || '').startsWith('QA-PAY-')),
  );
}

const orderPath = (receipt) => path.join(ordersDir(), `${sanitizeReceipt(receipt) || 'order'}.json`);

export async function ensureOrdersDir() {
  await fs.mkdir(ordersDir(), { recursive: true });
  return ordersDir();
}

export async function saveOrder(order) {
  if (isDbConfigured()) {
    await dbSaveOrder(order);
    return;
  }
  await ensureOrdersDir();
  await writeFileAtomic(orderPath(order.receipt), JSON.stringify(order, null, 2));
}

export async function orderExists(receipt) {
  const safe = sanitizeReceipt(receipt);
  if (!safe) return false;
  if (isDbConfigured()) {
    return dbOrderExists(safe);
  }
  try {
    await fs.access(orderPath(safe));
    return true;
  } catch {
    return false;
  }
}

export async function findByReceipt(receipt) {
  const safe = sanitizeReceipt(receipt);
  if (!safe) return null;
  if (isDbConfigured()) {
    return dbFindOrderByReceipt(safe);
  }
  return readJson(orderPath(safe));
}

export async function findByRazorpayOrderId(razorpayOrderId) {
  if (isDbConfigured()) {
    return dbFindOrderByRazorpayId(String(razorpayOrderId || '').trim());
  }
  await ensureOrdersDir();
  const files = (await fs.readdir(ordersDir())).filter((f) => f.endsWith('.json') && !f.startsWith('.'));
  for (const file of files) {
    const order = await readJson(path.join(ordersDir(), file)).catch(() => null);
    if (order?.razorpay_order_id === razorpayOrderId) return order;
  }
  return null;
}

export async function findOrderByAnyId(orderId) {
  const byReceipt = await findByReceipt(orderId);
  if (byReceipt) return byReceipt;
  return findByRazorpayOrderId(String(orderId || '').trim());
}

export async function findEmailSent(orderId) {
  const order = await findOrderByAnyId(orderId);
  return Boolean(order && order.email_sent === true);
}

export async function markEmailSent(orderId, details = {}) {
  const order = await findOrderByAnyId(orderId);
  if (!order) return null;
  const now = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const next = {
    ...order,
    email_sent: true,
    email_sent_at: details.at || order.email_sent_at || now,
    ...details,
  };
  await saveOrder(next);
  return next;
}

export async function generateReceipt() {
  for (let i = 0; i < 5; i += 1) {
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
    const receipt = `HT-${stamp}-${crypto.randomInt(100, 1000)}`;
    if (!(await orderExists(receipt))) return receipt;
  }
  return `HT-${Date.now()}-${crypto.randomInt(1000, 10000)}`;
}

export async function listOrders() {
  if (isDbConfigured()) {
    return dbListOrders();
  }
  await ensureOrdersDir();
  const files = (await fs.readdir(ordersDir())).filter((f) => f.endsWith('.json') && !f.startsWith('.'));
  const orders = await Promise.all(files.map((file) => readJson(path.join(ordersDir(), file)).catch(() => null)));
  return orders
    .filter((o) => o && typeof o === 'object' && o.receipt)
    .sort((a, b) => String(b.created_at || b.paid_at || '').localeCompare(String(a.created_at || a.paid_at || '')));
}

export async function deleteOrder(receipt) {
  const safe = sanitizeReceipt(receipt);
  if (!safe) return false;
  if (isDbConfigured()) {
    return dbDeleteOrder(safe);
  }
  try {
    await fs.unlink(orderPath(safe));
    return true;
  } catch (err) {
    if (err.code === 'ENOENT') return false;
    throw err;
  }
}

export function getOrderCost(order, catalog = new Map()) {
  if (order?.cost !== undefined && order?.cost !== null && order?.cost !== '') {
    return Math.max(0, Math.round(Number(order.cost) || 0));
  }
  return Math.max(
    0,
    Math.round(
      (order?.items || []).reduce((sum, item) => {
        const unitCost =
          item.costPrice !== undefined && item.costPrice !== null
            ? Number(item.costPrice) || 0
            : Number(catalog.get(String(item.productId || ''))?.costPrice) || 0;
        return sum + Math.max(0, unitCost) * (Number(item.quantity) || 1);
      }, 0),
    ),
  );
}

export function getOrderAmountReceived(order) {
  if (order?.status === 'cancelled' || order?.fulfillment_status === 'cancelled') return 0;
  if (order?.status === 'refunded') {
    const net = Number(order.amount_received);
    return Number.isFinite(net) && net >= 0 ? Math.round(net) : 0;
  }
  if (order?.amount_received !== undefined && order?.amount_received !== null && order?.amount_received !== '') {
    return Math.max(0, Math.round(Number(order.amount_received) || 0));
  }
  return order?.status === 'paid' ? Math.max(0, Math.round(Number(order.total) || 0)) : 0;
}

// Quote every field; neutralise values a spreadsheet would execute as a formula.
function csvCell(value) {
  let s = String(value ?? '');
  if (/^[=@\t\r]/.test(s) || /^[+-](?![\d\s]*$)/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

const CSV_HEADER = [
  'Receipt', 'Paid At', 'Razorpay Order ID', 'Razorpay Payment ID', 'Customer Name', 'Phone', 'Email',
  'Address', 'City', 'State', 'PIN', 'Items', 'Subtotal (INR)', 'Shipping (INR)', 'Total (INR)', 'Notes',
  'Shiprocket Order ID', 'Shiprocket Shipment ID', 'AWB Code',
];

let csvQueue = Promise.resolve();

export function appendOrderCsv(order) {
  csvQueue = csvQueue.then(async () => {
    await ensureOrdersDir();
    let isNew = false;
    try {
      await fs.access(csvPath());
    } catch {
      isNew = true;
    }
    const c = order.customer || {};
    const items = (order.items || [])
      .map((i) => `${i.name || ''} (${[i.modeLabel, i.variant, i.color, i.texture].filter(Boolean).join(' / ')}) x${Number(i.quantity) || 1} = INR ${i.lineTotal ?? 0}`)
      .join(' | ');
    const row = [
      order.receipt, order.paid_at, order.razorpay_order_id, order.razorpay_payment_id, c.name, c.phone, c.email,
      c.address, c.city, c.state, c.pincode, items, order.subtotal ?? 0, order.shipping ?? 0, order.total ?? 0,
      c.notes, order.shiprocket_order_id, order.shiprocket_shipment_id, order.shiprocket_awb,
    ];
    const lines = (isNew ? [CSV_HEADER.map(csvCell).join(',')] : []).concat(row.map(csvCell).join(','));
    await fs.appendFile(csvPath(), `${lines.join('\n')}\n`);
  }).catch((err) => console.error('[orders] CSV append failed:', err.message));
  return csvQueue;
}

export function removeReceiptsFromCsv(receipts) {
  const targetSet = new Set((receipts || []).map((r) => sanitizeReceipt(r)).filter(Boolean));
  if (!targetSet.size) return Promise.resolve();
  csvQueue = csvQueue.then(async () => {
    let raw = '';
    try {
      raw = await fs.readFile(csvPath(), 'utf8');
    } catch (err) {
      if (err.code === 'ENOENT') return;
      throw err;
    }
    const lines = raw.split(/\r?\n/);
    const kept = [];
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      if (!line) continue;
      if (i === 0) {
        kept.push(line);
        continue;
      }
      const match = /^"([^"]*)"/.exec(line);
      const rowReceipt = match ? sanitizeReceipt(match[1]) : '';
      if (!rowReceipt || !targetSet.has(rowReceipt)) {
        kept.push(line);
      }
    }
    await writeFileAtomic(csvPath(), kept.length ? `${kept.join('\n')}\n` : '');
  }).catch((err) => console.error('[orders] CSV cleanup failed:', err.message));
  return csvQueue;
}
