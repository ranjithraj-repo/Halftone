import fs from 'node:fs/promises';
import path from 'node:path';
import { config } from '../config/env.js';
import { readJson, writeFileAtomic } from './fsUtil.js';

const ordersDir = () => config.paths.ordersDir;
const csvPath = () => path.join(ordersDir(), 'orders.csv');

export const sanitizeReceipt = (value) => String(value || '').trim().replace(/[^A-Za-z0-9_-]/g, '');

const orderPath = (receipt) => path.join(ordersDir(), `${sanitizeReceipt(receipt) || 'order'}.json`);

export async function ensureOrdersDir() {
  await fs.mkdir(ordersDir(), { recursive: true });
  return ordersDir();
}

export async function saveOrder(order) {
  await ensureOrdersDir();
  await writeFileAtomic(orderPath(order.receipt), JSON.stringify(order, null, 2));
}

export async function orderExists(receipt) {
  try {
    await fs.access(orderPath(receipt));
    return true;
  } catch {
    return false;
  }
}

export async function findByReceipt(receipt) {
  const safe = sanitizeReceipt(receipt);
  if (!safe) return null;
  return readJson(orderPath(safe));
}

export async function findByRazorpayOrderId(razorpayOrderId) {
  await ensureOrdersDir();
  const files = (await fs.readdir(ordersDir())).filter((f) => f.endsWith('.json') && !f.startsWith('.'));
  for (const file of files) {
    const order = await readJson(path.join(ordersDir(), file)).catch(() => null);
    if (order?.razorpay_order_id === razorpayOrderId) return order;
  }
  return null;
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
      .map((i) => `${i.name || ''} (${i.modeLabel || ''} / ${i.color || ''} / ${i.texture || ''}) x${Number(i.quantity) || 1} = INR ${i.lineTotal ?? 0}`)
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
