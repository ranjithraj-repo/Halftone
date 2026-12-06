import nodemailer from 'nodemailer';
import { config } from '../config/env.js';

let transporter = null;
function getTransporter() {
  if (!config.mail.enabled) return null;
  if (!transporter) {
    const { host, port, secure, user, pass } = config.mail.smtp;
    transporter = nodemailer.createTransport({ host, port, secure, auth: { user, pass } });
  }
  return transporter;
}

const inr = (n) => Number(n || 0).toLocaleString('en-IN');

function buildLines(order, brand) {
  const c = order.customer || {};
  const lines = [
    `New Paid Order — ${brand}`,
    `Receipt: ${order.receipt || ''}`,
    `Razorpay Payment ID: ${order.razorpay_payment_id || ''}`,
    `Razorpay Order ID: ${order.razorpay_order_id || ''}`,
    `Paid At: ${order.paid_at || ''}`,
    '',
    'Customer Details:',
    `Name: ${c.name || ''}`,
    `Phone: ${c.phone || ''}`,
    `Email: ${c.email || ''}`,
    `Address: ${c.address || ''}, ${c.city || ''}, ${c.state || ''} - ${c.pincode || ''}`,
    `Notes: ${c.notes || 'None'}`,
    '',
    'Items:',
  ];
  (order.items || []).forEach((item, idx) => {
    lines.push(
      `${idx + 1}. ${item.name || ''} (${item.modeLabel || ''}) — Colour: ${item.color || ''} | Texture: ${item.texture || ''} | Qty: ${Number(item.quantity) || 1} × ₹${inr(item.price)} = ₹${inr(item.lineTotal)}`,
    );
  });
  lines.push('', `Subtotal: ₹${inr(order.subtotal)}`);
  if (Number(order.discount) > 0) {
    lines.push(`Discount${order.coupon_code ? ` (${order.coupon_code})` : ''}: -₹${inr(order.discount)}`);
  }
  lines.push(`Shipping: ₹${inr(order.shipping)}`, `Total Paid: ₹${inr(order.total)}`);
  return lines;
}

export async function sendOrderEmails(order, storeData) {
  const brand = String(storeData?.settings?.brandName || 'Halftoned.in');
  const notifyTo = config.mail.notifyTo || String(storeData?.settings?.email || '').trim();
  const fromEmail = config.mail.from || notifyTo || 'no-reply@halftoned.in';
  const from = `"${brand.replace(/"/g, '')}" <${fromEmail}>`;

  const lines = buildLines(order, brand);
  const adminLines = [...lines];
  if (order.shiprocket_order_id) {
    adminLines.push('', `Shiprocket Order ID: ${order.shiprocket_order_id}`);
    if (order.shiprocket_shipment_id) adminLines.push(`Shiprocket Shipment ID: ${order.shiprocket_shipment_id}`);
    if (order.shiprocket_awb) adminLines.push(`AWB / Courier: ${order.shiprocket_awb} (${order.shiprocket_courier || ''})`);
  } else if (order.shiprocket_error) {
    adminLines.push('', `Shiprocket Sync Note: ${order.shiprocket_error}`);
  }

  const messages = [];
  if (notifyTo) {
    messages.push({
      to: notifyTo,
      subject: `[${brand}] Paid Order ${order.receipt || ''} (₹${order.total || 0})`,
      text: adminLines.join('\r\n'),
    });
  }
  const custEmail = String(order.customer?.email || '').trim();
  if (custEmail) {
    messages.push({
      to: custEmail,
      subject: `Order Confirmed — ${brand} (${order.receipt || ''})`,
      text: `Hello ${order.customer?.name || 'there'},\r\n\r\nThank you for your order with ${brand}! We have received your payment.\r\n\r\n${lines.join('\r\n')}`,
    });
  }

  const tx = getTransporter();
  if (!tx) {
    console.warn(`[mailer] SMTP not configured — skipped ${messages.length} email(s) for ${order.receipt}`);
    return;
  }
  await Promise.all(
    messages.map((m) =>
      tx.sendMail({ from, ...m }).catch((err) => console.error(`[mailer] failed to send to ${m.to}:`, err.message)),
    ),
  );
}

export async function sendNewsletterCampaign({ subject, body, recipients, storeData }) {
  const brand = String(storeData?.settings?.brandName || 'Halftoned.in');
  const notifyTo = config.mail.notifyTo || String(storeData?.settings?.email || '').trim();
  const fromEmail = config.mail.from || notifyTo || 'no-reply@halftoned.in';
  const from = `"${brand.replace(/"/g, '')}" <${fromEmail}>`;

  const tx = getTransporter();
  if (!tx) {
    return { smtpConfigured: false, sentCount: 0, failedCount: 0, errors: [] };
  }

  let sentCount = 0;
  let failedCount = 0;
  const errors = [];

  for (const rec of recipients) {
    const email = String(rec?.email || '').trim();
    if (!email) continue;
    const firstName = String(rec?.name || '').trim().split(/\s+/)[0] || 'Friend';
    const personalized = String(body || '').replace(/\{\{\s*name\s*\}\}/gi, firstName);
    try {
      await tx.sendMail({ from, to: email, subject, text: personalized });
      sentCount += 1;
    } catch (err) {
      failedCount += 1;
      errors.push(`${email}: ${err.message}`);
    }
  }

  return { smtpConfigured: true, sentCount, failedCount, errors };
}
