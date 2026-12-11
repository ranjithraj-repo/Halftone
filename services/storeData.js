import fs from 'node:fs/promises';
import { config } from '../config/env.js';
import { readJson, writeFileAtomic } from './fsUtil.js';
import { isDbConfigured, kvGetJson, kvSetJson } from './db.js';

let cache = null;
let cacheMtime = 0;
let dbCacheTs = 0;
const DB_CACHE_TTL_MS = 15_000;

async function ensureSeeded() {
  const { storeData, seedStoreData } = config.paths;
  if (storeData === seedStoreData) return;
  try {
    await fs.access(storeData);
  } catch {
    const seed = await fs.readFile(seedStoreData);
    await writeFileAtomic(storeData, seed);
  }
}

async function readSeedFromDisk() {
  await ensureSeeded();
  return (await readJson(config.paths.storeData).catch(() => null)) || (await readJson(config.paths.seedStoreData).catch(() => null)) || {};
}

/** Returns the published catalog/settings; reads from MySQL when configured, else disk. */
export async function getStoreData() {
  if (isDbConfigured()) {
    if (cache && Date.now() - dbCacheTs < DB_CACHE_TTL_MS) {
      return cache;
    }
    let dbData = await kvGetJson('store_data');
    if (!dbData || typeof dbData !== 'object') {
      dbData = await readSeedFromDisk();
      await kvSetJson('store_data', dbData);
    }
    cache = dbData;
    dbCacheTs = Date.now();
    return cache;
  }

  await ensureSeeded();
  const stat = await fs.stat(config.paths.storeData);
  if (!cache || stat.mtimeMs !== cacheMtime) {
    cache = (await readJson(config.paths.storeData)) || {};
    cacheMtime = stat.mtimeMs;
  }
  return cache;
}

export async function saveStoreData(data) {
  const next = { ...data, _savedAt: Date.now() };
  if (isDbConfigured()) {
    await kvSetJson('store_data', next);
    cache = next;
    dbCacheTs = Date.now();
    return next;
  }

  await writeFileAtomic(config.paths.storeData, `${JSON.stringify(next, null, 2)}\n`);
  cache = next;
  cacheMtime = (await fs.stat(config.paths.storeData)).mtimeMs;
  return next;
}

/** JSON safe to embed inside a <script type="application/json"> element. */
export function toEmbeddedJson(data) {
  return JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}
