import nodemailer from 'nodemailer';
import { config } from '../config/env.js';
import { buildInvoiceEmailDocument, createInvoicePdf } from './orderDocuments.js';

let transporter = null;
let transporterKey = '';
function getTransporter() {
  if (!config.mail.enabled) return null;
  const { host, port, secure, user, pass } = config.mail.smtp;
  const key = `${host}|${port}|${secure}|${user}|${pass}`;
  if (!transporter || transporterKey !== key) {
    transporter = nodemailer.createTransport({
      host,
      port,
      secure,
      auth: { user, pass },
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 15_000,
    });
    transporterKey = key;
  }
  return transporter;
}

const inr = (n) => Math.round(Number(n) || 0).toLocaleString('en-IN');
const escHtml = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

function resolveMailEndpoints(storeData) {
  const brand = String(storeData?.settings?.brandName || 'Halftoned.in');
  const storeEmail = String(storeData?.settings?.email || '').trim();
  const notifyTo = config.mail.notifyTo || String(storeData?.settings?.orderNotifyEmail || '').trim() || storeEmail || 'hello@halftoned.in';
  const fromEmail = config.mail.from || config.mail.smtp.user || notifyTo || 'hello@halftoned.in';
  const from = `"${brand.replace(/"/g, '')}" <${fromEmail}>`;
  return { brand, storeEmail, notifyTo, from, fromEmail };
}

function buildTextLines(order, brand, { isOwner = false } = {}) {
  const c = order.customer || {};
  const isQa = Boolean(order.qa_mode || order.source === 'qa');
  const lines = [
    isOwner ? `New Order Confirmed${isQa ? ' [QA Mode]' : ''} — ${brand}` : `Order Confirmed — ${brand}${isQa ? ' [QA Mode]' : ''}`,
    `Receipt: ${order.receipt || ''}`,
    isQa ? `Checkout Mode: QA Direct → OMS (${order.razorpay_payment_id || order.receipt})` : `Payment ID: ${order.razorpay_payment_id || '—'}`,
    order.paid_at ? `Confirmed At: ${order.paid_at}` : '',
    '',
    'Delivery & Contact Details:',
    `Name: ${c.name || ''}`,
    `Phone: ${c.phone || ''}`,
    `Email: ${c.email || ''}`,
    `Address: ${[c.address, c.city, c.state].filter(Boolean).join(', ')}${c.pincode ? ` - ${c.pincode}` : ''}`,
    `Notes: ${c.notes || 'None'}`,
    '',
    'Items Ordered:',
  ].filter((line) => line !== '');

  (order.items || []).forEach((item, idx) => {
    const qty = Number(item.quantity) || 1;
    const lineTotal = item.lineTotal ?? Number(item.price || 0) * qty;
    const specs = [item.modeLabel, item.variant, item.color, item.texture].filter(Boolean).join(' | ');
    lines.push(
      `${idx + 1}. ${item.name || ''}${specs ? ` (${specs})` : ''} | Qty: ${qty} x Rs.${inr(item.price)} = Rs.${inr(lineTotal)}`,
    );
  });

  lines.push('', `Subtotal: Rs.${inr(order.subtotal)}`);
  if (Number(order.discount) > 0) {
    lines.push(`Discount${order.coupon_code ? ` (${order.coupon_code})` : ''}: -Rs.${inr(order.discount)}`);
  }
  lines.push(`Shipping: ${Number(order.shipping) > 0 ? `Rs.${inr(order.shipping)}` : 'Free'}`, `Total: Rs.${inr(order.total)}`);

  if (isOwner) {
    if (order.shiprocket_order_id) {
      lines.push('', `Shiprocket Order ID: ${order.shiprocket_order_id}`);
      if (order.shiprocket_shipment_id) lines.push(`Shiprocket Shipment ID: ${order.shiprocket_shipment_id}`);
      if (order.shiprocket_awb) lines.push(`AWB / Courier: ${order.shiprocket_awb} (${order.shiprocket_courier || ''})`);
    } else if (order.shiprocket_error) {
      lines.push('', `Shiprocket Sync Note: ${order.shiprocket_error}`);
    }
  }
  return lines;
}

function buildHtmlEmail(order, brand, { isOwner = false, contactEmail = '' } = {}) {
  const c = order.customer || {};
  const isQa = Boolean(order.qa_mode || order.source === 'qa');
  const addr = [c.address, c.city, c.state].filter(Boolean).join(', ') + (c.pincode ? ` — ${c.pincode}` : '');
  const itemRows = (order.items || [])
    .map((item) => {
      const qty = Number(item.quantity) || 1;
      const lineTotal = item.lineTotal ?? Number(item.price || 0) * qty;
      return `
        <tr>
          <td style="padding:10px 8px;border-bottom:1px solid #ece9e2">
            <strong>${escHtml(item.name || '')}</strong><br />
            <span style="color:#6b6860;font-size:12px">${escHtml([item.modeLabel, item.variant, item.color, item.texture].filter(Boolean).join(' · '))}</span>
          </td>
          <td style="padding:10px 8px;border-bottom:1px solid #ece9e2;text-align:center">${qty}</td>
          <td style="padding:10px 8px;border-bottom:1px solid #ece9e2;text-align:right;white-space:nowrap">₹${escHtml(inr(lineTotal))}</td>
        </tr>`;
    })
    .join('');

  return `
    <div style="font-family:Arial,Helvetica,sans-serif;color:#111111;background:#f7f5f0;padding:24px 12px">
      <div style="max-width:600px;margin:0 auto;background:#ffffff;border:1px solid #e4dfd5;padding:24px">
        <p style="margin:0 0 6px;font-size:11px;letter-spacing:0.12em;text-transform:uppercase;color:#6b6860">
          ${escHtml(brand)}${isQa ? ' · QA MODE' : ''}
        </p>
        <h1 style="margin:0 0 12px;font-size:22px;font-weight:700">
          ${isOwner ? 'New Order Received' : 'Thank you — Your Order is Confirmed'}
        </h1>
        <p style="margin:0 0 18px;font-size:14px;line-height:1.5;color:#333333">
          ${isOwner
            ? `A new ${isQa ? 'QA test ' : ''}order has been confirmed and logged in OMS.`
            : `Hi ${escHtml(c.name || 'Friend')}, we have received your order with ${escHtml(brand)} and queued it at our pressroom.`}
        </p>

        <div style="background:#f7f5f0;padding:12px 14px;margin-bottom:18px;font-size:13px;line-height:1.6">
          <div><strong>Receipt:</strong> ${escHtml(order.receipt || '')}</div>
          <div><strong>${isQa ? 'Mode' : 'Payment ID'}:</strong> ${escHtml(isQa ? 'QA Bypass → OMS' : (order.razorpay_payment_id || '—'))}</div>
          <div><strong>Total:</strong> ₹${escHtml(inr(order.total))}</div>
        </div>

        <table style="width:100%;border-collapse:collapse;font-size:13px;margin-bottom:16px">
          <thead>
            <tr style="border-bottom:2px solid #111111;text-align:left;font-size:11px;text-transform:uppercase;color:#6b6860">
              <th style="padding:8px">Item</th>
              <th style="padding:8px;text-align:center">Qty</th>
              <th style="padding:8px;text-align:right">Total</th>
            </tr>
          </thead>
          <tbody>${itemRows}</tbody>
        </table>

        <div style="font-size:13px;line-height:1.7;border-top:1px solid #ece9e2;padding-top:12px;margin-bottom:18px">
          <div>Subtotal: <strong>₹${escHtml(inr(order.subtotal))}</strong></div>
          ${Number(order.discount) > 0 ? `<div>Discount${order.coupon_code ? ` (${escHtml(order.coupon_code)})` : ''}: <strong>−₹${escHtml(inr(order.discount))}</strong></div>` : ''}
          <div>Shipping: <strong>${Number(order.shipping) > 0 ? `₹${escHtml(inr(order.shipping))}` : 'Free'}</strong></div>
          <div style="font-size:15px;margin-top:4px">Grand Total: <strong>₹${escHtml(inr(order.total))}</strong></div>
        </div>

        <div style="font-size:13px;line-height:1.6;border-top:1px solid #ece9e2;padding-top:12px;color:#333333">
          <strong>Delivery Details</strong><br />
          ${escHtml(c.name || '')} · ${escHtml(c.phone || '')}<br />
          ${escHtml(c.email || '')}<br />
          ${escHtml(addr)}
          ${c.notes ? `<br /><em>Note: ${escHtml(c.notes)}</em>` : ''}
        </div>

        ${!isOwner && contactEmail
          ? `<p style="margin:18px 0 0;font-size:12px;color:#6b6860">Questions about your order? Reply or email us at ${escHtml(contactEmail)}.</p>`
          : ''}
      </div>
    </div>`;
}

async function deliverEmail(tx, from, to, subject, text, html, attachments = []) {
  if (!to) return { status: 'skipped_no_email', to: '', subject, error: 'Missing recipient email' };
  if (!tx) return { status: 'not_configured', to, subject };
  try {
    const info = await tx.sendMail({
      from,
      to,
      subject,
      text,
      html,
      ...(attachments.length ? { attachments } : {}),
    });
    return { status: 'sent', to, subject, id: info?.messageId || '' };
  } catch (err) {
    console.error(`[mailer] failed to send to ${to}:`, err.message);
    return { status: 'failed', to, subject, error: err.message };
  }
}

export async function sendOrderEmail({ customerEmail, customerName, orderId, productName, invoicePdfBuffer, storeData }) {
  const tx = getTransporter();
  if (!tx) throw new Error('SMTP is not configured on the server.');
  const { brand, from } = resolveMailEndpoints(storeData);
  const safeId = String(orderId || 'order').replace(/[^A-Za-z0-9_-]/g, '');
  return tx.sendMail({
    from,
    to: customerEmail,
    subject: `Payment confirmed for order ${orderId}`,
    text: `Hello ${customerName},\n\nYour payment for ${productName} has been confirmed.\n\nOrder ID: ${orderId}\nYour invoice is attached.\n\nThank you — ${brand}.`,
    html: `
      <p>Hello ${escHtml(customerName)},</p>
      <p>Your payment for <strong>${escHtml(productName)}</strong> has been confirmed.</p>
      <p>Order ID: <strong>${escHtml(orderId)}</strong></p>
      <p>Your A4 PDF invoice is attached to this email.</p>
      <p>Thank you,<br />${escHtml(brand)}</p>
    `,
    attachments: invoicePdfBuffer
      ? [{ filename: `invoice-${safeId}.pdf`, content: invoicePdfBuffer, contentType: 'application/pdf' }]
      : [],
  });
}

export async function sendOrderEmails(order, storeData, { invoicePdfBuffer = null } = {}) {
  const { brand, storeEmail, notifyTo, from } = resolveMailEndpoints(storeData);
  const isQa = Boolean(order.qa_mode || order.source === 'qa');
  const custEmail = String(order.customer?.email || '').trim();
  const tx = getTransporter();
  const safeReceipt = String(order.receipt || 'order').replace(/[^A-Za-z0-9_-]/g, '');

  let pdfBuf = invoicePdfBuffer;
  if (tx && !pdfBuf) {
    pdfBuf = await createInvoicePdf(order, storeData).catch((err) => {
      console.error('[mailer] PDF generation failed:', err.message);
      return null;
    });
  }
  const pdfAttachment = pdfBuf
    ? [{ filename: `invoice-${safeReceipt}.pdf`, content: pdfBuf, contentType: 'application/pdf' }]
    : [];

  const ownerSubject = `[${brand}]${isQa ? ' [QA]' : ''} Payment Confirmed — Order ${order.receipt || ''} (₹${inr(order.total)})`;
  const ownerText = buildTextLines(order, brand, { isOwner: true }).join('\r\n');
  const ownerHtml = buildHtmlEmail(order, brand, { isOwner: true, contactEmail: storeEmail });

  const custSubject = `${isQa ? '[QA] ' : ''}Payment confirmed for order ${order.receipt || ''} — ${brand}`;
  const custLines = buildTextLines(order, brand, { isOwner: false });
  const custText = `Hello ${order.customer?.name || 'there'},\r\n\r\nThank you for your order with ${brand}! Your payment has been confirmed and your invoice PDF is attached.\r\n\r\n${custLines.join('\r\n')}`;
  const custHtml = buildHtmlEmail(order, brand, { isOwner: false, contactEmail: storeEmail || notifyTo });

  if (!tx) {
    console.warn(`[mailer] SMTP not configured — skipped order emails for ${order.receipt} (owner: ${notifyTo}, customer: ${custEmail || 'none'}).`);
  }

  const [ownerRes, custRes] = await Promise.all([
    deliverEmail(tx, from, notifyTo, ownerSubject, ownerText, ownerHtml, pdfAttachment),
    deliverEmail(tx, from, custEmail, custSubject, custText, custHtml, pdfAttachment),
  ]);

  return {
    at: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
    configured: Boolean(tx),
    pdfAttached: Boolean(pdfBuf),
    owner: ownerRes,
    customer: custRes,
  };
}

export async function sendOrderInvoiceEmail(order, storeData) {
  const { from } = resolveMailEndpoints(storeData);
  const custEmail = String(order.customer?.email || '').trim();
  const tx = getTransporter();
  const doc = buildInvoiceEmailDocument(order, storeData);
  const at = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');

  if (!custEmail) {
    return { at, configured: Boolean(tx), status: 'skipped_no_email', to: '', subject: doc.subject, error: 'Customer email address is missing.' };
  }
  if (!tx) {
    return { at, configured: false, status: 'not_configured', to: custEmail, subject: doc.subject };
  }
  try {
    const pdfBuf = await createInvoicePdf(order, storeData);
    const info = await tx.sendMail({
      from,
      to: custEmail,
      subject: doc.subject,
      text: doc.text,
      html: doc.html,
      attachments: [
        {
          filename: doc.pdfFilename,
          content: pdfBuf,
          contentType: 'application/pdf',
        },
      ],
    });
    return { at, configured: true, status: 'sent', to: custEmail, subject: doc.subject, id: info?.messageId || '' };
  } catch (err) {
    console.error(`[mailer] invoice failed for ${custEmail}:`, err.message);
    return { at, configured: true, status: 'failed', to: custEmail, subject: doc.subject, error: err.message };
  }
}

export async function sendNewsletterCampaign({ subject, body, recipients, storeData }) {
  const { from } = resolveMailEndpoints(storeData);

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

export async function sendQuoteRequestEmail(quote, storeData) {
  const { brand, from } = resolveMailEndpoints(storeData);
  const to = 'hello@halftoned.in';
  const tx = getTransporter();
  const at = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');

  if (!tx) {
    return { at, configured: false, status: 'not_configured', to, error: 'SMTP is not configured on the server.' };
  }

  const productSummary = quote.productType === 'custom'
    ? `Custom Product: ${quote.customProduct || 'Custom specification'}`
    : `${quote.productName || quote.productId || 'Catalog Product'}${quote.customProduct ? ` (Customisation: ${quote.customProduct})` : ''}`;

  const textLines = [
    `New Bulk / Custom Quote Request — ${brand}`,
    '',
    `Name: ${quote.name}`,
    `Phone / WhatsApp: ${quote.phone}`,
    quote.email ? `Email: ${quote.email}` : '',
    quote.org ? `Company / Event: ${quote.org}` : '',
    `Quantity Needed: ${quote.qty}`,
    `Product Selection: ${productSummary}`,
    quote.notes ? `Notes: ${quote.notes}` : '',
    quote.attachment ? `Reference Image: Attached (${quote.attachment.filename})` : 'Reference Image: None',
    `Submitted At: ${at}`,
  ].filter(Boolean);

  const html = `
    <div style="font-family:Arial,Helvetica,sans-serif;color:#111111;background:#f7f5f0;padding:24px 12px">
      <div style="max-width:600px;margin:0 auto;background:#ffffff;border:1px solid #e4dfd5;padding:24px">
        <p style="margin:0 0 6px;font-size:11px;letter-spacing:0.12em;text-transform:uppercase;color:#6b6860">${escHtml(brand)} · QUOTE REQUEST</p>
        <h1 style="margin:0 0 14px;font-size:22px;font-weight:700">New Quote Enquiry from ${escHtml(quote.name)}</h1>
        <table style="width:100%;border-collapse:collapse;font-size:13.5px;margin-bottom:16px">
          <tr><td style="padding:7px 8px;border-bottom:1px solid #ece9e2;color:#6b6860;width:155px">Contact Name</td><td style="padding:7px 8px;border-bottom:1px solid #ece9e2"><strong>${escHtml(quote.name)}</strong></td></tr>
          <tr><td style="padding:7px 8px;border-bottom:1px solid #ece9e2;color:#6b6860">Phone / WhatsApp</td><td style="padding:7px 8px;border-bottom:1px solid #ece9e2"><strong>${escHtml(quote.phone)}</strong></td></tr>
          ${quote.email ? `<tr><td style="padding:7px 8px;border-bottom:1px solid #ece9e2;color:#6b6860">Email</td><td style="padding:7px 8px;border-bottom:1px solid #ece9e2">${escHtml(quote.email)}</td></tr>` : ''}
          ${quote.org ? `<tr><td style="padding:7px 8px;border-bottom:1px solid #ece9e2;color:#6b6860">Company / Event</td><td style="padding:7px 8px;border-bottom:1px solid #ece9e2">${escHtml(quote.org)}</td></tr>` : ''}
          <tr><td style="padding:7px 8px;border-bottom:1px solid #ece9e2;color:#6b6860">Quantity Needed</td><td style="padding:7px 8px;border-bottom:1px solid #ece9e2"><strong>${escHtml(quote.qty)}</strong></td></tr>
          <tr><td style="padding:7px 8px;border-bottom:1px solid #ece9e2;color:#6b6860">Selected Product</td><td style="padding:7px 8px;border-bottom:1px solid #ece9e2"><strong>${escHtml(productSummary)}</strong></td></tr>
        </table>
        ${quote.notes ? `<div style="background:#f7f5f0;padding:12px 14px;margin-bottom:16px;font-size:13px;line-height:1.55"><strong>Notes / Details:</strong><br/>${escHtml(quote.notes).replace(/\n/g, '<br/>')}</div>` : ''}
        ${quote.attachment ? `<div style="margin-top:14px"><p style="margin:0 0 8px;font-size:12px;color:#6b6860">Reference Image Attached:</p><img src="cid:quote-ref-image" alt="Quote reference" style="max-width:100%;max-height:320px;border:1px solid #e4dfd5" /></div>` : ''}
      </div>
    </div>`;

  const attachments = quote.attachment
    ? [{
        filename: quote.attachment.filename,
        content: quote.attachment.buffer,
        contentType: quote.attachment.mimeType,
        cid: 'quote-ref-image',
      }]
    : [];

  try {
    const info = await tx.sendMail({
      from,
      to,
      replyTo: quote.email || undefined,
      subject: `[${brand}] Bulk Quote Request (${quote.qty}) — ${quote.name} (${quote.phone})`,
      text: textLines.join('\r\n'),
      html,
      attachments,
    });
    return { at, configured: true, status: 'sent', to, id: info?.messageId || '' };
  } catch (err) {
    console.error('[mailer] quote email failed:', err.message);
    return { at, configured: true, status: 'failed', to, error: err.message };
  }
}
