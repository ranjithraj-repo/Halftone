import { config } from '../config/env.js';

const inr = (n) => Math.round(Number(n) || 0).toLocaleString('en-IN');

export function normalizePhoneDigits(raw) {
  let digits = String(raw || '').replace(/\D+/g, '');
  if (!digits) return '';
  if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  if (digits.length === 10) digits = `91${digits}`;
  return digits;
}

export function toE164(raw) {
  const digits = normalizePhoneDigits(raw);
  return digits ? `+${digits}` : '';
}

function buildItemSummary(order) {
  return (order.items || [])
    .map((i) => `${i.name || 'Item'} x${Number(i.quantity) || 1} (₹${inr(i.lineTotal ?? (i.price * i.quantity))})`)
    .join(', ');
}

export function buildOrderTextMessages(order, storeData) {
  const brand = String(storeData?.settings?.brandName || 'Halftoned.in');
  const c = order.customer || {};
  const adminDigits = normalizePhoneDigits(config.messaging.adminPhone || storeData?.settings?.whatsappNumber || '');
  const itemsLine = buildItemSummary(order);
  const addr = [c.address, c.city, c.state, c.pincode].filter((v) => String(v || '').trim()).join(', ');
  const modeTag = order.qa_mode ? ' [QA]' : '';

  const adminMessage = [
    `New Order Confirmed${modeTag} — ${brand}`,
    `Receipt: ${order.receipt || ''}`,
    `Buyer: ${c.name || 'Customer'} (${c.phone || 'No phone'}${c.email ? ` · ${c.email}` : ''})`,
    addr ? `Address: ${addr}` : '',
    `Items: ${itemsLine}`,
    Number(order.discount) > 0 ? `Discount${order.coupon_code ? ` (${order.coupon_code})` : ''}: -₹${inr(order.discount)}` : '',
    `Total: ₹${inr(order.total)}`,
  ]
    .filter(Boolean)
    .join('\n');

  return {
    adminDigits,
    adminPhone: adminDigits ? `+${adminDigits}` : '',
    adminMessage,
  };
}

async function sendViaWhatsAppCloud(toDigits, text, templateName) {
  const { phoneNumberId, accessToken, apiVersion, templateLang } = config.messaging.whatsappCloud;
  const endpoint = `https://graph.facebook.com/${encodeURIComponent(apiVersion)}/${encodeURIComponent(phoneNumberId)}/messages`;
  const payload = templateName
    ? {
        messaging_product: 'whatsapp',
        to: toDigits,
        type: 'template',
        template: {
          name: templateName,
          language: { code: templateLang || 'en' },
          components: [{ type: 'body', parameters: [{ type: 'text', text: text.slice(0, 1000) }] }],
        },
      }
    : {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: toDigits,
        type: 'text',
        text: { body: text },
      };

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(15_000),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    return { ok: false, error: data?.error?.message || `WhatsApp Cloud HTTP ${res.status}` };
  }
  return { ok: true, id: data?.messages?.[0]?.id || '' };
}

async function sendViaTwilio(toE164Num, text) {
  const { accountSid, authToken, fromNumber, channel } = config.messaging.twilio;
  const endpoint = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(accountSid)}/Messages.json`;
  const prefix = channel === 'whatsapp' ? 'whatsapp:' : '';
  const cleanFrom = fromNumber.startsWith('whatsapp:') ? fromNumber : `${prefix}${toE164(fromNumber) || fromNumber}`;
  const cleanTo = `${prefix}${toE164Num}`;

  const form = new URLSearchParams({
    From: cleanFrom,
    To: cleanTo,
    Body: text,
  });

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Authorization: `Basic ${Buffer.from(`${accountSid}:${authToken}`).toString('base64')}`,
    },
    body: form.toString(),
    signal: AbortSignal.timeout(15_000),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    return { ok: false, error: data?.message || `Twilio HTTP ${res.status}` };
  }
  return { ok: true, id: data?.sid || '' };
}

async function sendViaWebhook(bundle, order) {
  const { url, token } = config.messaging.webhook;
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      event: 'order.confirmed',
      receipt: order.receipt,
      qa_mode: Boolean(order.qa_mode),
      adminPhone: bundle.adminPhone,
      adminMessage: bundle.adminMessage,
      order: {
        receipt: order.receipt,
        total: order.total,
        subtotal: order.subtotal,
        discount: order.discount || 0,
        shipping: order.shipping || 0,
        customer: order.customer,
        items: order.items,
      },
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    return { ok: false, error: txt || `Webhook HTTP ${res.status}` };
  }
  return { ok: true };
}

async function dispatchSingle(provider, toDigits, toE164Num, text, templateName) {
  if (!toDigits) return { status: 'skipped_no_phone', to: '', error: 'Missing phone number' };
  try {
    const out =
      provider === 'whatsapp_cloud'
        ? await sendViaWhatsAppCloud(toDigits, text, templateName)
        : await sendViaTwilio(toE164Num, text);
    return out.ok
      ? { status: 'sent', to: toE164Num, id: out.id || '' }
      : { status: 'failed', to: toE164Num, error: out.error };
  } catch (err) {
    return { status: 'failed', to: toE164Num, error: err.message };
  }
}

/** Sends optional owner-only order alert text when messaging API credentials are configured (never texts buyers). */
export async function sendOrderTexts(order, storeData) {
  if (!config.messaging.configured) {
    return { configured: false, provider: 'none' };
  }

  const bundle = buildOrderTextMessages(order, storeData);
  const baseResult = {
    at: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
    provider: 'none',
    configured: true,
    admin: { status: 'pending', to: bundle.adminPhone, message: bundle.adminMessage },
  };

  if (config.messaging.whatsappCloud.enabled) {
    baseResult.provider = 'whatsapp_cloud';
    const adminRes = await dispatchSingle('whatsapp_cloud', bundle.adminDigits, bundle.adminPhone, bundle.adminMessage, config.messaging.whatsappCloud.adminTemplate);
    baseResult.admin = { ...adminRes, message: bundle.adminMessage };
    return baseResult;
  }

  if (config.messaging.twilio.enabled) {
    baseResult.provider = `twilio_${config.messaging.twilio.channel}`;
    const adminRes = await dispatchSingle('twilio', bundle.adminDigits, bundle.adminPhone, bundle.adminMessage, '');
    baseResult.admin = { ...adminRes, message: bundle.adminMessage };
    return baseResult;
  }

  if (config.messaging.webhook.enabled) {
    baseResult.provider = 'webhook';
    try {
      const out = await sendViaWebhook(bundle, order);
      const status = out.ok ? 'sent' : 'failed';
      baseResult.admin = { status, to: bundle.adminPhone, message: bundle.adminMessage, ...(out.error ? { error: out.error } : {}) };
    } catch (err) {
      baseResult.admin = { status: 'failed', to: bundle.adminPhone, message: bundle.adminMessage, error: err.message };
    }
    return baseResult;
  }

  return baseResult;
}
