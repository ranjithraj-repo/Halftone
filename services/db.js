import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import mysql from 'mysql2/promise';
import { config } from '../config/env.js';
import { readJson } from './fsUtil.js';

let pool = null;
let readyPromise = null;

export const isDbConfigured = () => Boolean(config.db && config.db.configured);

function getPool() {
  if (!isDbConfigured()) return null;
  if (!pool) {
    pool = mysql.createPool({
      host: config.db.host,
      port: config.db.port,
      user: config.db.user,
      password: config.db.password,
      database: config.db.database,
      waitForConnections: true,
      connectionLimit: 6,
      queueLimit: 0,
      connectTimeout: 10_000,
      charset: 'utf8mb4',
    });
  }
  return pool;
}

const MIME_BY_EXT = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.svg': 'image/svg+xml',
};

async function runOneTimeSeed(p) {
  // 1. Seed store_data ONLY if it doesn't already exist in DB (live edits are never overwritten).
  const [storeRows] = await p.query('SELECT k FROM ht_kv WHERE k = ? LIMIT 1', ['store_data']);
  if (!storeRows.length) {
    let seed = await readJson(config.paths.storeData).catch(() => null);
    if (!seed) seed = await readJson(config.paths.seedStoreData).catch(() => null);
    if (seed && typeof seed === 'object') {
      await p.query('INSERT IGNORE INTO ht_kv (k, val) VALUES (?, ?)', ['store_data', JSON.stringify(seed)]);
    }
  }

  // 2. Seed crm_data ONLY if absent in DB.
  const [crmRows] = await p.query('SELECT k FROM ht_kv WHERE k = ? LIMIT 1', ['crm_data']);
  if (!crmRows.length) {
    const crmFile = await readJson(path.join(config.paths.dataDir, 'crm.json')).catch(() => null);
    if (crmFile && typeof crmFile === 'object') {
      await p.query('INSERT IGNORE INTO ht_kv (k, val) VALUES (?, ?)', ['crm_data', JSON.stringify(crmFile)]);
    }
  }

  // 3. Seed existing order JSON files into ht_orders once (flag prevents deleted orders returning).
  const [ordFlag] = await p.query('SELECT k FROM ht_kv WHERE k = ? LIMIT 1', ['orders_seeded_v1']);
  if (!ordFlag.length) {
    try {
      const files = (await fs.readdir(config.paths.ordersDir)).filter((f) => f.endsWith('.json') && !f.startsWith('.'));
      for (const file of files) {
        const order = await readJson(path.join(config.paths.ordersDir, file)).catch(() => null);
        if (order?.receipt) {
          await p.query(
            'INSERT IGNORE INTO ht_orders (receipt, razorpay_order_id, status, trashed, created_at, updated_at, data_json) VALUES (?, ?, ?, ?, ?, ?, ?)',
            [
              String(order.receipt),
              order.razorpay_order_id ? String(order.razorpay_order_id) : null,
              order.status ? String(order.status) : null,
              order.trashed ? 1 : 0,
              order.created_at ? String(order.created_at) : null,
              order.updated_at ? String(order.updated_at) : null,
              JSON.stringify(order),
            ],
          );
        }
      }
    } catch {
      /* ignore missing seed orders folder */
    }
    await p.query('INSERT IGNORE INTO ht_kv (k, val) VALUES (?, ?)', ['orders_seeded_v1', '1']);
  }

  // 4. Seed existing local upload files into ht_uploads once.
  const [upFlag] = await p.query('SELECT k FROM ht_kv WHERE k = ? LIMIT 1', ['uploads_seeded_v1']);
  if (!upFlag.length) {
    for (const dir of new Set([config.paths.uploadsDir, config.paths.seedUploadsDir].filter(Boolean))) {
      try {
        const files = await fs.readdir(dir);
        for (const file of files) {
          const ext = path.extname(file).toLowerCase();
          const mime = MIME_BY_EXT[ext];
          if (!mime) continue;
          const buf = await fs.readFile(path.join(dir, file)).catch(() => null);
          if (buf?.length) {
            await p.query(
              'INSERT IGNORE INTO ht_uploads (filename, mime_type, data) VALUES (?, ?, ?)',
              [file, mime, buf],
            );
          }
        }
      } catch {
        /* ignore missing uploads dir */
      }
    }
    await p.query('INSERT IGNORE INTO ht_kv (k, val) VALUES (?, ?)', ['uploads_seeded_v1', '1']);
  }
}

/**
 * When SYNC_STORE_FROM_GIT=true (default for SITE_ROLE=live), updates ht_kv.store_data
 * and seeds any new data/uploads/* images whenever the deployed Git data/store-data.json changes.
 * Orders, CRM, and pressroom staging in MySQL are never touched.
 */
async function syncCatalogFromGitIfNeeded(p) {
  if (!config.syncStoreFromGit) return;
  const seedPath = config.paths.seedStoreData;
  const raw = await fs.readFile(seedPath, 'utf8').catch(() => null);
  if (!raw) return;

  let parsed = null;
  try {
    parsed = JSON.parse(raw);
  } catch {
    console.warn('[db] Skipping Git catalog sync: seed data/store-data.json is invalid JSON.');
    return;
  }
  if (!parsed || typeof parsed !== 'object') return;

  const gitHash = crypto.createHash('sha1').update(raw, 'utf8').digest('hex');
  const [hashRows] = await p.query('SELECT val FROM ht_kv WHERE k = ? LIMIT 1', ['store_data_git_hash']);
  let prevHash = null;
  if (hashRows.length) {
    try {
      prevHash = JSON.parse(hashRows[0].val);
    } catch {
      prevHash = String(hashRows[0].val || '');
    }
  }
  if (prevHash === gitHash) return;

  await p.query(
    'INSERT INTO ht_kv (k, val) VALUES (?, ?) ON DUPLICATE KEY UPDATE val = VALUES(val)',
    ['store_data', JSON.stringify(parsed)],
  );

  let uploadCount = 0;
  for (const dir of new Set([config.paths.seedUploadsDir, config.paths.uploadsDir].filter(Boolean))) {
    try {
      const files = await fs.readdir(dir);
      for (const file of files) {
        const ext = path.extname(file).toLowerCase();
        const mime = MIME_BY_EXT[ext];
        if (!mime) continue;
        const buf = await fs.readFile(path.join(dir, file)).catch(() => null);
        if (buf?.length) {
          const [res] = await p.query(
            'INSERT IGNORE INTO ht_uploads (filename, mime_type, data) VALUES (?, ?, ?)',
            [file, mime, buf],
          );
          if (Number(res?.affectedRows || 0) > 0) uploadCount += 1;
        }
      }
    } catch {
      /* ignore missing upload dir */
    }
  }

  await p.query(
    'INSERT INTO ht_kv (k, val) VALUES (?, ?) ON DUPLICATE KEY UPDATE val = VALUES(val)',
    ['store_data_git_hash', JSON.stringify(gitHash)],
  );
  console.log(`[db] Synced catalog & ${uploadCount} new upload(s) from Git data/store-data.json (${gitHash.slice(0, 7)}) — orders & CRM preserved.`);
}

export async function ensureDbReady() {
  if (!isDbConfigured()) return false;
  if (!readyPromise) {
    readyPromise = (async () => {
      const p = getPool();
      await p.query(`
        CREATE TABLE IF NOT EXISTS ht_kv (
          k VARCHAR(64) NOT NULL PRIMARY KEY,
          val LONGTEXT NOT NULL,
          updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
      await p.query(`
        CREATE TABLE IF NOT EXISTS ht_orders (
          receipt VARCHAR(80) NOT NULL PRIMARY KEY,
          razorpay_order_id VARCHAR(80) NULL,
          status VARCHAR(40) NULL,
          trashed TINYINT(1) NOT NULL DEFAULT 0,
          created_at VARCHAR(40) NULL,
          updated_at VARCHAR(40) NULL,
          data_json LONGTEXT NOT NULL,
          KEY idx_razorpay (razorpay_order_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
      await p.query(`
        CREATE TABLE IF NOT EXISTS ht_uploads (
          filename VARCHAR(160) NOT NULL PRIMARY KEY,
          mime_type VARCHAR(80) NOT NULL,
          data LONGBLOB NOT NULL,
          created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
      await runOneTimeSeed(p);
      await syncCatalogFromGitIfNeeded(p);
      return true;
    })().catch((err) => {
      readyPromise = null;
      throw err;
    });
  }
  return readyPromise;
}

export async function kvGetJson(key) {
  await ensureDbReady();
  const [rows] = await getPool().query('SELECT val FROM ht_kv WHERE k = ? LIMIT 1', [key]);
  if (!rows.length) return null;
  try {
    return JSON.parse(rows[0].val);
  } catch {
    return null;
  }
}

export async function kvSetJson(key, value) {
  await ensureDbReady();
  await getPool().query(
    'INSERT INTO ht_kv (k, val) VALUES (?, ?) ON DUPLICATE KEY UPDATE val = VALUES(val)',
    [key, JSON.stringify(value)],
  );
}

export async function dbSaveOrder(order) {
  await ensureDbReady();
  await getPool().query(
    `INSERT INTO ht_orders (receipt, razorpay_order_id, status, trashed, created_at, updated_at, data_json)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       razorpay_order_id = VALUES(razorpay_order_id),
       status = VALUES(status),
       trashed = VALUES(trashed),
       created_at = VALUES(created_at),
       updated_at = VALUES(updated_at),
       data_json = VALUES(data_json)`,
    [
      String(order.receipt),
      order.razorpay_order_id ? String(order.razorpay_order_id) : null,
      order.status ? String(order.status) : null,
      order.trashed ? 1 : 0,
      order.created_at ? String(order.created_at) : null,
      order.updated_at ? String(order.updated_at) : null,
      JSON.stringify(order),
    ],
  );
}

export async function dbOrderExists(receipt) {
  await ensureDbReady();
  const [rows] = await getPool().query('SELECT 1 FROM ht_orders WHERE receipt = ? LIMIT 1', [String(receipt)]);
  return rows.length > 0;
}

export async function dbFindOrderByReceipt(receipt) {
  await ensureDbReady();
  const [rows] = await getPool().query('SELECT data_json FROM ht_orders WHERE receipt = ? LIMIT 1', [String(receipt)]);
  if (!rows.length) return null;
  try {
    return JSON.parse(rows[0].data_json);
  } catch {
    return null;
  }
}

export async function dbFindOrderByRazorpayId(razorpayOrderId) {
  await ensureDbReady();
  const [rows] = await getPool().query(
    'SELECT data_json FROM ht_orders WHERE razorpay_order_id = ? LIMIT 1',
    [String(razorpayOrderId)],
  );
  if (!rows.length) return null;
  try {
    return JSON.parse(rows[0].data_json);
  } catch {
    return null;
  }
}

export async function dbListOrders() {
  await ensureDbReady();
  const [rows] = await getPool().query('SELECT data_json FROM ht_orders');
  const orders = [];
  for (const row of rows) {
    try {
      const o = JSON.parse(row.data_json);
      if (o && typeof o === 'object' && o.receipt) orders.push(o);
    } catch {
      /* ignore corrupt row */
    }
  }
  return orders.sort((a, b) =>
    String(b.created_at || b.paid_at || '').localeCompare(String(a.created_at || a.paid_at || '')),
  );
}

export async function dbDeleteOrder(receipt) {
  await ensureDbReady();
  const [result] = await getPool().query('DELETE FROM ht_orders WHERE receipt = ?', [String(receipt)]);
  return Number(result?.affectedRows || 0) > 0;
}

export async function dbSaveUpload(filename, mimeType, buffer) {
  await ensureDbReady();
  await getPool().query(
    `INSERT INTO ht_uploads (filename, mime_type, data)
     VALUES (?, ?, ?)
     ON DUPLICATE KEY UPDATE mime_type = VALUES(mime_type), data = VALUES(data)`,
    [String(filename), String(mimeType), buffer],
  );
}

export async function dbGetUpload(filename) {
  await ensureDbReady();
  const [rows] = await getPool().query(
    'SELECT mime_type, data FROM ht_uploads WHERE filename = ? LIMIT 1',
    [String(filename)],
  );
  if (!rows.length) return null;
  return { mimeType: rows[0].mime_type, buffer: rows[0].data };
}

export async function closeDbPool() {
  if (pool) {
    await pool.end().catch(() => {});
    pool = null;
    readyPromise = null;
  }
}
