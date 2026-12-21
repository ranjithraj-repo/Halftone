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

function collectUploadFilenames(storeData) {
  const files = new Set();
  const re = /\/uploads\/([A-Za-z0-9._-]+)/g;
  const walk = (val) => {
    if (typeof val === 'string') {
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(val)) !== null) files.add(m[1]);
      return;
    }
    if (Array.isArray(val)) val.forEach(walk);
    else if (val && typeof val === 'object') Object.values(val).forEach(walk);
  };
  walk(storeData);
  return [...files];
}

async function syncMissingUploads(storeData, targetDir, fallbackDir = null) {
  await fs.mkdir(targetDir, { recursive: true });
  const filenames = collectUploadFilenames(storeData);
  let downloaded = 0;
  for (const name of filenames) {
    const dest = path.join(targetDir, name);
    const existsDest = await fs.access(dest).then(() => true).catch(() => false);
    if (existsDest) continue;
    if (fallbackDir) {
      const existsFallback = await fs.access(path.join(fallbackDir, name)).then(() => true).catch(() => false);
      if (existsFallback) continue;
    }
    let imgRes = await fetch(`${baseUrl}/uploads/${encodeURIComponent(name)}`);
    if (!imgRes.ok && baseUrl !== 'https://halftoned.in') {
      imgRes = await fetch(`https://halftoned.in/uploads/${encodeURIComponent(name)}`);
    }
    if (!imgRes.ok) {
      console.warn(`[pull-live] Warning: could not download /uploads/${name} (HTTP ${imgRes.status})`);
      continue;
    }
    const buf = Buffer.from(await imgRes.arrayBuffer());
    await fs.writeFile(dest, buf);
    downloaded += 1;
  }
  return downloaded;
}

if (writeSeed) {
  if (!out.storeData || typeof out.storeData !== 'object') {
    console.error('[pull-live] Remote snapshot contained no storeData to write into seed data/store-data.json.');
    process.exit(1);
  }
  await fs.mkdir(path.dirname(config.paths.seedStoreData), { recursive: true });
  await fs.writeFile(config.paths.seedStoreData, `${JSON.stringify(out.storeData, null, 2)}\n`, 'utf8');
  const dl = await syncMissingUploads(out.storeData, config.paths.seedUploadsDir);
  console.log(`[pull-live] Seeded ${config.paths.seedStoreData} (${(out.storeData.products || []).length} products, ${(out.storeData.blogs || []).length} blogs, ${dl} new upload(s), _savedAt=${out.storeData._savedAt || 0})`);
  console.log(`[pull-live] Done (--seed updated Git seed file only; remote storageMode=${out.storageMode || 'unknown'}).`);
  process.exit(0);
}

const dataDir = config.paths.dataDir;
const ordersDir = config.paths.ordersDir;
await fs.mkdir(ordersDir, { recursive: true });

if (out.storeData && typeof out.storeData === 'object') {
  await fs.writeFile(config.paths.storeData, `${JSON.stringify(out.storeData, null, 2)}\n`, 'utf8');
  const dl = await syncMissingUploads(out.storeData, config.paths.uploadsDir, config.paths.seedUploadsDir);
  console.log(`[pull-live] Saved ${config.paths.storeData} (${(out.storeData.products || []).length} products, ${dl} new upload(s), _savedAt=${out.storeData._savedAt || 0})`);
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
