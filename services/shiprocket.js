import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { config } from '../config/env.js';
import { readJson, writeFileAtomic } from './fsUtil.js';

const API_BASE = 'https://apiv2.shiprocket.in/v1/external';
const TOKEN_MAX_AGE_MS = 9 * 24 * 60 * 60 * 1000;
const tokenCachePath = () => path.join(config.paths.ordersDir, '.shiprocket_token.json');

export const isConfigured = () => config.shiprocket.configured;

async function getToken(forceRefresh = false) {
  if (!isConfigured()) return null;

  if (!forceRefresh) {
    const cached = await readJson(tokenCachePath()).catch(() => null);
    if (cached?.token && Date.now() - Number(cached.saved_at || 0) * 1000 < TOKEN_MAX_AGE_MS) {
      return String(cached.token);
    }
  }

  try {
    const res = await fetch(`${API_BASE}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: config.shiprocket.email, password: config.shiprocket.password }),
      signal: AbortSignal.timeout(15_000),
    });
    const data = await res.json().catch(() => null);
    if (res.ok && data?.token) {
      await fs.mkdir(config.paths.ordersDir, { recursive: true });
      await writeFileAtomic(tokenCachePath(), JSON.stringify({ token: data.token, saved_at: Math.floor(Date.now() / 1000) }));
      return String(data.token);
    }
  } catch (err) {
    console.error('[shiprocket] login failed:', err.message);
  }
  return null;
}

async function apiRequest(method, endpoint, payload = null) {
  const token = await getToken(false);
  if (!token) return { ok: false, status: 401, error: 'Shiprocket authentication failed.' };

  const exec = (bearer) =>
    fetch(`${API_BASE}${endpoint}`, {
      method,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${bearer}` },
      body: payload !== null && method !== 'GET' ? JSON.stringify(payload) : undefined,
      signal: AbortSignal.timeout(20_000),
    });

  let res;
  try {
    res = await exec(token);
    if (res.status === 401) {
      const fresh = await getToken(true);
      if (fresh) res = await exec(fresh);
    }
  } catch (err) {
    return { ok: false, status: 502, error: `Shiprocket connection failed: ${err.message}` };
  }

  const data = await res.json().catch(() => null);
  if (!res.ok || !data || typeof data !== 'object') {
    const msg = data?.message ? String(data.message) : `Shiprocket API error (HTTP ${res.status})`;
    return { ok: false, status: res.status || 502, error: msg, raw: data };
  }
  return { ok: true, status: res.status, data };
}

function istDateString(isoDate) {
  const d = isoDate ? new Date(isoDate) : new Date();
  const ist = new Date((Number.isNaN(d.getTime()) ? Date.now() : d.getTime()) + 5.5 * 60 * 60 * 1000);
  return ist.toISOString().slice(0, 16).replace('T', ' ');
}

/** Creates the Shiprocket order once; returns the order with shiprocket_* fields filled in. */
export async function createShipment(order) {
  if (!isConfigured() || order.shiprocket_order_id) return order;
  const out = { ...order };
  const c = out.customer || {};
  const d = config.shiprocket.defaults;

  const fullName = String(c.name || 'Customer').trim();
  const [firstName, ...restName] = fullName.split(/\s+/);
  let phone = String(c.phone || '').replace(/\D+/g, '');
  if (phone.length > 10 && phone.startsWith('91')) phone = phone.slice(-10);

  const orderItems = (out.items || []).map((item) => {
    const variant = `${item.color || ''} ${item.texture || ''}`.trim();
    return {
      name: `${item.name || 'Item'}${variant ? ` (${variant})` : ''}`.trim(),
      sku: `${item.sku || item.productId || 'HT-ITEM'}-${createHash('md5').update(variant).digest('hex').slice(0, 4)}`,
      units: Math.max(1, Number(item.quantity) || 1),
      selling_price: Number(item.price) || 0,
    };
  });

  const pkg = out.package || {};
  const res = await apiRequest('POST', '/orders/create/adhoc', {
    order_id: String(out.receipt || ''),
    order_date: istDateString(out.paid_at),
    pickup_location: config.shiprocket.pickupLocation,
    billing_customer_name: firstName || fullName,
    billing_last_name: restName.join(' '),
    billing_address: String(c.address || ''),
    billing_city: String(c.city || ''),
    billing_pincode: String(c.pincode || ''),
    billing_state: String(c.state || ''),
    billing_country: 'India',
    billing_email: String(c.email || ''),
    billing_phone: phone,
    shipping_is_billing: true,
    order_items: orderItems,
    payment_method: 'Prepaid',
    shipping_charges: Number(out.shipping) || 0,
    total_discount: Number(out.discount) || 0,
    sub_total: Number(out.subtotal) || 0,
    length: Number(pkg.length ?? d.lengthCm),
    breadth: Number(pkg.breadth ?? d.breadthCm),
    height: Number(pkg.height ?? d.heightCm),
    weight: Number(pkg.weight ?? d.weightKg),
  });

  if (!res.ok) {
    out.shiprocket_error = res.error;
    return out;
  }

  out.shiprocket_order_id = res.data.order_id ?? null;
  out.shiprocket_shipment_id = res.data.shipment_id ?? null;
  out.shiprocket_status = res.data.status ?? 'NEW';
  delete out.shiprocket_error;

  if (config.shiprocket.autoAwb && out.shiprocket_shipment_id) {
    const awbRes = await apiRequest('POST', '/courier/assign/awb', { shipment_id: out.shiprocket_shipment_id });
    const awb = awbRes.ok ? awbRes.data?.response?.data : null;
    if (awb?.awb_code) {
      out.shiprocket_awb = String(awb.awb_code);
      out.shiprocket_courier = String(awb.courier_name || '');
      await apiRequest('POST', '/courier/generate/pickup', { shipment_id: [out.shiprocket_shipment_id] });
    }
  }
  return out;
}

export async function trackShipment(order) {
  if (!isConfigured()) return { ok: false };

  let res;
  if (order.shiprocket_shipment_id) {
    res = await apiRequest('GET', `/courier/track/shipment/${encodeURIComponent(order.shiprocket_shipment_id)}`);
  } else if (order.receipt) {
    res = await apiRequest('GET', `/courier/track?order_id=${encodeURIComponent(order.receipt)}`);
  } else {
    return { ok: false };
  }
  if (!res.ok) return { ok: false };

  const data = res.data;
  const trackingData = data?.[0]?.tracking_data ?? data?.tracking_data;
  if (!trackingData) return { ok: false };

  const shipmentTrack = trackingData.shipment_track?.[0] || {};
  const activities = (trackingData.shipment_track_activities || []).slice(0, 8).map((act) => ({
    date: String(act.date || ''),
    status: String(act['sr-status-label'] || act.status || ''),
    activity: String(act.activity || ''),
    location: String(act.location || ''),
  }));

  return {
    ok: true,
    awb_code: String(shipmentTrack.awb_code || order.shiprocket_awb || ''),
    courier_name: String(shipmentTrack.courier_name || order.shiprocket_courier || ''),
    current_status: String(shipmentTrack.current_status || ''),
    etd: String(shipmentTrack.etd || ''),
    track_url: String(trackingData.track_url || ''),
    activities,
  };
}
