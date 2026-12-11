import crypto from 'node:crypto';
import path from 'node:path';
import { config } from '../config/env.js';
import { readJson, writeFileAtomic } from './fsUtil.js';
import { isDbConfigured, kvGetJson, kvSetJson } from './db.js';

const crmPath = () => path.join(config.paths.dataDir, 'crm.json');
const isoNow = () => new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
const normEmail = (v) => String(v || '').trim().toLowerCase();
const normPhone = (v) => String(v || '').replace(/\D+/g, '').slice(-10);

let crmQueue = Promise.resolve();

function serialized(fn) {
  const next = crmQueue.catch(() => {}).then(fn);
  crmQueue = next.catch(() => {});
  return next;
}

async function readRaw() {
  const raw = isDbConfigured() ? await kvGetJson('crm_data') : await readJson(crmPath());
  if (!raw || typeof raw !== 'object') {
    return { _bootstrapped: false, customers: [], newsletters: [] };
  }
  return {
    _bootstrapped: Boolean(raw._bootstrapped),
    customers: Array.isArray(raw.customers) ? raw.customers : [],
    newsletters: Array.isArray(raw.newsletters) ? raw.newsletters : [],
  };
}

async function writeRaw(data) {
  if (isDbConfigured()) {
    await kvSetJson('crm_data', data);
    return;
  }
  await writeFileAtomic(crmPath(), `${JSON.stringify(data, null, 2)}\n`);
}

function findCustomerIndex(customers, email, phone, id = null) {
  if (id) {
    const byId = customers.findIndex((c) => c.id === id);
    if (byId !== -1) return byId;
  }
  const e = normEmail(email);
  const p = normPhone(phone);
  if (e) {
    const byEmail = customers.findIndex((c) => normEmail(c.email) === e);
    if (byEmail !== -1) return byEmail;
  }
  if (p && p.length >= 10) {
    const byPhone = customers.findIndex((c) => normPhone(c.phone) === p);
    if (byPhone !== -1) return byPhone;
  }
  return -1;
}

function mergeCustomerRecord(existing, incoming) {
  const now = isoNow();
  const cleanTags = (tags) =>
    Array.from(new Set((Array.isArray(tags) ? tags : []).map((t) => String(t || '').trim()).filter(Boolean))).slice(0, 20);

  if (!existing) {
    return {
      id: incoming.id || `cust_${crypto.randomBytes(6).toString('hex')}`,
      name: String(incoming.name || '').trim(),
      email: normEmail(incoming.email),
      phone: String(incoming.phone || '').trim(),
      address: String(incoming.address || '').trim(),
      city: String(incoming.city || '').trim(),
      state: String(incoming.state || '').trim(),
      pincode: String(incoming.pincode || '').trim(),
      subscribed: incoming.subscribed !== false,
      source: String(incoming.source || 'manual'),
      tags: cleanTags(incoming.tags),
      notes: String(incoming.notes || '').trim(),
      created_at: incoming.created_at || now,
      updated_at: now,
      last_order_at: String(incoming.last_order_at || ''),
    };
  }

  return {
    ...existing,
    name: String(incoming.name || existing.name || '').trim(),
    email: normEmail(incoming.email) || normEmail(existing.email),
    phone: String(incoming.phone || existing.phone || '').trim(),
    address: String(incoming.address || existing.address || '').trim(),
    city: String(incoming.city || existing.city || '').trim(),
    state: String(incoming.state || existing.state || '').trim(),
    pincode: String(incoming.pincode || existing.pincode || '').trim(),
    subscribed: incoming.subscribed !== undefined ? Boolean(incoming.subscribed) : existing.subscribed !== false,
    source: existing.source || String(incoming.source || 'manual'),
    tags: incoming.tags !== undefined ? cleanTags(incoming.tags) : cleanTags(existing.tags),
    notes: incoming.notes !== undefined ? String(incoming.notes).trim() : String(existing.notes || ''),
    updated_at: now,
    last_order_at: String(incoming.last_order_at || existing.last_order_at || ''),
  };
}

export function getCrmData() {
  return readRaw();
}

export function replaceCrmData(nextData) {
  return serialized(async () => {
    const clean = {
      _bootstrapped: Boolean(nextData?._bootstrapped ?? true),
      customers: Array.isArray(nextData?.customers) ? nextData.customers : [],
      newsletters: Array.isArray(nextData?.newsletters) ? nextData.newsletters : [],
    };
    await writeRaw(clean);
    return clean;
  });
}

export function upsertCustomerFromOrder(order) {
  return serialized(async () => {
    const c = order?.customer || {};
    const email = normEmail(c.email);
    const phone = String(c.phone || '').trim();
    if (!email && !normPhone(phone) && !String(c.name || '').trim()) return null;

    const crm = await readRaw();
    crm._bootstrapped = true;
    const idx = findCustomerIndex(crm.customers, email, phone);
    const existing = idx === -1 ? null : crm.customers[idx];

    const merged = mergeCustomerRecord(existing, {
      name: c.name,
      email,
      phone,
      address: c.address,
      city: c.city,
      state: c.state,
      pincode: c.pincode,
      subscribed: existing ? existing.subscribed : true,
      source: existing?.source || 'order',
      last_order_at: order.paid_at || order.created_at || isoNow(),
    });

    if (idx === -1) crm.customers.unshift(merged);
    else crm.customers[idx] = merged;

    await writeRaw(crm);
    return merged;
  });
}

export function upsertSubscriber({ email, name = '' }) {
  return serialized(async () => {
    const cleanEmail = normEmail(email);
    if (!cleanEmail) return null;

    const crm = await readRaw();
    crm._bootstrapped = true;
    const idx = findCustomerIndex(crm.customers, cleanEmail, '');
    const existing = idx === -1 ? null : crm.customers[idx];

    const merged = mergeCustomerRecord(existing, {
      name: name || existing?.name || cleanEmail.split('@')[0],
      email: cleanEmail,
      subscribed: true,
      source: existing?.source || 'newsletter',
      tags: [...(existing?.tags || []), 'Newsletter'],
    });

    if (idx === -1) crm.customers.unshift(merged);
    else crm.customers[idx] = merged;

    await writeRaw(crm);
    return merged;
  });
}

export function saveCustomerRecord(payload) {
  return serialized(async () => {
    const crm = await readRaw();
    crm._bootstrapped = true;
    const idx = findCustomerIndex(crm.customers, payload.email, payload.phone, payload.id);
    const existing = idx === -1 ? null : crm.customers[idx];
    const merged = mergeCustomerRecord(existing, payload);

    if (idx === -1) crm.customers.unshift(merged);
    else crm.customers[idx] = merged;

    await writeRaw(crm);
    return merged;
  });
}

export function deleteCustomerRecord(id) {
  return serialized(async () => {
    const crm = await readRaw();
    const before = crm.customers.length;
    crm.customers = crm.customers.filter((c) => c.id !== id);
    if (crm.customers.length === before) return false;
    await writeRaw(crm);
    return true;
  });
}

export function syncCustomersFromOrders(orders, { force = false } = {}) {
  return serialized(async () => {
    const crm = await readRaw();
    if (crm._bootstrapped && !force) return { crm, added: 0, updated: 0 };

    let added = 0;
    let updated = 0;
    for (const order of orders) {
      const c = order?.customer || {};
      const email = normEmail(c.email);
      const phone = String(c.phone || '').trim();
      if (!email && !normPhone(phone) && !String(c.name || '').trim()) continue;

      const idx = findCustomerIndex(crm.customers, email, phone);
      const existing = idx === -1 ? null : crm.customers[idx];
      const merged = mergeCustomerRecord(existing, {
        name: c.name,
        email,
        phone,
        address: c.address,
        city: c.city,
        state: c.state,
        pincode: c.pincode,
        subscribed: existing ? existing.subscribed : true,
        source: existing?.source || 'order',
        last_order_at: order.paid_at || order.created_at || existing?.last_order_at || '',
      });
      if (idx === -1) {
        crm.customers.push(merged);
        added += 1;
      } else {
        crm.customers[idx] = merged;
        updated += 1;
      }
    }

    crm._bootstrapped = true;
    await writeRaw(crm);
    return { crm, added, updated };
  });
}

export function recordNewsletterCampaign(campaign) {
  return serialized(async () => {
    const crm = await readRaw();
    crm._bootstrapped = true;
    const entry = {
      id: `nl_${crypto.randomBytes(6).toString('hex')}`,
      subject: String(campaign.subject || ''),
      body: String(campaign.body || ''),
      audience: String(campaign.audience || 'subscribed'),
      recipient_count: Number(campaign.recipient_count) || 0,
      recipients: Array.isArray(campaign.recipients) ? campaign.recipients.slice(0, 200) : [],
      sent_count: Number(campaign.sent_count) || 0,
      failed_count: Number(campaign.failed_count) || 0,
      mode: String(campaign.mode || 'logged_no_smtp'),
      created_at: isoNow(),
    };
    crm.newsletters.unshift(entry);
    crm.newsletters = crm.newsletters.slice(0, 100);
    await writeRaw(crm);
    return entry;
  });
}

export { normEmail, normPhone };
