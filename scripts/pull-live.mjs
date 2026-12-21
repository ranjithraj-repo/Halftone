import fs from 'node:fs/promises';
import path from 'node:path';
import { config } from '../config/env.js';

const argUrl = process.argv.find((a) => a.startsWith('--url='))?.slice(6);
const writeSeed = process.argv.includes('--seed');
const baseUrl = String(argUrl || process.env.LIVE_SITE_URL || 'https://halftoned.in').replace(/\/+$/, '');

if (!config.admin.enabled) {
  console.error('[pull-live] ADMIN_PASSWORD must be configured in local .env (min 8 chars).');
  process.exit(1);
}

const auth = `Basic ${Buffer.from(`${config.admin.username}:${config.admin.password}`).toString('base64')}`;
const endpoint = `${baseUrl}/api/admin/sync/snapshot`;

console.log(`[pull-live] Fetching live snapshot from ${endpoint}...`);
const res = await fetch(endpoint, { headers: { Authorization: auth } });
const out = await res.json().catch(() => null);
if (!res.ok || !out?.ok) {
  console.error(`[pull-live] Failed (HTTP ${res.status}):`, out?.error || res.statusText);
  process.exit(1);
}

if (writeSeed) {
  if (!out.storeData || typeof out.storeData !== 'object') {
    console.error('[pull-live] Remote snapshot contained no storeData to write into seed data/store-data.json.');
    process.exit(1);
  }
  await fs.mkdir(path.dirname(config.paths.seedStoreData), { recursive: true });
  await fs.writeFile(config.paths.seedStoreData, `${JSON.stringify(out.storeData, null, 2)}\n`, 'utf8');
  console.log(`[pull-live] Seeded ${config.paths.seedStoreData} (${(out.storeData.products || []).length} products, ${(out.storeData.blogs || []).length} blogs, _savedAt=${out.storeData._savedAt || 0})`);
  console.log(`[pull-live] Done (--seed updated Git seed file only; remote storageMode=${out.storageMode || 'unknown'}).`);
  process.exit(0);
}

const dataDir = config.paths.dataDir;
const ordersDir = config.paths.ordersDir;
await fs.mkdir(ordersDir, { recursive: true });

if (out.storeData && typeof out.storeData === 'object') {
  await fs.writeFile(config.paths.storeData, `${JSON.stringify(out.storeData, null, 2)}\n`, 'utf8');
  console.log(`[pull-live] Saved ${config.paths.storeData} (${(out.storeData.products || []).length} products, _savedAt=${out.storeData._savedAt || 0})`);
}

if (out.crm && typeof out.crm === 'object') {
  await fs.writeFile(path.join(dataDir, 'crm.json'), `${JSON.stringify(out.crm, null, 2)}\n`, 'utf8');
  console.log(`[pull-live] Saved crm.json (${(out.crm.customers || []).length} customers, ${(out.crm.newsletters || []).length} campaigns)`);
}

if (Array.isArray(out.orders)) {
  const existing = await fs.readdir(ordersDir).catch(() => []);
  for (const file of existing) {
    if (file.endsWith('.json') && !file.startsWith('.')) {
      await fs.unlink(path.join(ordersDir, file)).catch(() => {});
    }
  }
  let count = 0;
  for (const order of out.orders) {
    const safe = String(order?.receipt || '').trim().replace(/[^A-Za-z0-9_-]/g, '');
    if (!safe) continue;
    await fs.writeFile(path.join(ordersDir, `${safe}.json`), JSON.stringify(order, null, 2), 'utf8');
    count += 1;
  }
  console.log(`[pull-live] Synced ${count} live OMS orders into ${ordersDir}`);
}

console.log(`[pull-live] Done (remote storageMode=${out.storageMode || 'unknown'}).`);
